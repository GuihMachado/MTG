/**
 * Plano painel-partidas — `GET /match/user/:userId` com `?offset`, `?result`
 * e `?commander`: Partidas pede 20 de cada vez, com os filtros valendo no
 * histórico inteiro. Sem os parâmetros, a resposta é a de sempre (ver
 * historico-limit.test.ts).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
let ana: { id: number; token: string };
let bia: { id: number; token: string };
let group: string;

/** O que cada partida é, do ponto de vista de Ana — o gabarito dos filtros. */
interface Seeded {
    id: number;
    open: boolean;
    winner: "ana" | "bia" | null;
    fun: boolean;
    anaCommander: string;
    biaCommander: string;
}
const seeded: Seeded[] = [];

const get = (path: string) =>
    api.request("GET", path, { token: ana.token, headers: { "X-Playgroup-Id": group } });
const ids = (body: any[]) => body.map(m => m.id);

/** O histórico visível: abertas e encerradas com vencedor, da mais nova para trás. */
const visible = () => seeded.filter(m => m.open || m.winner !== null).sort((x, y) => y.id - x.id);
const visibleIds = (filter: (m: Seeded) => boolean = () => true) => visible().filter(filter).map(m => m.id);

before(async () => {
    process.env.PLAYGROUPS_ENFORCED = "true";
    api = await startTestApi();
    const a = await api.createUser("Ana");
    const b = await api.createUser("Bia");
    ana = { id: a.id, token: api.tokenFor(a.id) };
    bia = { id: b.id, token: api.tokenFor(b.id) };
    group = (await api.request("POST", "/playgroups", { token: ana.token, body: { name: "Grupo" } })).body.id;
    await api.query(`INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, 'member')`, [group, bia.id]);

    // 53 partidas com resultados e grafias variados. i % 5: 0 aberta, 1 Ana
    // vence, 2 Bia vence, 3 Ana vence no 4Fun, 4 fechada sem vencedor (fora
    // das listas, com ou sem filtro).
    for (let i = 0; i < 53; i++) {
        const anaCommander = ["Édgar Markov", "edgar markov ", "Atraxa"][i % 3]!;
        const biaCommander = i % 4 === 0 ? "Edgar Markov" : "Krenko";
        const start = await api.request("POST", "/match/start", {
            token: ana.token,
            headers: { "X-Playgroup-Id": group },
            body: { players: [{ userId: ana.id, commander: anaCommander, colors: "WBR" }, { userId: bia.id, commander: biaCommander, colors: "R" }] },
        });
        assert.equal(start.status, 201, JSON.stringify(start.body));
        const id: number = start.body.matchId;
        const kind = i % 5;
        const winner = kind === 1 || kind === 3 ? "ana" : kind === 2 ? "bia" : null;
        const fun = kind === 3;
        if (kind !== 0) {
            await api.query(`UPDATE matches SET closed_at = now(), winner_id = $2, "isFun" = $3 WHERE id = $1`,
                [id, winner === "ana" ? ana.id : winner === "bia" ? bia.id : null, fun]);
        }
        seeded.push({ id, open: kind === 0, winner, fun, anaCommander, biaCommander });
    }
});

after(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    await api.close();
});

test("offset pagina sem repetir nem pular: limit=21 nas páginas 0, 20 e 40", async () => {
    const all = visibleIds();
    assert.ok(all.length > 40, "o gabarito precisa de mais de duas páginas");
    for (const offset of [0, 20, 40]) {
        const res = await get(`/match/user/${ana.id}?limit=21&offset=${offset}`);
        assert.equal(res.status, 200);
        assert.deepEqual(ids(res.body), all.slice(offset, offset + 21), `offset=${offset}`);
        // A partida vem completa, com os dois assentos.
        assert.equal(res.body[0].playersConnection.length, 2);
    }
});

test("a união das páginas de 20 é o histórico inteiro, em ordem e sem repetição", async () => {
    const whole = await get(`/match/user/${ana.id}`);
    const pages: number[] = [];
    for (let offset = 0; ; offset += 20) {
        const res = await get(`/match/user/${ana.id}?limit=20&offset=${offset}`);
        assert.equal(res.status, 200);
        pages.push(...ids(res.body));
        if (res.body.length < 20) break;
    }
    assert.deepEqual(pages, ids(whole.body));
    assert.deepEqual(pages, visibleIds());
    assert.equal(new Set(pages).size, pages.length);
});

