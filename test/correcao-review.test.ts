/**
 * Fase 11.1 — correções do review (RV1.1, RV1.2, RV1.3, RV1.5, RV1.6).
 *
 * O RV1.5 vem primeiro: a virada só roda com a tabela de playgroups vazia, e
 * os testes deste arquivo dividem o mesmo banco (zerado no início do arquivo).
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
before(async () => { api = await startTestApi(); });
after(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    await api.close();
});
beforeEach(() => { process.env.PLAYGROUPS_ENFORCED = "true"; });

async function newAccount(name?: string) {
    const user = await api.createUser(name);
    return { ...user, token: api.tokenFor(user.id) };
}

type Account = Awaited<ReturnType<typeof newAccount>>;

function call(who: Account, method: string, path: string, body?: unknown, playgroupId?: string) {
    return api.request(method, path, {
        token: who.token,
        body,
        headers: playgroupId ? { "X-Playgroup-Id": playgroupId } : {},
    });
}

function virada(...args: string[]): string {
    return execFileSync(process.execPath, ["scripts/virada-playgroups.mjs", ...args, "--local"], {
        env: { ...process.env, DB_NAME: api.database },
        encoding: "utf8",
    });
}

async function createPlaygroup(owner: Account, name = "Mesa"): Promise<{ id: string; inviteToken: string }> {
    const res = await call(owner, "POST", "/playgroups", { name });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
}

async function addMember(playgroupId: string, userId: number, role: "admin" | "member") {
    await api.query(`INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, $3)`, [playgroupId, userId, role]);
}

type Work = [sql: string, params: unknown[]];

/** Abre uma transação à parte, roda os comandos sem commit e devolve quem a encerra. */
async function holdTransaction(...works: Work[]) {
    const { AppDataSource } = await import("../src/data-source.js");
    const runner = AppDataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    for (const [sql, params] of works) await runner.query(sql, params);
    return async () => {
        await runner.commitTransaction();
        await runner.release();
    };
}

