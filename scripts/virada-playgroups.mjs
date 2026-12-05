/**
 * Virada para playgroups: o ambiente único de hoje vira o playgroup Magicria.
 *
 *   node scripts/virada-playgroups.mjs --owner-email=<email> --local   (banco local)
 *   node scripts/virada-playgroups.mjs --owner-email=<email>           (produção, via DATABASE_URL)
 *
 * Pré-requisito: o schema de db/2026-12-04-playgroups.sql aplicado.
 *
 * Numa transação só:
 *   - recusa se `playgroups` já tiver qualquer linha ("virada já feita");
 *   - recusa se o email do dono não existir;
 *   - cria o playgroup Magicria com um link de convite aleatório;
 *   - vincula TODAS as contas (a do email como dona, o resto como membro);
 *   - atribui à Magicria todas as partidas sem playgroup e a linha de regras.
 *
 * Reconciliação (idempotente, pode rodar quantas vezes quiser):
 *
 *   node scripts/virada-playgroups.mjs --reconcile --owner-email=<email> [--with-accounts] [--local]
 *
 *   atribui à Magicria (a do dono indicado) as partidas ainda sem playgroup —
 *   as abertas com a chave desligada depois da virada (janela do restart, ou
 *   um rollback) — em que TODOS os jogadores são membros atuais da Magicria.
 *   As outras (jogadores de outro playgroup, ou misturados) ficam sem
 *   playgroup e saem listadas como "ambíguas": a partida pertence ao
 *   playgroup para sempre (RN-006), então o script não chuta. Com
 *   --with-accounts, vincula antes como membro as contas sem nenhum
 *   playgroup. Rode logo depois de ligar a chave e antes de religá-la após
 *   um rollback.
 *
 * O dono é indicado por email, nunca por id. Contas e partidas criadas entre a
 * preparação do schema e a virada entram na Magicria, porque ela varre tudo o
 * que existe agora. Tire o retrato (snapshot-jogo.mjs) antes e depois.
 */
import { randomBytes } from 'node:crypto';
import { connectionFromArgs } from './lib/connection.mjs';

const PLAYGROUP_NAME = 'Magicria';

const ownerArg = process.argv.find(arg => arg.startsWith('--owner-email='));
const ownerEmail = ownerArg?.slice('--owner-email='.length).trim().toLowerCase();

if (!ownerEmail) {
    console.error('Uso: node scripts/virada-playgroups.mjs --owner-email=<email> [--reconcile [--with-accounts]] [--local]');
    process.exit(1);
}

const { client, describeTarget } = connectionFromArgs();

/** Erro de pré-condição: nada foi aplicado, e a mensagem diz por quê. */
class Refused extends Error {}

console.log(`→ banco: ${describeTarget()}`);

const reconcile = process.argv.includes('--reconcile');
const withAccounts = process.argv.includes('--with-accounts');

if (reconcile) {
    await reconcileMagicria();
} else {
    await virada();
}

