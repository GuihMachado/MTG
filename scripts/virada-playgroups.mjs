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
    console.error('Uso: node scripts/virada-playgroups.mjs --owner-email=<email> [--local]');
    process.exit(1);
}

const { client, describeTarget } = connectionFromArgs();

/** Erro de pré-condição: nada foi aplicado, e a mensagem diz por quê. */
class Refused extends Error {}

console.log(`→ banco: ${describeTarget()}`);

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