/** Como o withLockedPlaygroup: trava a linha do playgroup antes dos comandos. */
function lockPlaygroup(playgroupId: string, ...works: Work[]) {
    return holdTransaction([`SELECT id FROM playgroups WHERE id = $1 FOR UPDATE`, [playgroupId]], ...works);
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test("RV1.5 partida aberta com a chave desligada depois da virada aparece na Magicria após a reconciliação", async () => {
    process.env.PLAYGROUPS_ENFORCED = "false";
    const dono = await newAccount("Dono");
    const outro = await newAccount("Outro");

    const out = virada(`--owner-email=${dono.email}`);
    assert.match(out, /playgroup Magicria criado/);
    const [{ id: magicria }] = await api.query(`SELECT id FROM playgroups WHERE name = 'Magicria'`);

    // Janela do restart (ou um rollback): a API ainda roda com a chave desligada.
    const start = await call(dono, "POST", "/match/start", {
        players: [{ userId: dono.id, commander: "A" }, { userId: outro.id, commander: "B" }],
    });
    assert.equal(start.status, 201, JSON.stringify(start.body));
    const matchId = start.body.matchId;
    const [{ playgroup_id: before }] = await api.query(`SELECT playgroup_id FROM matches WHERE id = $1`, [matchId]);
    assert.equal(before, null);
    const tardia = await newAccount("Tardia");

    // Chave ligada sem reconciliar: a partida some e a mesa aberta não encerra.
    process.env.PLAYGROUPS_ENFORCED = "true";
    const hidden = await call(dono, "GET", "/match", undefined, magicria);
    assert.equal(hidden.body.some((m: { id: number }) => m.id === matchId), false);

    const rec = virada("--reconcile", `--owner-email=${dono.email}`);
    console.log("RV1.5 reconciliação →", rec.trim().replace(/\n\s*/g, " | "));
    assert.match(rec, /partidas sem playgroup atribuídas: 1/);
    assert.match(rec, /contas ainda sem nenhum playgroup: 1/);

    const finish = await call(dono, "PATCH", `/match/finish/${matchId}`, { winnerId: outro.id, matchTimeInMinutes: 20 }, magicria);
    assert.equal(finish.status, 200, JSON.stringify(finish.body));
    const list = await call(dono, "GET", "/match", undefined, magicria);
    assert.equal(list.body.some((m: { id: number }) => m.id === matchId), true);
    const ranking = await call(dono, "GET", "/match/ranking", undefined, magicria);
    const row = ranking.body.find((r: { userId: number }) => r.userId === outro.id);
    assert.equal(row?.wins, 1, JSON.stringify(ranking.body));

    // Idempotente; --with-accounts vincula a conta criada na janela.
    assert.match(virada("--reconcile", `--owner-email=${dono.email}`), /partidas sem playgroup atribuídas: 0/);
    assert.match(virada("--reconcile", "--with-accounts", `--owner-email=${dono.email}`), /contas vinculadas como membro: 1/);
    const [{ role }] = await api.query(`SELECT role FROM playgroup_members WHERE user_id = $1`, [tardia.id]);
    assert.equal(role, "member");
});

test("RV1.1 DELETE /users/:id só apaga a própria conta, com a chave ligada ou desligada (B7)", async () => {
    const ana = await newAccount("Ana");
    const beto = await newAccount("Beto");

    const alien = await call(ana, "DELETE", `/users/${beto.id}`);
    assert.equal(alien.status, 403, JSON.stringify(alien.body));
    assert.equal((await api.query(`SELECT 1 FROM users WHERE id = $1`, [beto.id])).length, 1);
    assert.equal((await call(ana, "DELETE", `/users/abc`)).status, 400);

    const own = await call(beto, "DELETE", `/users/${beto.id}`);
    assert.equal(own.status, 204);
    assert.equal((await api.query(`SELECT 1 FROM users WHERE id = $1`, [beto.id])).length, 0);
    console.log("RV1.1 DELETE alheio →", alien.status, alien.body.message, "| próprio →", own.status);

    // Chave desligada: a guarda vale igual (decisão B7 do H.3; o front não usa a rota).
    process.env.PLAYGROUPS_ENFORCED = "false";
    const caio = await newAccount("Caio");
    const offAlien = await call(ana, "DELETE", `/users/${caio.id}`);
    assert.equal(offAlien.status, 403, JSON.stringify(offAlien.body));
    assert.equal((await api.query(`SELECT 1 FROM users WHERE id = $1`, [caio.id])).length, 1);
    assert.equal((await call(ana, "DELETE", `/users/abc`)).status, 400);
    assert.equal((await call(caio, "DELETE", `/users/${caio.id}`)).status, 204);
    console.log("RV1.1/B7 chave desligada: DELETE alheio →", offAlien.status, "| próprio → 204");
});

test("RV1.2 dono não apaga a própria conta sem passar a posse; depois de transferir, apaga", async () => {
    const dona = await newAccount("Dona");
    const herdeiro = await newAccount("Herdeiro");
    const pg = await createPlaygroup(dona);
    await addMember(pg.id, herdeiro.id, "member");

    const refused = await call(dona, "DELETE", `/users/${dona.id}`);
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.equal(refused.body.code, "owner-must-transfer");
    const [{ role }] = await api.query(`SELECT role FROM playgroup_members WHERE playgroup_id = $1 AND user_id = $2`, [pg.id, dona.id]);
    assert.equal(role, "owner");

    const transfer = await call(dona, "POST", `/playgroups/${pg.id}/transfer`, { userId: herdeiro.id });
    assert.equal(transfer.status, 200, JSON.stringify(transfer.body));
    assert.equal((await call(dona, "DELETE", `/users/${dona.id}`)).status, 204);
    const owners = await api.query(`SELECT user_id FROM playgroup_members WHERE playgroup_id = $1 AND role = 'owner'`, [pg.id]);
    assert.deepEqual(owners.map(o => Number(o.user_id)), [herdeiro.id]);
    console.log("RV1.2 dono apagando a conta →", refused.status, refused.body.code, "| depois de transferir → 204");
});

test("RV1.3 admin rebaixado enquanto renomeia: o rename espera o lock e é recusado", async () => {
    const dono = await newAccount("Dono R");
    const admin = await newAccount("Admin R");
    const pg = await createPlaygroup(dono, "Nome Antigo");
    await addMember(pg.id, admin.id, "admin");

    // Outra transação (como o setRole) trava o playgroup e rebaixa o admin.
    const commit = await lockPlaygroup(pg.id,
        [`UPDATE playgroup_members SET role = 'member' WHERE playgroup_id = $1 AND user_id = $2`, [pg.id, admin.id]]);
    const pending = call(admin, "PATCH", `/playgroups/${pg.id}`, { name: "Nome Novo" });
    await sleep(300);
    await commit();
    const res = await pending;

    assert.equal(res.status, 403, JSON.stringify(res.body));
    assert.equal(res.body.code, "forbidden-role");
    const [{ name }] = await api.query(`SELECT name FROM playgroups WHERE id = $1`, [pg.id]);
    assert.equal(name, "Nome Antigo");
    console.log("RV1.3 rename concorrente ao rebaixamento →", res.status, res.body.code, "| nome:", name);
});

test("RV1.6 aceitar convite enquanto o playgroup é apagado responde 404 invalid-invite, nunca 500", async () => {
    const dono = await newAccount("Dono C");
    const visita = await newAccount("Visita");
    const pg = await createPlaygroup(dono, "Some Já");

    const commit = await lockPlaygroup(pg.id, [`DELETE FROM playgroups WHERE id = $1`, [pg.id]]);
    const pending = call(visita, "POST", `/invites/${pg.inviteToken}/accept`);
    await sleep(300);
    await commit();
    const res = await pending;

    assert.equal(res.status, 404, JSON.stringify(res.body));
    assert.equal(res.body.code, "invalid-invite");
    console.log("RV1.6 aceite concorrente ao apagar →", res.status, res.body.code);

    // Caminho normal continua: aceitar um convite válido entra.
    const outro = await createPlaygroup(dono, "Fica");
    const ok = await call(visita, "POST", `/invites/${outro.inviteToken}/accept`);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.alreadyMember, false);
});

