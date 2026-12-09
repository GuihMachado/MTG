/**
 * Plano painel-partidas, fase 12 (H.3.3): o placar do Deck da vez conta pelo
 * deck. `GET /match/user/:userId?deck=<uuid>` traz só as partidas em que o
 * assento de `:userId` usou esse deck, e `recent-decks` devolve o `deckId`.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
let ana: { id: number; token: string };
let bia: { id: number; token: string };
let group: string;
let deckA: string; // "Edgar Markov" de Ana
let deckB: string; // outro "Edgar Markov" de Ana: mesmo comandante, outro deck
let deckBia: string;
const byDeck: Record<"A" | "B" | "none" | "biaLent", number[]> = { A: [], B: [], none: [], biaLent: [] };

const headers = () => ({ "X-Playgroup-Id": group });
const get = (path: string) => api.request("GET", path, { token: ana.token, headers: headers() });
const ids = (body: any[]) => body.map(m => m.id);
const desc = (list: number[]) => [...list].sort((x, y) => y - x);

async function play(anaSeat: { deckId?: string; commander?: string }, winner: "ana" | "bia" | null) {
    const res = await api.request("POST", "/match/start", {
        token: ana.token,
        headers: headers(),
        body: { players: [{ userId: ana.id, colors: "B", ...anaSeat }, { userId: bia.id, commander: "Krenko", colors: "R" }] },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const id: number = res.body.matchId;
    if (winner) {
        await api.query(`UPDATE matches SET closed_at = now(), winner_id = $2 WHERE id = $1`, [id, winner === "ana" ? ana.id : bia.id]);
    }
    return id;
}

before(async () => {
    process.env.PLAYGROUPS_ENFORCED = "true";
    api = await startTestApi();
    const a = await api.createUser("Ana");
    const b = await api.createUser("Bia");
    ana = { id: a.id, token: api.tokenFor(a.id) };
    bia = { id: b.id, token: api.tokenFor(b.id) };
    group = (await api.request("POST", "/playgroups", { token: ana.token, body: { name: "Grupo" } })).body.id;
    await api.query(`INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, 'member')`, [group, bia.id]);

    const post = async (token: string, name: string) => {
        const res = await api.request("POST", "/decks", { token, headers: headers(), body: { name } });
        assert.ok(res.status < 300, JSON.stringify(res.body));
        return res.body.id as string;
    };
    deckA = await post(ana.token, "Edgar Markov");
    deckB = await post(ana.token, "Edgar Markov");
    deckBia = await post(bia.token, "Atraxa");

    // Partida sem vínculo, com o mesmo comandante escrito à mão.
    byDeck.none.push(await play({ commander: "Edgar Markov" }, "ana"));
    for (let i = 0; i < 7; i++) byDeck.A.push(await play({ deckId: deckA }, i % 3 === 0 ? "bia" : "ana"));
    for (let i = 0; i < 4; i++) byDeck.B.push(await play({ deckId: deckB }, i % 2 === 0 ? "ana" : "bia"));
    // Ana com o deck de Bia emprestado.
    byDeck.biaLent.push(await play({ deckId: deckBia }, "ana"));
    // Uma aberta com o deck A (a mais nova).
    byDeck.A.push(await play({ deckId: deckA }, null));
});

after(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    await api.close();
});

test("?deck traz só as partidas em que o assento de :userId usou o deck", async () => {
    for (const [deck, expected] of [[deckA, byDeck.A], [deckB, byDeck.B], [deckBia, byDeck.biaLent]] as const) {
        const res = await get(`/match/user/${ana.id}?deck=${deck}`);
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.body), "a resposta continua sendo uma lista");
        assert.deepEqual(ids(res.body), desc(expected));
        for (const match of res.body) {
            const seat = match.playersConnection.find((p: any) => p.user.id === ana.id);
            assert.equal(seat.deck?.id, deck);
        }
    }
});

test("o mesmo comandante em outro deck e a partida sem vínculo ficam fora", async () => {
    const res = await get(`/match/user/${ana.id}?deck=${deckA}`);
    const got = new Set(ids(res.body));
    for (const id of [...byDeck.B, ...byDeck.none]) assert.ok(!got.has(id), `partida ${id} não é do deck A`);
    // Pelo comandante, as três entram juntas — é a diferença que o H.3.3 pediu.
    const byName = await get(`/match/user/${ana.id}?commander=edgar markov`);
    assert.deepEqual(ids(byName.body), desc([...byDeck.A, ...byDeck.B, ...byDeck.none]));
});

test("?deck combina com result, limit e offset", async () => {
    const wins = await get(`/match/user/${ana.id}?deck=${deckA}&result=wins`);
    const all = (await get(`/match/user/${ana.id}?deck=${deckA}`)).body;
    assert.deepEqual(ids(wins.body), ids(all.filter((m: any) => m.winner?.id === ana.id)));
    const page = await get(`/match/user/${ana.id}?deck=${deckA}&limit=3&offset=2`);
    assert.deepEqual(ids(page.body), ids(all).slice(2, 5));
});

test("?deck inválido ou de deck sem partida: ignorado ou vazio", async () => {
    const whole = ids((await get(`/match/user/${ana.id}`)).body);
    for (const raw of ["abc", "", "123", "' OR 1=1 --"]) {
        const res = await get(`/match/user/${ana.id}?deck=${encodeURIComponent(raw)}`);
        assert.equal(res.status, 200, raw);
        assert.deepEqual(ids(res.body), whole, `deck=${raw}`);
    }
    const unknown = await get(`/match/user/${ana.id}?deck=00000000-0000-4000-8000-000000000000`);
    assert.equal(unknown.status, 200);
    assert.deepEqual(unknown.body, []);
});

test("recent-decks devolve o deckId da partida mais recente de cada comandante, ou null", async () => {
    const res = await get(`/match/user/${ana.id}/recent-decks?limit=5`);
    assert.equal(res.status, 200);
    const edgar = res.body.find((d: any) => d.commander === "Edgar Markov");
    const atraxa = res.body.find((d: any) => d.commander === "Atraxa");
    // A mais nova com Edgar é a aberta do deck A; o agrupamento por nome não mudou.
    assert.equal(edgar.deckId, deckA);
    assert.equal(atraxa.deckId, deckBia);
    assert.equal(res.body.filter((d: any) => d.commander === "Edgar Markov").length, 1);

    // Só com a partida sem vínculo, o deckId é null.
    await api.query(`UPDATE match_players SET deck_id = NULL WHERE user_id = $1`, [ana.id]);
    const unlinked = await get(`/match/user/${ana.id}/recent-decks?limit=5`);
    assert.ok(unlinked.body.length > 0);
    assert.ok(unlinked.body.every((d: any) => d.deckId === null));
});
