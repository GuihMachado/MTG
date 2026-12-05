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

/** Abre uma transação à parte que trava a linha do playgroup e devolve quem a encerra. */
async function lockPlaygroup(playgroupId: string, work: string, params: unknown[]) {
    const { AppDataSource } = await import("../src/data-source.js");
    const runner = AppDataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query(`SELECT id FROM playgroups WHERE id = $1 FOR UPDATE`, [playgroupId]);
    await runner.query(work, params);
    return async () => {
        await runner.commitTransaction();
        await runner.release();
    };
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

test("RV1.1 com a chave ligada, DELETE /users/:id só apaga a própria conta", async () => {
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

    // Chave desligada: comportamento de antes (o front não usa a rota).
    process.env.PLAYGROUPS_ENFORCED = "false";
    const caio = await newAccount("Caio");
    assert.equal((await call(ana, "DELETE", `/users/${caio.id}`)).status, 204);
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
        `UPDATE playgroup_members SET role = 'member' WHERE playgroup_id = $1 AND user_id = $2`, [pg.id, admin.id]);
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

    const commit = await lockPlaygroup(pg.id, `DELETE FROM playgroups WHERE id = $1`, [pg.id]);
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