async function ownersOf(playgroupId: string): Promise<number[]> {
    const rows = await api.query(`SELECT user_id FROM playgroup_members WHERE playgroup_id = $1 AND role = 'owner'`, [playgroupId]);
    return rows.map(r => Number(r.user_id));
}

test("RV2.1 transferência começa primeiro: quem recebe a posse e apaga a conta na mesma hora é recusado", async () => {
    const dono = await newAccount("Dono T1");
    const alvo = await newAccount("Alvo T1");
    const pg = await createPlaygroup(dono, "Corrida A");
    await addMember(pg.id, alvo.id, "member");

    // A transferência (mesma sequência do transferOwnership) segura o lock do playgroup.
    const commit = await lockPlaygroup(pg.id,
        [`UPDATE playgroup_members SET role = 'admin' WHERE playgroup_id = $1 AND user_id = $2`, [pg.id, dono.id]],
        [`UPDATE playgroup_members SET role = 'owner' WHERE playgroup_id = $1 AND user_id = $2`, [pg.id, alvo.id]]);
    const pending = call(alvo, "DELETE", `/users/${alvo.id}`);
    await sleep(300);
    await commit();
    const res = await pending;

    const owners = await ownersOf(pg.id);
    console.log("RV2.1 ordem A (transferir, depois apagar) →", res.status, res.body?.code ?? "", "| donos:", owners.length);
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal(res.body.code, "owner-must-transfer");
    assert.deepEqual(owners, [alvo.id]);
});

