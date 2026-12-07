/**
 * Plano mesa-assento, fase 2 — partida fechada sem vencedor e encerramento
 * repetível. `closed_at` marca a partida encerrada; vencedor nulo com
 * `closed_at` é descartada: fora do ranking, das estatísticas e das listas.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
type Account = { id: number; name: string; token: string };
let ana: Account, bruno: Account, carla: Account;

async function account(name: string): Promise<Account> {
    const user = await api.createUser(name);
    return { id: user.id, name, token: api.tokenFor(user.id) };
}
const call = (who: Account, method: string, path: string, body?: unknown) =>
    api.request(method, path, { token: who.token, body });

async function newMatch(players: Account[] = [ana, bruno, carla]): Promise<number> {
    const start = await call(players[0]!, "POST", "/match/start", {
        players: players.map(p => ({ userId: p.id, commander: `Comandante de ${p.name}` })),
    });
    assert.equal(start.status, 201, JSON.stringify(start.body));
    return start.body.matchId;
}
const row = async (id: number) =>
    (await api.query(`SELECT winner_id, closed_at, "matchTime" FROM matches WHERE id = $1`, [id]))[0];

const table = (life: number) => ({
    startingLife: 40,
    seats: [ana, bruno, carla].map((p, i) => ({ userId: p.id, seatColor: "W", life: i === 0 ? life : 40, poison: 0, counters: {} })),
});

before(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    api = await startTestApi();
    [ana, bruno, carla] = await Promise.all(["Ana", "Bruno", "Carla"].map(account));
});

after(async () => { await api.close(); });

test("C2.1 a coluna closed_at existe, timestamptz e nula", async () => {
    const [col] = await api.query(
        `SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'matches' AND column_name = 'closed_at'`,
    );
    assert.deepEqual(col, { data_type: "timestamp with time zone", is_nullable: "YES" });
    const id = await newMatch();
    assert.equal((await row(id)).closed_at, null, "partida nova nasce aberta");
});

test("C2.2 com vencedor grava winner_id e closed_at; sem vencedor grava só closed_at", async () => {
    const comVencedor = await newMatch();
    const r1 = await call(ana, "PATCH", `/match/finish/${comVencedor}`, { winnerId: bruno.id, matchTimeInMinutes: 42 });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    const a = await row(comVencedor);
    assert.equal(a.winner_id, bruno.id);
    assert.ok(a.closed_at instanceof Date);
    assert.equal(a.matchTime, 42);

    const semVencedor = await newMatch();
    const r2 = await call(ana, "PATCH", `/match/finish/${semVencedor}`, { winnerId: null, matchTimeInMinutes: 15, table: table(12) });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    const b = await row(semVencedor);
    assert.equal(b.winner_id, null);
    assert.ok(b.closed_at instanceof Date);
    const [{ tableState }] = await api.query(`SELECT "tableState" FROM matches WHERE id = $1`, [semVencedor]);
    assert.equal(tableState.seats[0].life, 12, "a mesa final fica gravada também sem vencedor");

    // winnerId ausente vale como sem vencedor.
    const ausente = await newMatch();
    assert.equal((await call(ana, "PATCH", `/match/finish/${ausente}`, { matchTimeInMinutes: 1 })).status, 200);
    const c = await row(ausente);
    assert.equal(c.winner_id, null);
    assert.ok(c.closed_at instanceof Date);
});

test("C2.2 vencedor que não joga a partida é recusado com 400 e a partida segue aberta", async () => {
    const id = await newMatch([ana, bruno]);
    const res = await call(ana, "PATCH", `/match/finish/${id}`, { winnerId: carla.id, matchTimeInMinutes: 1 });
    assert.equal(res.status, 400);
    assert.equal(res.body.message, "O vencedor deve ser um dos jogadores da partida.");
    assert.equal((await row(id)).closed_at, null);
});

test("C2.3 repetir o mesmo encerramento responde 200 sem alterar o banco", async () => {
    const id = await newMatch();
    assert.equal((await call(ana, "PATCH", `/match/finish/${id}`, { winnerId: carla.id, matchTimeInMinutes: 30 })).status, 200);
    const gravado = await row(id);
    const again = await call(bruno, "PATCH", `/match/finish/${id}`, { winnerId: carla.id, matchTimeInMinutes: 99 });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.deepEqual(await row(id), gravado, "o reenvio não mexe em nada");

    const semVencedor = await newMatch();
    assert.equal((await call(ana, "PATCH", `/match/finish/${semVencedor}`, { winnerId: null, matchTimeInMinutes: 5 })).status, 200);
    const fechada = await row(semVencedor);
    assert.equal((await call(ana, "PATCH", `/match/finish/${semVencedor}`, { winnerId: null, matchTimeInMinutes: 5 })).status, 200);
    assert.deepEqual(await row(semVencedor), fechada);
});

test("C2.3 encerramento diferente do gravado responde 400 com o resultado gravado", async () => {
    const id = await newMatch();
    await call(ana, "PATCH", `/match/finish/${id}`, { winnerId: ana.id, matchTimeInMinutes: 10 });
    const gravado = await row(id);

    const outro = await call(bruno, "PATCH", `/match/finish/${id}`, { winnerId: bruno.id, matchTimeInMinutes: 10 });
    assert.equal(outro.status, 400);
    assert.equal(outro.body.message, "Esta partida já foi encerrada.");
    assert.equal(outro.body.winnerId, ana.id);
    assert.equal(new Date(outro.body.closedAt).getTime(), gravado.closed_at.getTime());

    const semVencedorDepois = await call(bruno, "PATCH", `/match/finish/${id}`, { winnerId: null, matchTimeInMinutes: 10 });
    assert.equal(semVencedorDepois.status, 400);
    assert.equal(semVencedorDepois.body.winnerId, ana.id);
    assert.deepEqual(await row(id), gravado, "conflito não altera o banco");

    // E o inverso: fechada sem vencedor, alguém tenta dar a vitória.
    const sem = await newMatch();
    await call(ana, "PATCH", `/match/finish/${sem}`, { winnerId: null, matchTimeInMinutes: 3 });
    const vitoria = await call(carla, "PATCH", `/match/finish/${sem}`, { winnerId: carla.id, matchTimeInMinutes: 3 });
    assert.equal(vitoria.status, 400);
    assert.equal(vitoria.body.winnerId, null);
    assert.ok(vitoria.body.closedAt);
    assert.equal((await row(sem)).winner_id, null);
});

test("C2.4 fechada sem vencedor é descartada: fora do ranking, das estatísticas e do histórico", async () => {
    // Contas novas para isolar os números dos outros testes.
    const [dani, eva] = await Promise.all(["Dani", "Eva"].map(account));
    const id = await newMatch([dani!, eva!]);
    assert.equal((await call(dani!, "PATCH", `/match/finish/${id}`, { winnerId: null, matchTimeInMinutes: 8 })).status, 200);

    const ranking = (await call(dani!, "GET", "/match/ranking?limit=50")).body;
    const linha = ranking.find((r: any) => r.userId === dani!.id);
    assert.ok(!linha || linha.totalMatches === 0, JSON.stringify(linha));

    assert.deepEqual((await call(dani!, "GET", `/match/user/${dani!.id}/stats`)).body, { wins: 0, losses: 0, total: 0, winRate: 0 });
    assert.deepEqual((await call(dani!, "GET", "/match/total")).body, { wins: 0, total: 0, winRate: 0 });

    // Decisão de Guilherme na inspeção: partida sem vencedor não vira cartão.
    const historico = (await call(dani!, "GET", `/match/user/${dani!.id}`)).body;
    assert.equal(historico.find((m: any) => m.id === id), undefined, "fora do histórico do jogador");
    const todas = (await call(dani!, "GET", "/match")).body;
    assert.equal(todas.find((m: any) => m.id === id), undefined, "fora da lista geral");

    // Com vencedor e aberta seguem na lista.
    const vencida = await newMatch([dani!, eva!]);
    assert.equal((await call(dani!, "PATCH", `/match/finish/${vencida}`, { winnerId: eva!.id, matchTimeInMinutes: 9 })).status, 200);
    const aberta = await newMatch([dani!, eva!]);
    const ids = (await call(dani!, "GET", `/match/user/${dani!.id}`)).body.map((m: any) => m.id);
    assert.ok(ids.includes(vencida) && ids.includes(aberta), JSON.stringify(ids));

    // O detalhe direto ainda responde: a mesa precisa saber que a partida fechou.

    const detalhe = (await call(dani!, "GET", `/match/${id}`)).body;
    assert.equal(detalhe.winner, null);
    assert.ok(detalhe.closedAt);
});

test("C2.5 salvar a mesa de partida já fechada é recusado, com ou sem vencedor", async () => {
    const sem = await newMatch();
    assert.equal((await call(ana, "PUT", `/match/${sem}/table`, table(30))).status, 200, "aberta salva");
    await call(ana, "PATCH", `/match/finish/${sem}`, { winnerId: null, matchTimeInMinutes: 1 });
    const recusa = await call(ana, "PUT", `/match/${sem}/table`, table(20));
    assert.equal(recusa.status, 400);
    assert.equal(recusa.body.message, "Esta partida já foi encerrada.");

    const com = await newMatch();
    await call(ana, "PATCH", `/match/finish/${com}`, { winnerId: ana.id, matchTimeInMinutes: 1 });
    const recusa2 = await call(ana, "PUT", `/match/${com}/table`, table(20));
    assert.equal(recusa2.status, 400);
    assert.equal(recusa2.body.message, "Esta partida já foi encerrada.");
});

test("CR1.7 dois encerramentos diferentes ao mesmo tempo: um grava, o outro recebe o conflito", async () => {
    for (let round = 0; round < 5; round++) {
        const id = await newMatch();
        const [a, b] = await Promise.all([
            call(ana, "PATCH", `/match/finish/${id}`, { winnerId: ana.id, matchTimeInMinutes: 10, table: table(30) }),
            call(bruno, "PATCH", `/match/finish/${id}`, { winnerId: bruno.id, matchTimeInMinutes: 11 }),
        ]);
        const statuses = [a.status, b.status].sort();
        assert.deepEqual(statuses, [200, 400], `rodada ${round}: ${JSON.stringify([a.body, b.body])}`);
        const loser = a.status === 400 ? a : b;
        const winnerRecorded = (await row(id)).winner_id;
        assert.equal(loser.body.winnerId, winnerRecorded, "o conflito devolve o vencedor que ficou gravado");
        assert.equal(winnerRecorded, a.status === 200 ? ana.id : bruno.id);
    }
});

test("CR1.7 o mesmo encerramento ao mesmo tempo responde 200 aos dois", async () => {
    const id = await newMatch();
    const [a, b] = await Promise.all([
        call(ana, "PATCH", `/match/finish/${id}`, { winnerId: carla.id, matchTimeInMinutes: 10 }),
        call(bruno, "PATCH", `/match/finish/${id}`, { winnerId: carla.id, matchTimeInMinutes: 10 }),
    ]);
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.equal((await row(id)).winner_id, carla.id);
});
