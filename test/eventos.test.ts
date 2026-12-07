import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;

before(async () => {
    api = await startTestApi();
});

after(async () => {
    await api?.close();
});

beforeEach(async () => {
    await api.query(`DELETE FROM ux_events`);
});

const SESSION = "3f1c2b9a-7d4e-4c1a-9b2e-5a6d7c8e9f01";

/** Como o front manda: sendBeacon com text/plain, sem cabeçalho de sessão. */
async function beacon(body: unknown) {
    const response = await fetch(`${api.baseUrl}/events`, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
}

test("eventos: grava um lote anônimo enviado como text/plain", async () => {
    const now = Date.now();
    const res = await beacon({
        session: SESSION,
        events: [
            { name: "tela_vista", route: "/matchs/:id", at: now, props: { instalado: true, largura: "celular" } },
            { name: "vida_ajustada", route: "/match", at: now, props: { assento: 2, delta: -1, jogadores: 4 } },
        ],
    });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    assert.equal(res.body.accepted, 2);

    const rows = await api.query(`SELECT name, route, session, props FROM ux_events ORDER BY id`);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
        name: "tela_vista",
        route: "/matchs/:id",
        session: SESSION,
        props: { instalado: true, largura: "celular" },
    });
});

test("eventos: também aceita JSON e não exige sessão de login", async () => {
    const res = await api.request("POST", "/events", {
        body: { session: SESSION, events: [{ name: "busca_carta", props: { resultados: 0 } }] },
    });
    assert.equal(res.status, 202);
    assert.equal(res.body.accepted, 1);
});

test("eventos: nome desconhecido é ignorado sem derrubar o lote", async () => {
    const res = await beacon({
        session: SESSION,
        events: [{ name: "evento_do_futuro" }, { name: "pin_criado" }],
    });
    assert.equal(res.status, 202);
    assert.equal(res.body.accepted, 1);
    const rows = await api.query(`SELECT name FROM ux_events`);
    assert.deepEqual(rows.map(r => r.name), ["pin_criado"]);
});

test("eventos: recusa dado que poderia identificar alguém", async () => {
    const email = await beacon({ session: SESSION, events: [{ name: "tela_vista", props: { quem: "ana@exemplo.dev" } }] });
    assert.equal(email.status, 400);

    const longo = await beacon({ session: SESSION, events: [{ name: "tela_vista", props: { texto: "x".repeat(41) } }] });
    assert.equal(longo.status, 400);

    const aninhado = await beacon({ session: SESSION, events: [{ name: "tela_vista", props: { obj: { a: 1 } } }] });
    assert.equal(aninhado.status, 400);

    const rotaComQuery = await beacon({ session: SESSION, events: [{ name: "tela_vista", route: "/convite/abc?x=1" }] });
    assert.equal(rotaComQuery.status, 400);

    const rows = await api.query(`SELECT 1 FROM ux_events`);
    assert.equal(rows.length, 0);
});

test("eventos: recusa lote malformado", async () => {
    assert.equal((await beacon("não é json")).status, 400);
    assert.equal((await beacon({ session: "x", events: [{ name: "pin_criado" }] })).status, 400);
    assert.equal((await beacon({ session: SESSION, events: [] })).status, 400);
    const muitos = Array.from({ length: 51 }, () => ({ name: "pin_criado" }));
    assert.equal((await beacon({ session: SESSION, events: muitos })).status, 400);
});

test("eventos: hora absurda do aparelho vira a hora de chegada", async () => {
    const res = await beacon({ session: SESSION, events: [{ name: "pin_criado", at: 0 }] });
    assert.equal(res.status, 202);
    const [row] = await api.query(`SELECT "occurredAt", "receivedAt" FROM ux_events`);
    const skew = Math.abs(new Date(row.occurredAt).getTime() - new Date(row.receivedAt).getTime());
    assert.ok(skew < 60_000, `diferença de ${skew} ms`);
});
