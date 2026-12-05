/**
 * Fase 4 — isolamento dos dados de jogo (RN-001) com a chave ligada.
 *
 * Arranjo: playgroups A e B com contas e partidas próprias, uma conta nos
 * dois e uma conta sem playgroup. O último teste enumera as rotas dos routers
 * de jogo: rota nova sem caso aqui faz a suíte falhar.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;

type Account = { id: number; name: string; token: string };
let ana: Account, abel: Account, bia: Account, beto: Account, duda: Account, nina: Account;
let A: string, B: string;
let matchA: number, matchB: number;

/** Rotas exercitadas pelos casos abaixo — conferidas contra os routers no fim. */
const covered = new Set<string>();
const cover = (method: string, path: string) => covered.add(`${method} ${path}`);

async function account(name: string): Promise<Account> {
    const user = await api.createUser(name);
    return { id: user.id, name, token: api.tokenFor(user.id) };
}

function as(who: Account, playgroupId?: string) {
    const headers = playgroupId ? { "X-Playgroup-Id": playgroupId } : undefined;
    return {
        get: (path: string) => api.request("GET", path, { token: who.token, headers }),
        post: (path: string, body?: unknown) => api.request("POST", path, { token: who.token, headers, body: body ?? {} }),
        put: (path: string, body?: unknown) => api.request("PUT", path, { token: who.token, headers, body: body ?? {} }),
        patch: (path: string, body?: unknown) => api.request("PATCH", path, { token: who.token, headers, body: body ?? {} }),
    };
}

async function link(playgroupId: string, who: Account, role: "admin" | "member" = "member") {
    await api.query(`INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, $3)`, [playgroupId, who.id, role]);
}
async function unlink(playgroupId: string, who: Account) {
    await api.query(`DELETE FROM playgroup_members WHERE playgroup_id = $1 AND user_id = $2`, [playgroupId, who.id]);
}

/** Abre e (opcionalmente) encerra uma partida pelo próprio app. */
async function play(by: Account, playgroupId: string, players: Account[], winner?: Account, isFun = false): Promise<number> {
    const start = await as(by, playgroupId).post("/match/start", {
        isFun,
        players: players.map(p => ({ userId: p.id, commander: `Comandante de ${p.name}`, colors: "WU" })),
    });
    assert.equal(start.status, 201, JSON.stringify(start.body));
    if (winner) {
        const finish = await as(by, playgroupId).patch(`/match/finish/${start.body.matchId}`, { winnerId: winner.id, matchTimeInMinutes: 30 });
        assert.equal(finish.status, 200, JSON.stringify(finish.body));
    }
    return start.body.matchId;
}

before(async () => {
    process.env.PLAYGROUPS_ENFORCED = "true";
    api = await startTestApi();
    [ana, abel, bia, beto, duda, nina] = await Promise.all(
        ["Ana", "Abel", "Bia", "Beto", "Duda", "Nina"].map(account),
    );
    A = (await as(ana).post("/playgroups", { name: "Grupo A" })).body.id;
    B = (await as(bia).post("/playgroups", { name: "Grupo B" })).body.id;
    await link(A, abel);
    await link(B, beto);
    await link(A, duda);
    await link(B, duda);

    matchA = await play(ana, A, [ana, abel], ana);
    matchB = await play(bia, B, [bia, beto], bia);
});

after(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    await api.close();
});

const ids = (list: any[]) => list.map(m => m.id).sort((x, y) => x - y);