test("offset inválido (-1, texto, fração, vazio) vale 0", async () => {
    const first = visibleIds().slice(0, 5);
    for (const raw of ["-1", "abc", "1.5", ""]) {
        const res = await get(`/match/user/${ana.id}?limit=5&offset=${raw}`);
        assert.equal(res.status, 200, raw);
        assert.deepEqual(ids(res.body), first, `offset=${raw}`);
    }
});

test("offset além do fim devolve lista vazia", async () => {
    const res = await get(`/match/user/${ana.id}?limit=20&offset=${visibleIds().length}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, []);
    assert.deepEqual((await get(`/match/user/${ana.id}?offset=999`)).body, []);
});

test("result filtra do ponto de vista de :userId", async () => {
    const cases: Record<string, (m: Seeded) => boolean> = {
        wins: m => m.winner === "ana",
        losses: m => m.winner === "bia",
        fun: m => m.fun,
        open: m => m.open,
    };
    for (const [result, filter] of Object.entries(cases)) {
        const res = await get(`/match/user/${ana.id}?result=${result}`);
        assert.equal(res.status, 200, result);
        assert.ok(res.body.length > 0, `${result} precisa ter partidas no gabarito`);
        assert.deepEqual(ids(res.body), visibleIds(filter), `result=${result}`);
    }
    // Do lado de Bia, as vitórias são as derrotas de Ana.
    const biaWins = await api.request("GET", `/match/user/${bia.id}?result=wins`, { token: ana.token, headers: { "X-Playgroup-Id": group } });
    assert.deepEqual(ids(biaWins.body), visibleIds(m => m.winner === "bia"));
});

test("result inválido responde como sem filtro", async () => {
    for (const raw of ["vitorias", "WINS", ""]) {
        const res = await get(`/match/user/${ana.id}?result=${raw}&limit=21`);
        assert.equal(res.status, 200, raw);
        assert.deepEqual(ids(res.body), visibleIds().slice(0, 21), `result=${raw}`);
    }
});

test("result combina com limit e offset", async () => {
    const wins = visibleIds(m => m.winner === "ana");
    assert.ok(wins.length > 6);
    const res = await get(`/match/user/${ana.id}?result=wins&limit=3&offset=3`);
    assert.deepEqual(ids(res.body), wins.slice(3, 6));
});

test("commander casa sem acento e sem caixa, só no assento de :userId", async () => {
    const edgar = (m: Seeded) => m.anaCommander !== "Atraxa";
    const expected = visibleIds(edgar);
    for (const raw of ["edgar markov", "Édgar Markov", "  EDGAR MARKOV  "]) {
        const res = await get(`/match/user/${ana.id}?commander=${encodeURIComponent(raw)}`);
        assert.equal(res.status, 200, raw);
        assert.deepEqual(ids(res.body), expected, `commander=${raw}`);
    }
    // Bia jogou de Edgar Markov em algumas partidas em que Ana foi de Atraxa:
    // essas não entram no filtro de Ana.
    const biaOnly = visibleIds(m => m.anaCommander === "Atraxa" && m.biaCommander === "Edgar Markov");
    assert.ok(biaOnly.length > 0, "o gabarito precisa do Edgar só do lado de Bia");
    const res = await get(`/match/user/${ana.id}?commander=edgar%20markov`);
    for (const id of biaOnly) assert.ok(!ids(res.body).includes(id), `partida ${id} é de Edgar só no assento de Bia`);
});

test("commander combina com result e página", async () => {
    const expected = visibleIds(m => m.anaCommander !== "Atraxa" && m.winner === "ana");
    assert.ok(expected.length > 4);
    const res = await get(`/match/user/${ana.id}?commander=edgar%20markov&result=wins&limit=2&offset=2`);
    assert.deepEqual(ids(res.body), expected.slice(2, 4));
    const tail = await get(`/match/user/${ana.id}?commander=edgar%20markov&result=wins&offset=${expected.length}`);
    assert.deepEqual(tail.body, []);
});

test("commander sem partida devolve lista vazia; vazio é ignorado", async () => {
    assert.deepEqual((await get(`/match/user/${ana.id}?commander=krenko`)).body, []);
    const blank = await get(`/match/user/${ana.id}?commander=%20&limit=21`);
    assert.deepEqual(ids(blank.body), visibleIds().slice(0, 21));
});