/** Partidas sem playgroup (e, se pedido, contas sem vínculo) entram na Magicria. */
async function reconcileMagicria() {
    try {
        await client.connect();
        await client.query('BEGIN');
        const { rows: found } = await client.query(
            `SELECT p.id FROM playgroups p
               JOIN playgroup_members pm ON pm.playgroup_id = p.id AND pm.role = 'owner'
               JOIN users u ON u.id = pm.user_id
              WHERE p.name = $1 AND lower(u.email) = $2
              FOR UPDATE OF p`,
            [PLAYGROUP_NAME, ownerEmail],
        );
        if (found.length !== 1) {
            throw new Refused(`não achei o playgroup ${PLAYGROUP_NAME} com dono ${ownerEmail} — a virada já rodou?`);
        }
        const playgroupId = found[0].id;
        // Contas primeiro: quem entra agora na Magicria conta como membro na
        // conferência das partidas logo abaixo.
        let accounts = { rowCount: 0 };
        if (withAccounts) {
            accounts = await client.query(
                `INSERT INTO playgroup_members (playgroup_id, user_id, role)
                 SELECT $1, u.id, 'member' FROM users u
                  WHERE NOT EXISTS (SELECT 1 FROM playgroup_members pm WHERE pm.user_id = u.id)`,
                [playgroupId],
            );
        }
        // Só as partidas em que nenhum jogador está fora da Magicria (RV2.2).
        const matches = await client.query(
            `UPDATE matches m SET playgroup_id = $1
              WHERE m.playgroup_id IS NULL
                AND NOT EXISTS (
                    SELECT 1 FROM match_players mp
                     WHERE mp.match_id = m.id
                       AND NOT EXISTS (SELECT 1 FROM playgroup_members pm
                                        WHERE pm.playgroup_id = $1 AND pm.user_id = mp.user_id))`,
            [playgroupId],
        );
        const { rows: ambiguous } = await client.query(
            `SELECT m.id, to_char(m."matchDate", 'YYYY-MM-DD HH24:MI') AS date,
                    string_agg(coalesce(u.name, '#' || mp.user_id), ', ' ORDER BY u.name) AS players
               FROM matches m
               LEFT JOIN match_players mp ON mp.match_id = m.id
               LEFT JOIN users u ON u.id = mp.user_id
              WHERE m.playgroup_id IS NULL
              GROUP BY m.id
              ORDER BY m.id`,
        );
        const { rows: [{ count: orphans }] } = await client.query(
            `SELECT count(*)::int AS count FROM users u
              WHERE NOT EXISTS (SELECT 1 FROM playgroup_members pm WHERE pm.user_id = u.id)`,
        );
        await client.query('COMMIT');
        console.log(`✔ reconciliação na ${PLAYGROUP_NAME} (${playgroupId}).`);
        console.log(`  partidas sem playgroup atribuídas: ${matches.rowCount}`);
        console.log(`  contas vinculadas como membro: ${accounts.rowCount}${withAccounts ? '' : ' (sem --with-accounts)'}`);
        console.log(`  contas ainda sem nenhum playgroup: ${orphans}`);
        console.log(`  ${ambiguous.length} partidas ambíguas não atribuídas${ambiguous.length ? ' (jogadores fora da Magicria; ficam sem playgroup):' : ''}`);
        for (const m of ambiguous) {
            console.log(`    #${m.id}  ${m.date}  ${m.players}`);
        }
    } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        console.error(`✖ nada foi aplicado: ${error.message}`);
        process.exitCode = 1;
    } finally {
        await client.end().catch(() => undefined);
    }
}

/** A virada: uma vez só, com a tabela de playgroups vazia. */
async function virada() {
    try {
        await client.connect();
        await client.query('BEGIN');

        // Trava a tabela até o fim da transação: duas viradas simultâneas não
        // passam as duas pela checagem abaixo.
        await client.query('LOCK TABLE playgroups IN EXCLUSIVE MODE');

        const { rows: [{ count: existing }] } = await client.query('SELECT count(*)::int AS count FROM playgroups');
        if (existing > 0) {
            throw new Refused(`virada já feita: a tabela playgroups já tem ${existing} linha(s).`);
        }

        const { rows: owners } = await client.query('SELECT id, name FROM users WHERE lower(email) = $1', [ownerEmail]);
        if (owners.length === 0) {
            throw new Refused(`nenhuma conta com o email ${ownerEmail}.`);
        }
        const owner = owners[0];

        // 24 bytes viram 32 caracteres base64url: seguro para colar em URL.
        const inviteToken = randomBytes(24).toString('base64url');
        const { rows: [playgroup] } = await client.query(
            `INSERT INTO playgroups (name, "inviteToken") VALUES ($1, $2) RETURNING id`,
            [PLAYGROUP_NAME, inviteToken],
        );

        const members = await client.query(
            `INSERT INTO playgroup_members (playgroup_id, user_id, role)
             SELECT $1, u.id, CASE WHEN u.id = $2 THEN 'owner' ELSE 'member' END
               FROM users u`,
            [playgroup.id, owner.id],
        );

        const matches = await client.query(
            `UPDATE matches SET playgroup_id = $1 WHERE playgroup_id IS NULL`,
            [playgroup.id],
        );

        // A versão atual lê a linha de menor id; ela é a que vira da Magicria.
        // Linhas extras (se houver) ficam como estão.
        const rules = await client.query(
            `UPDATE house_rules SET playgroup_id = $1
              WHERE id = (SELECT min(id) FROM house_rules) AND playgroup_id IS NULL`,
            [playgroup.id],
        );

        await client.query('COMMIT');

        console.log(`✔ playgroup ${PLAYGROUP_NAME} criado (${playgroup.id}).`);
        console.log(`  dono: conta ${owner.id} (${owner.name})`);
        console.log(`  contas vinculadas: ${members.rowCount} (1 dona, ${members.rowCount - 1} membros)`);
        console.log(`  partidas atribuídas: ${matches.rowCount}`);
        console.log(`  regras da casa atribuídas: ${rules.rowCount}`);
    } catch (error) {
        // O rollback pode falhar se a conexão caiu junto; o erro que importa é o de cima.
        await client.query('ROLLBACK').catch(() => undefined);
        console.error(`✖ nada foi aplicado: ${error.message}`);
        process.exitCode = 1;
    } finally {
        await client.end().catch(() => undefined);
    }
}