test("C4.1 histórico, ranking, estatísticas, decks recentes e regras de um playgroup não trazem nada do outro", async () => {
    cover("GET", "/"); cover("GET", "/ranking"); cover("GET", "/user/:userId");
    cover("GET", "/user/:userId/stats"); cover("GET", "/user/:userId/recent-decks");

    const histA = await as(ana, A).get("/match");
    const histB = await as(bia, B).get("/match");
    assert.deepEqual(ids(histA.body), [matchA]);
    assert.deepEqual(ids(histB.body), [matchB]);

    const rankA = await as(ana, A).get("/match/ranking");
    const rankB = await as(bia, B).get("/match/ranking");
    assert.deepEqual(rankA.body.map((r: any) => r.userName).sort(), ["Abel", "Ana", "Duda"]);
    assert.deepEqual(rankB.body.map((r: any) => r.userName).sort(), ["Beto", "Bia", "Duda"]);

    // Duda está nos dois: o histórico e os números dela seguem o cabeçalho.
    assert.deepEqual(ids((await as(duda, A).get(`/match/user/${ana.id}`)).body), [matchA]);
    assert.deepEqual((await as(duda, B).get(`/match/user/${ana.id}`)).body, []);
    const statsA = (await as(duda, A).get(`/match/user/${ana.id}/stats`)).body;
    assert.deepEqual(statsA, { wins: 1, losses: 0, total: 1, winRate: 100 });
    const recentA = (await as(duda, A).get(`/match/user/${abel.id}/recent-decks`)).body;
    assert.deepEqual(recentA.map((d: any) => d.commander), ["Comandante de Abel"]);
    assert.deepEqual((await as(duda, B).get(`/match/user/${abel.id}/recent-decks`)).body, []);

    // Regras: documentos distintos.
    await as(ana, A).put("/house-rules", { title: "Regras do A", subtitle: "", sections: [], banlist: [] });
    assert.equal((await as(duda, A).get("/house-rules")).body.title, "Regras do A");
    assert.equal((await as(duda, B).get("/house-rules")).body.title, "Regras da Casa");

    // Registrar partida em A não mexe em nenhum número de B.
    const before = (await as(bia, B).get("/match/ranking")).body;
    await play(ana, A, [ana, abel, duda], duda);
    const afterRank = (await as(bia, B).get("/match/ranking")).body;
    assert.deepEqual(afterRank, before);
    console.log("C4.1 /match A →", JSON.stringify(ids(histA.body)), "| B →", JSON.stringify(ids(histB.body)),
        "| ranking A →", JSON.stringify(rankA.body.map((r: any) => [r.userName, r.wins, r.totalMatches])),
        "| ranking B antes == depois da partida em A:", JSON.stringify(afterRank) === JSON.stringify(before));
});

test("C4.2 endereço direto a dado de playgroup alheio responde igual a inexistente", async () => {
    cover("GET", "/:id"); cover("PATCH", "/finish/:id"); cover("PUT", "/:id/table");
    const openB = await play(bia, B, [bia, beto]);
    const ghost = 987654;

    const pairs: [string, any, any][] = [
        ["GET /match/:id", await as(ana, A).get(`/match/${openB}`), await as(ana, A).get(`/match/${ghost}`)],
        ["PATCH /match/finish/:id",
            await as(ana, A).patch(`/match/finish/${openB}`, { winnerId: bia.id, matchTimeInMinutes: 1 }),
            await as(ana, A).patch(`/match/finish/${ghost}`, { winnerId: bia.id, matchTimeInMinutes: 1 })],
        ["PUT /match/:id/table",
            await as(ana, A).put(`/match/${openB}/table`, { seats: [] }),
            await as(ana, A).put(`/match/${ghost}/table`, { seats: [] })],
        ["GET /match/user/:id", await as(ana, A).get(`/match/user/${bia.id}`), await as(ana, A).get(`/match/user/${ghost}`)],
        ["GET /match/user/:id/stats", await as(ana, A).get(`/match/user/${bia.id}/stats`), await as(ana, A).get(`/match/user/${ghost}/stats`)],
        ["GET /match/user/:id/recent-decks", await as(ana, A).get(`/match/user/${bia.id}/recent-decks`), await as(ana, A).get(`/match/user/${ghost}/recent-decks`)],
    ];
    for (const [label, alien, missing] of pairs) {
        assert.deepEqual({ status: alien.status, body: alien.body }, { status: missing.status, body: missing.body }, label);
    }
    // A partida de B continua intacta.
    const [row] = await api.query(`SELECT winner_id, "tableState" FROM matches WHERE id = $1`, [openB]);
    assert.equal(row.winner_id, null);
    assert.equal(row.tableState, null);

    // Cabeçalho com playgroup alheio ou apagado: 403 not-a-member idêntico.
    const C = (await as(abel).post("/playgroups", { name: "Grupo C" })).body.id;
    await api.query(`DELETE FROM playgroups WHERE id = $1`, [C]);
    const alienHeader = await as(abel, B).get("/match");
    const deletedHeader = await as(abel, C).get("/match");
    assert.equal(alienHeader.status, 403);
    assert.deepEqual(alienHeader.body, { message: "Você não faz parte deste playgroup.", code: "not-a-member" });
    assert.deepEqual({ s: deletedHeader.status, b: deletedHeader.body }, { s: alienHeader.status, b: alienHeader.body });
    console.log("C4.2 alheio x inexistente:", pairs.map(([l, a]) => `${l} ${a.status}`).join(" | "),
        "| cabeçalho alheio/apagado →", alienHeader.status, deletedHeader.status, JSON.stringify(alienHeader.body));
});

