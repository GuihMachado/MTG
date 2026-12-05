/**
 * Fase 4 — regressão com PLAYGROUPS_ENFORCED desligada: mesmo com playgroups
 * e filiações no banco (o estado depois da virada, ou um rollback), as rotas
 * de jogo se comportam como antes da feature — tudo global, cabeçalho
 * ignorado, partida nova sem playgroup.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
type Account = { id: number; name: string; token: string };
let membro: Account, outro: Account, solto: Account;
let P: string;

const ghostPlaygroup = "00000000-0000-4000-8000-000000000000";

async function account(name: string): Promise<Account> {
    const user = await api.createUser(name);
    return { id: user.id, name, token: api.tokenFor(user.id) };
}
const call = (who: Account, method: string, path: string, body?: unknown) =>
    api.request(method, path, { token: who.token, body, headers: { "X-Playgroup-Id": ghostPlaygroup } });

before(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    api = await startTestApi();
    [membro, outro, solto] = await Promise.all(["Membro", "Outro", "Solto"].map(account));
    const [row] = await api.query(
        `INSERT INTO playgroups (name, "inviteToken") VALUES ('Magicria', 'token-de-teste') RETURNING id`,
    );
    P = row.id;
    await api.query(`INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member')`, [P, membro.id, outro.id]);
});

after(async () => { await api.close(); });

test("C4.10 chave desligada: rotas de jogo globais, cabeçalho ignorado, partida sem playgroup", async () => {
    // Partida nova (com cabeçalho de playgroup inexistente, que deve ser ignorado).
    const start = await call(solto, "POST", "/match/start", {
        players: [{ userId: solto.id, commander: "S" }, { userId: membro.id, commander: "M" }],
    });
    assert.equal(start.status, 201, JSON.stringify(start.body));
    const fresh = start.body.matchId;
    const [{ playgroup_id }] = await api.query(`SELECT playgroup_id FROM matches WHERE id = $1`, [fresh]);
    assert.equal(playgroup_id, null);

    // Uma partida "da Magicria" (como a virada deixa) continua visível a todos.
    const other = (await call(membro, "POST", "/match/start", {
        players: [{ userId: membro.id, commander: "M" }, { userId: outro.id, commander: "O" }],
    })).body.matchId;
    await api.query(`UPDATE matches SET playgroup_id = $1 WHERE id = $2`, [P, other]);

    const finish = await call(solto, "PATCH", `/match/finish/${other}`, { winnerId: outro.id, matchTimeInMinutes: 3 });
    assert.equal(finish.status, 200, JSON.stringify(finish.body));
    assert.equal((await call(solto, "GET", `/match/${other}`)).status, 200);
    assert.equal((await call(solto, "PUT", `/match/${fresh}/table`, { startingLife: 40, seats: [
        { userId: solto.id, seatColor: "R", life: 40, poison: 0, counters: {} },
        { userId: membro.id, seatColor: "U", life: 38, poison: 0, counters: {} },
    ] })).status, 200);

    const all = (await call(solto, "GET", "/match")).body.map((m: any) => m.id).sort();
    assert.deepEqual(all, [fresh, other].sort());
    const users = (await call(solto, "GET", "/users")).body.map((u: any) => u.name).sort();
    assert.deepEqual(users, ["Membro", "Outro", "Solto"]);
    const ranking = (await call(solto, "GET", "/match/ranking")).body.map((r: any) => r.userName).sort();
    assert.deepEqual(ranking, ["Membro", "Outro", "Solto"]);
    assert.equal((await call(solto, "GET", `/users/${outro.id}`)).status, 200);
    assert.deepEqual((await call(solto, "GET", `/match/user/${outro.id}/stats`)).body, { wins: 1, losses: 0, total: 1, winRate: 100 });

    // Regras: a linha de menor id, para qualquer conta.
    const rules = await call(solto, "GET", "/house-rules");
    assert.equal(rules.status, 200);
    const [first] = await api.query(`SELECT min(id)::int AS id FROM house_rules`);
    assert.equal(rules.body.id, first.id);
    const [{ n }] = await api.query(`SELECT count(*)::int AS n FROM house_rules`);
    assert.equal(n, 1);

    // Decks da mesa de todas as contas; deck rápido para qualquer conta ativa.
    await api.request("POST", "/decks", { token: outro.token, body: { name: "Deck do Outro" } });
    const table = (await call(solto, "GET", "/decks/table")).body.decks.map((d: any) => d.name);
    assert.ok(table.includes("Deck do Outro"));
    assert.equal((await call(solto, "POST", `/decks/player/${outro.id}`, { name: "Rápido" })).status, 201);

    // Total geral: todas as partidas da conta, regras do ranking.
    assert.deepEqual((await call(outro, "GET", "/match/total")).body, { wins: 1, total: 1, winRate: 100 });

    // Nenhuma rota de jogo devolve 403/409 de playgroup.
    for (const path of ["/match", "/match/ranking", "/house-rules", "/users", "/decks/table", `/match/user/${solto.id}`]) {
        const res = await call(solto, "GET", path);
        assert.equal(res.status, 200, path);
    }
    console.log("C4.10 chave desligada: partida nova com playgroup_id =", playgroup_id,
        "| /match →", JSON.stringify(all), "| /users →", JSON.stringify(users), "| ranking →", JSON.stringify(ranking),
        "| regras = linha de menor id:", rules.body.id === first.id, "| cabeçalho inexistente ignorado (todas 200)");
});