test("RV2.1 remoção começa primeiro: a transferência para a conta que some volta inteira com 404", async () => {
    const dono = await newAccount("Dono T2");
    const alvo = await newAccount("Alvo T2");
    const pg = await createPlaygroup(dono, "Corrida B");
    await addMember(pg.id, alvo.id, "member");

    // A remoção da conta segura o vínculo do alvo (cascade) sem commit.
    const commit = await holdTransaction([`DELETE FROM users WHERE id = $1`, [alvo.id]]);
    const pending = call(dono, "POST", `/playgroups/${pg.id}/transfer`, { userId: alvo.id });
    await sleep(300);
    await commit();
    const res = await pending;

    const owners = await ownersOf(pg.id);
    console.log("RV2.1 ordem B (apagar, depois transferir) →", res.status, res.body?.code ?? "", "| donos:", owners.length);
    assert.equal(res.status, 404, JSON.stringify(res.body));
    assert.equal(res.body.code, "member-not-found");
    assert.deepEqual(owners, [dono.id]);
});

test("RV2.2 reconciliação só leva à Magicria partidas cujos jogadores são todos da Magicria", async () => {
    const [mag] = await api.query(
        `SELECT p.id, u.id AS owner_id, u.email FROM playgroups p
           JOIN playgroup_members pm ON pm.playgroup_id = p.id AND pm.role = 'owner'
           JOIN users u ON u.id = pm.user_id
          WHERE p.name = 'Magicria'`);
    const donoMag = { id: Number(mag.owner_id), email: mag.email, token: api.tokenFor(Number(mag.owner_id)) } as Account;
    const parceiro = await newAccount("Parceiro Mag");
    await addMember(mag.id, parceiro.id, "member");
    const q1 = await newAccount("Quinta 1");
    const q2 = await newAccount("Quinta 2");
    const quinta = await createPlaygroup(q1, "Quinta");
    await addMember(quinta.id, q2.id, "member");

    // Rollback: chave desligada, as duas mesas nascem sem playgroup.
    const startOf = async (who: Account, a: Account, b: Account) => {
        const res = await call(who, "POST", "/match/start", {
            players: [{ userId: a.id, commander: "A" }, { userId: b.id, commander: "B" }],
        });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        await call(who, "PATCH", `/match/finish/${res.body.matchId}`, { winnerId: b.id, matchTimeInMinutes: 15 });
        return res.body.matchId as number;
    };
    process.env.PLAYGROUPS_ENFORCED = "false";
    let daMagicria: number, daQuinta: number;
    try {
        daMagicria = await startOf(donoMag, donoMag, parceiro);
        daQuinta = await startOf(q1, q1, q2);
    } finally {
        process.env.PLAYGROUPS_ENFORCED = "true";
    }
    const out = virada("--reconcile", `--owner-email=${mag.email}`);
    console.log("RV2.2 reconciliação →", out.trim().replace(/\n\s*/g, " | "));
    assert.match(out, /partidas sem playgroup atribuídas: 1/);
    assert.match(out, /1 partidas ambíguas não atribuídas/);
    assert.ok(out.includes(`#${daQuinta} `), "a partida da Quinta aparece na lista de ambíguas");

    const rows = await api.query(`SELECT id, playgroup_id FROM matches WHERE id = ANY($1)`, [[daMagicria, daQuinta]]);
    const pgOf = Object.fromEntries(rows.map(r => [Number(r.id), r.playgroup_id]));
    assert.equal(pgOf[daMagicria], mag.id);
    assert.equal(pgOf[daQuinta], null);

    const list = await call(donoMag, "GET", "/match", undefined, mag.id);
    const ids = list.body.map((m: { id: number }) => m.id);
    assert.equal(ids.includes(daMagicria), true);
    assert.equal(ids.includes(daQuinta), false);
    const ranking = await call(donoMag, "GET", "/match/ranking", undefined, mag.id);
    assert.equal(ranking.body.some((r: { userId: number }) => r.userId === q2.id), false, JSON.stringify(ranking.body));

    // Idempotente: rodar de novo não atribui nada e lista a mesma ambígua.
    const again = virada("--reconcile", `--owner-email=${mag.email}`);
    assert.match(again, /partidas sem playgroup atribuídas: 0/);
    assert.match(again, /1 partidas ambíguas não atribuídas/);
});