test("C4.3 na nova partida só membros atuais do playgroup ativo e os decks deles", async () => {
    cover("GET", "/users"); cover("GET", "/decks/table"); cover("POST", "/start"); cover("POST", "/decks/player/:userId");

    const users = (await as(ana, A).get("/users")).body;
    assert.deepEqual(users.map((u: any) => u.name).sort(), ["Abel", "Ana", "Duda"]);
    assert.ok(users.every((u: any) => !("email" in u)));

    const deckAna = (await as(ana).post("/decks", { name: "Deck da Ana" })).body;
    const deckBia = (await as(bia).post("/decks", { name: "Deck da Bia" })).body;
    const table = (await as(ana, A).get("/decks/table")).body;
    const tableNames = table.decks.map((d: any) => d.name);
    assert.ok(tableNames.includes("Deck da Ana"));
    assert.ok(!tableNames.includes("Deck da Bia"));

    const withOutsider = await as(ana, A).post("/match/start", {
        players: [{ userId: ana.id, commander: "X" }, { userId: bia.id, commander: "Y" }],
    });
    assert.equal(withOutsider.status, 400);
    assert.equal(withOutsider.body.message, "Todos os jogadores precisam ser membros do playgroup.");

    const withOutsiderDeck = await as(ana, A).post("/match/start", {
        players: [{ userId: ana.id, deckId: deckAna.id }, { userId: abel.id, deckId: deckBia.id }],
    });
    assert.equal(withOutsiderDeck.status, 400);
    assert.equal(withOutsiderDeck.body.message, "Um dos decks escolhidos é de quem não está no playgroup.");

    const forOutsider = await as(ana, A).post(`/decks/player/${bia.id}`, { name: "Intruso" });
    assert.notEqual(forOutsider.status, 201);
    assert.equal(forOutsider.body.message, "Esse jogador não está no playgroup.");
    const forMember = await as(ana, A).post(`/decks/player/${abel.id}`, { name: "Deck rápido do Abel" });
    assert.equal(forMember.status, 201);
    console.log("C4.3 /users A →", JSON.stringify(users.map((u: any) => u.name)), "| decks da mesa A →", JSON.stringify(tableNames),
        "| jogador de fora →", withOutsider.status, "| deck de fora →", withOutsiderDeck.status,
        "| deck rápido p/ quem não é membro →", forOutsider.status, JSON.stringify(forOutsider.body));
});

test("C4.4 a partida pertence ao playgroup ativo na abertura, para sempre", async () => {
    const start = await as(duda, A).post("/match/start", {
        players: [{ userId: duda.id, commander: "D" }, { userId: ana.id, commander: "A" }],
    });
    assert.equal(start.status, 201);
    const id = start.body.matchId;
    const playgroupOf = async () => (await api.query(`SELECT playgroup_id FROM matches WHERE id = $1`, [id]))[0].playgroup_id;
    assert.equal(await playgroupOf(), A);

    // Lida e encerrada com o cabeçalho B: continua em A.
    assert.equal((await as(duda, B).get(`/match/${id}`)).status, 200);
    const finish = await as(duda, B).patch(`/match/finish/${id}`, { winnerId: duda.id, matchTimeInMinutes: 12 });
    assert.equal(finish.status, 200);
    assert.equal(await playgroupOf(), A);
    assert.ok(ids((await as(duda, A).get("/match")).body).includes(id));
    assert.ok(!ids((await as(duda, B).get("/match")).body).includes(id));
    console.log("C4.4 aberta com A →", await playgroupOf() === A ? "playgroup A" : "?", "| encerrada com cabeçalho B → continua em A e só no histórico de A");
});

