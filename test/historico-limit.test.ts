/**
 * Onda 4 — `GET /match/user/:userId?limit=N`: a Nova partida pede só a última
 * mesa. Sem o parâmetro (ou com valor inválido) a resposta é a de sempre;
 * acima de 50 vale 50.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
let ana: { id: number; token: string };
let bia: { id: number; token: string };
let group: string;
const created: number[] = [];

const get = (path: string) =>
    api.request("GET", path, { token: ana.token, headers: { "X-Playgroup-Id": group } });
const ids = (body: any[]) => body.map(m => m.id);

before(async () => {
    process.env.PLAYGROUPS_ENFORCED = "true";
    api = await startTestApi();
    const a = await api.createUser("Ana");
    const b = await api.createUser("Bia");
    ana = { id: a.id, token: api.tokenFor(a.id) };
    bia = { id: b.id, token: api.tokenFor(b.id) };
    group = (await api.request("POST", "/playgroups", { token: ana.token, body: { name: "Grupo" } })).body.id;
    await api.query(`INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, 'member')`, [group, bia.id]);

    // 53 partidas: dá para ver o teto de 50 e a ordem da mais recente para trás.
    for (let i = 0; i < 53; i++) {
        const start = await api.request("POST", "/match/start", {
            token: ana.token,
            headers: { "X-Playgroup-Id": group },
            body: { players: [{ userId: ana.id, commander: "Atraxa", colors: "WUBG" }, { userId: bia.id, commander: "Krenko", colors: "R" }] },
        });
        assert.equal(start.status, 201, JSON.stringify(start.body));
        created.push(start.body.matchId);
    }
});

after(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    await api.close();
});

test("limit=1 devolve só a partida mais recente, completa", async () => {
    const res = await get(`/match/user/${ana.id}?limit=1`);
    assert.equal(res.status, 200);
    assert.deepEqual(ids(res.body), [Math.max(...created)]);
    // A partida vem com todos os jogadores, não só com a própria pessoa.
    assert.equal(res.body[0].playersConnection.length, 2);
});

test("limit=3 devolve as três mais recentes, da mais nova para trás", async () => {
    const res = await get(`/match/user/${ana.id}?limit=3`);
    const expected = [...created].sort((x, y) => y - x).slice(0, 3);
    assert.deepEqual(ids(res.body), expected);
});

test("sem limit, a resposta é a de hoje: todas, da mais nova para trás", async () => {
    const res = await get(`/match/user/${ana.id}`);
    assert.equal(res.status, 200);
    assert.deepEqual(ids(res.body), [...created].sort((x, y) => y - x));
});

test("limit inválido (0, negativo, texto, fração) responde como sem limit", async () => {
    for (const raw of ["0", "-2", "abc", "1.5", ""]) {
        const res = await get(`/match/user/${ana.id}?limit=${raw}`);
        assert.equal(res.status, 200, raw);
        assert.equal(res.body.length, created.length, `limit=${raw}`);
    }
});

test("limit acima de 50 vale 50", async () => {
    for (const raw of ["51", "999"]) {
        const res = await get(`/match/user/${ana.id}?limit=${raw}`);
        assert.equal(res.status, 200);
        assert.equal(res.body.length, 50, `limit=${raw}`);
        assert.equal(res.body[0].id, Math.max(...created));
    }
});