test("RV3.2 deleteUser real segurado com o lock dos playgroups: a transferência espera e recebe 404", async () => {
    const dono = await newAccount("Dono T3");
    const alvo = await newAccount("Alvo T3");
    const pg = await createPlaygroup(dono, "Corrida C");
    await addMember(pg.id, alvo.id, "member");

    // Segura a linha da conta: o deleteUser real trava os playgroups e para no lock da conta.
    const release = await holdTransaction([`SELECT id FROM users WHERE id = $1 FOR KEY SHARE`, [alvo.id]]);
    const deleting = call(alvo, "DELETE", `/users/${alvo.id}`);
    await sleep(300);
    const transferring = call(dono, "POST", `/playgroups/${pg.id}/transfer`, { userId: alvo.id });
    await sleep(300);
    await release();
    const [del, tr] = await Promise.all([deleting, transferring]);

    const owners = await ownersOf(pg.id);
    console.log("RV3.2 deleteUser real x transferência →", del.status, "|", tr.status, tr.body?.code ?? "", "| donos:", owners.length);
    assert.equal(del.status, 204, JSON.stringify(del.body));
    assert.equal(tr.status, 404, JSON.stringify(tr.body));
    assert.equal(tr.body.code, "member-not-found");
    assert.deepEqual(owners, [dono.id]);
});

test("Criar playgroup enquanto a conta é apagada: nunca sobra playgroup sem dono", async () => {
    // Ordem 1: a criação (já com o vínculo de dono, sem commit) começa primeiro.
    const ana = await newAccount("Cria Primeiro");
    const commit = await holdTransaction(
        [`SELECT id FROM users WHERE id = $1 FOR SHARE`, [ana.id]],
        [`INSERT INTO playgroups (id, name, "inviteToken") VALUES ('00000000-0000-4000-8000-0000000000c1', 'Nasce Já', 'tok-corrida-criar-1')`, []],
        [`INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ('00000000-0000-4000-8000-0000000000c1', $1, 'owner')`, [ana.id]]);
    const deleting = call(ana, "DELETE", `/users/${ana.id}`);
    await sleep(300);
    await commit();
    const del = await deleting;
    const owners1 = await ownersOf("00000000-0000-4000-8000-0000000000c1");
    console.log("corrida criar→apagar →", del.status, del.body?.code ?? "", "| donos:", owners1.length);
    assert.equal(del.status, 409, JSON.stringify(del.body));
    assert.deepEqual(owners1, [ana.id]);

    // Ordem 2: a remoção da conta (sem commit) começa primeiro.
    const beto = await newAccount("Apaga Primeiro");
    const done = await holdTransaction(
        [`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [beto.id]],
        [`DELETE FROM users WHERE id = $1`, [beto.id]]);
    const creating = call(beto, "POST", "/playgroups", { name: "Sem Dono" });
    await sleep(300);
    await done();
    const cr = await creating;
    const orphans = await api.query(
        `SELECT p.id FROM playgroups p WHERE NOT EXISTS (SELECT 1 FROM playgroup_members pm WHERE pm.playgroup_id = p.id AND pm.role = 'owner')`);
    console.log("corrida apagar→criar →", cr.status, cr.body?.code ?? "", "| playgroups sem dono:", orphans.length);
    assert.equal(cr.status, 404, JSON.stringify(cr.body));
    assert.equal(cr.body.code, "user-not-found");
    assert.equal(orphans.length, 0);
});