test("C4.5 quem saiu some do ranking e da escolha de jogadores, mas segue no histórico", async () => {
    const rankBefore = (await as(ana, A).get("/match/ranking")).body;
    const abelBefore = rankBefore.find((r: any) => r.userId === abel.id);
    const anaBefore = rankBefore.find((r: any) => r.userId === ana.id);
    assert.ok(abelBefore);

    await unlink(A, abel);
    const rankOut = (await as(ana, A).get("/match/ranking")).body;
    assert.ok(!rankOut.some((r: any) => r.userId === abel.id));
    assert.ok(!(await as(ana, A).get("/users")).body.some((u: any) => u.id === abel.id));
    // Os números de quem ficou não mudam: as partidas com o Abel seguem contando.
    assert.deepEqual(rankOut.find((r: any) => r.userId === ana.id), anaBefore);

    const hist = (await as(ana, A).get("/match")).body;
    const first = hist.find((m: any) => m.id === matchA);
    const seat = first.playersConnection.find((p: any) => p.user.id === abel.id);
    assert.equal(seat.user.name, "Abel");
    assert.equal(seat.commander, "Comandante de Abel");
    assert.equal(seat.colors, "WU");

    await link(A, abel);
    const abelBack = (await as(ana, A).get("/match/ranking")).body.find((r: any) => r.userId === abel.id);
    assert.deepEqual(abelBack, abelBefore);
    console.log("C4.5 Abel antes →", JSON.stringify(abelBefore), "| fora do ranking/users após sair: true | histórico mantém",
        JSON.stringify({ name: seat.user.name, commander: seat.commander }), "| de volta →", JSON.stringify(abelBack));
});

test("C4.6 partida com jogador removido é encerrada por quem ficou, inclusive com ele como vencedor", async () => {
    const open = await play(ana, A, [ana, abel]);
    await unlink(A, abel);

    const byRemoved = await as(abel).patch(`/match/finish/${open}`, { winnerId: abel.id, matchTimeInMinutes: 5 });
    assert.equal(byRemoved.status, 400);
    assert.equal(byRemoved.body.message, "Partida não encontrada.");

    const byStayer = await as(ana, A).patch(`/match/finish/${open}`, { winnerId: abel.id, matchTimeInMinutes: 5 });
    assert.equal(byStayer.status, 200, JSON.stringify(byStayer.body));
    const [row] = await api.query(`SELECT winner_id FROM matches WHERE id = $1`, [open]);
    assert.equal(row.winner_id, abel.id);
    await link(A, abel);
    console.log("C4.6 encerrar pelo removido →", byRemoved.status, JSON.stringify(byRemoved.body), "| por quem ficou, vencedor = removido →", byStayer.status);
});

test("C4.7 cada playgroup tem as próprias Regras da Casa, nascendo no documento padrão", async () => {
    cover("GET", "/house-rules"); cover("PUT", "/house-rules"); cover("POST", "/house-rules/reset");
    const fresh = (await as(nina).post("/playgroups", { name: "Novo" })).body.id;
    const doc = await as(nina, fresh).get("/house-rules");
    assert.equal(doc.status, 200);
    assert.equal(doc.body.title, "Regras da Casa");
    assert.ok(doc.body.sections.length >= 6);
    assert.ok(!("playgroup" in doc.body));

    // PUT por membro comum em B altera só B.
    const rulesA = (await as(ana, A).get("/house-rules")).body;
    const put = await as(beto, B).put("/house-rules", { title: "Do Beto", subtitle: "", sections: [], banlist: [] });
    assert.equal(put.status, 200);
    assert.equal((await as(bia, B).get("/house-rules")).body.title, "Do Beto");
    assert.deepEqual((await as(ana, A).get("/house-rules")).body, rulesA);

    // Reset em B não toca A.
    const reset = await as(bia, B).post("/house-rules/reset");
    assert.equal(reset.body.title, "Regras da Casa");
    assert.deepEqual((await as(ana, A).get("/house-rules")).body, rulesA);
    const rows = await api.query(`SELECT count(*)::int AS n FROM house_rules WHERE playgroup_id IS NOT NULL`);
    await api.query(`DELETE FROM playgroup_members WHERE user_id = $1`, [nina.id]);
    console.log("C4.7 playgroup novo →", doc.body.title, `(${doc.body.sections.length} seções) | PUT do membro em B: B="Do Beto", A intacto | reset em B não toca A | linhas por playgroup:`, rows[0].n);
});

test("C4.8 o total geral soma só os playgroups atuais, com as regras do ranking", async () => {
    cover("GET", "/total");
    const tito = await account("Tito");
    await link(A, tito);
    await link(B, tito);
    await play(ana, A, [ana, tito], tito);            // conta: vitória
    await play(bia, B, [bia, tito], bia);             // conta: derrota
    await play(bia, B, [bia, tito], tito, true);      // 4Fun: fora
    await play(bia, B, [bia, tito]);                  // aberta: fora

    const total = await as(tito).get("/match/total");
    assert.equal(total.status, 200);
    assert.deepEqual(Object.keys(total.body).sort(), ["total", "winRate", "wins"]);
    assert.deepEqual(total.body, { wins: 1, total: 2, winRate: 50 });

    await unlink(B, tito);
    const afterLeaving = (await as(tito).get("/match/total")).body;
    assert.deepEqual(afterLeaving, { wins: 1, total: 1, winRate: 100 });
    console.log("C4.8 total →", JSON.stringify(total.body), "| depois de sair do B →", JSON.stringify(afterLeaving));
});

test("C4.9 conta sem playgroup é recusada nas rotas de jogo e atendida no resto", async () => {
    const solo = await account("Solo");
    const refused = [];
    for (const path of ["/match", "/match/ranking", "/house-rules", "/users", `/match/user/${solo.id}`, "/decks/table"]) {
        const res = await as(solo).get(path);
        assert.equal(res.status, 409, path);
        assert.deepEqual(res.body, { message: "Você ainda não está em nenhum playgroup.", code: "no-playgroup" });
        refused.push(`${path} ${res.status}`);
    }
    const served = [];
    for (const path of ["/collection", "/decks", "/match/total", `/users/${solo.id}`, "/playgroups", "/mtg/search?name=Sol%20Ring"]) {
        const res = await as(solo).get(path);
        assert.ok(res.status !== 409 && res.status !== 401 && res.status !== 403, `${path} → ${res.status}`);
        served.push(`${path} ${res.status}`);
    }
    for (const path of ["/collection", "/decks", "/match/total", `/users/${solo.id}`, "/playgroups"]) {
        assert.equal((await as(solo).get(path)).status, 200, path);
    }
    console.log("C4.9 recusadas:", refused.join(" | "), "|| atendidas:", served.join(" | "));
});

test("GET /users/:id só para a própria conta ou quem divide playgroup", async () => {
    cover("GET", "/users/:id");
    assert.equal((await as(ana).get(`/users/${ana.id}`)).status, 200);
    assert.equal((await as(ana).get(`/users/${duda.id}`)).status, 200);
    const alien = await as(ana).get(`/users/${beto.id}`);
    const missing = await as(ana).get(`/users/987654`);
    assert.deepEqual({ s: alien.status, b: alien.body }, { s: missing.status, b: missing.body });
    assert.equal(alien.status, 404);
});

test("toda rota dos routers de jogo tem caso nesta suíte", async () => {
    // Rotas de perfil (PUT/DELETE /users/:id) são da própria conta, não de playgroup.
    cover("PUT", "/users/:id"); cover("DELETE", "/users/:id");
    const routers: [string, string][] = [
        ["../src/routers/match-router.js", ""],
        ["../src/routers/house-rules-router.js", "/house-rules"],
        ["../src/routers/user-router.js", "/users"],
    ];
    const missing: string[] = [];
    let enumerated = 0;
    for (const [file, prefix] of routers) {
        const { default: router } = await import(file);
        for (const layer of router.stack) {
            if (!layer.route) continue;
            for (const method of Object.keys(layer.route.methods)) {
                enumerated += 1;
                const key = `${method.toUpperCase()} ${prefix}${layer.route.path === "/" && prefix ? "" : layer.route.path}`;
                const normalized = key.endsWith(" ") ? key.trim() : key;
                if (!covered.has(normalized) && !covered.has(`${method.toUpperCase()} ${prefix || ""}${layer.route.path}`)) missing.push(normalized);
            }
        }
    }
    // 10 de partida + 3 de regras + 4 de usuários: a varredura não pode passar vazia.
    assert.equal(enumerated, 17);
    assert.ok(covered.has("GET /decks/table"));
    assert.deepEqual(missing, [], `rotas sem caso de isolamento: ${missing.join(", ")}`);
    console.log(`rotas enumeradas nos routers: ${enumerated}; cobertas:`, [...covered].sort().join(", "));
});
