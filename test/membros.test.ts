/**
 * Fase 5 — membros e ciclo de vida: matriz de permissões, transferir, sair,
 * apagar, remoções simultâneas e admin rebaixado.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
type Account = { id: number; name: string; token: string };

async function account(name: string): Promise<Account> {
    const user = await api.createUser(name);
    return { id: user.id, name, token: api.tokenFor(user.id) };
}
const req = (who: Account, method: string, path: string, body?: unknown) =>
    api.request(method, path, { token: who.token, body });

let seq = 0;
/** Playgroup novo com dono, dois admins e dois membros comuns. */
async function fixture() {
    seq += 1;
    const [owner, admin, admin2, member, member2] = await Promise.all(
        ["Dono", "Admin", "Admin2", "Membro", "Membro2"].map(n => account(`${n}-${seq}`)),
    );
    const pg = (await req(owner, "POST", "/playgroups", { name: `Grupo ${seq}` })).body;
    for (const who of [admin, admin2, member, member2]) {
        await req(who, "POST", `/invites/${pg.inviteToken}/accept`);
    }
    await req(owner, "PATCH", `/playgroups/${pg.id}/members/${admin.id}`, { role: "admin" });
    await req(owner, "PATCH", `/playgroups/${pg.id}/members/${admin2.id}`, { role: "admin" });
    return { id: pg.id as string, name: pg.name as string, owner, admin, admin2, member, member2 };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
type Role = "owner" | "admin" | "member";

const roleOf = async (pgId: string, userId: number): Promise<string | undefined> =>
    (await api.query(`SELECT role FROM playgroup_members WHERE playgroup_id = $1 AND user_id = $2`, [pgId, userId]))[0]?.role;

before(async () => {
    process.env.PLAYGROUPS_ENFORCED = "true";
    api = await startTestApi();
});
after(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    await api.close();
});

test("C5.4 a tabela de permissões vale papel por papel", async () => {
    // [ação, executar(fixture, quem), papéis que podem]
    const actions: [string, (f: Fixture, who: Account) => Promise<{ status: number; body: any }>, Role[]][] = [
        ["listar membros", (f, who) => req(who, "GET", `/playgroups/${f.id}`), ["owner", "admin", "member"]],
        ["promover membro", (f, who) => req(who, "PATCH", `/playgroups/${f.id}/members/${f.member2.id}`, { role: "admin" }), ["owner"]],
        ["rebaixar admin", (f, who) => req(who, "PATCH", `/playgroups/${f.id}/members/${f.admin2.id}`, { role: "member" }), ["owner"]],
        ["remover membro", (f, who) => req(who, "DELETE", `/playgroups/${f.id}/members/${f.member2.id}`), ["owner", "admin"]],
        ["remover admin", (f, who) => req(who, "DELETE", `/playgroups/${f.id}/members/${f.admin2.id}`), ["owner"]],
        ["remover dono", (f, who) => req(who, "DELETE", `/playgroups/${f.id}/members/${f.owner.id}`), []],
        ["renomear", (f, who) => req(who, "PATCH", `/playgroups/${f.id}`, { name: "Renomeado" }), ["owner", "admin"]],
        ["renovar link", (f, who) => req(who, "POST", `/playgroups/${f.id}/invite/renew`), ["owner", "admin"]],
        ["transferir posse", (f, who) => req(who, "POST", `/playgroups/${f.id}/transfer`, { userId: f.member2.id }), ["owner"]],
        ["apagar", (f, who) => req(who, "DELETE", `/playgroups/${f.id}`, { confirmName: f.name }), ["owner"]],
    ];
    const table: string[] = [];
    for (const [label, run, allowed] of actions) {
        const cells: string[] = [];
        for (const role of ["owner", "admin", "member"] as Role[]) {
            const f = await fixture();
            const who = role === "owner" ? f.owner : role === "admin" ? f.admin : f.member;
            const res = await run(f, who);
            const ok = res.status >= 200 && res.status < 300;
            assert.equal(ok, allowed.includes(role), `${label} por ${role}: ${res.status} ${JSON.stringify(res.body)}`);
            if (!ok) {
                assert.equal(res.status, 403, `${label} por ${role}`);
                assert.ok(["forbidden-role", "owner-protected"].includes(res.body.code), `${label} por ${role}: ${res.body.code}`);
                assert.ok(res.body.message.length > 0);
            }
            cells.push(`${role}=${res.status}${ok ? "" : ` ${res.body.code}`}`);
        }
        table.push(`${label}: ${cells.join(", ")}`);
    }
    console.log("C5.4 matriz:\n  " + table.join("\n  "));
});

test("C5.6 transferir a posse mantém exatamente um dono", async () => {
    const f = await fixture();
    const res = await req(f.owner, "POST", `/playgroups/${f.id}/transfer`, { userId: f.member.id });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(await roleOf(f.id, f.owner.id), "admin");
    assert.equal(await roleOf(f.id, f.member.id), "owner");
    assert.equal(res.body.role, "admin");

    // EC-013: remover o novo dono é recusado — inclusive pelo antigo.
    const removeNew = await req(f.owner, "DELETE", `/playgroups/${f.id}/members/${f.member.id}`);
    assert.equal(removeNew.status, 403);
    assert.equal(removeNew.body.code, "owner-protected");

    const owners = await api.query(`SELECT user_id FROM playgroup_members WHERE playgroup_id = $1 AND role = 'owner'`, [f.id]);
    assert.deepEqual(owners.map((o: any) => o.user_id), [f.member.id]);

    // O índice único parcial recusa um segundo dono inserido direto no banco.
    await assert.rejects(
        api.query(`UPDATE playgroup_members SET role = 'owner' WHERE playgroup_id = $1 AND user_id = $2`, [f.id, f.admin.id]),
        /uq_playgroup_members_owner|duplicate key/,
    );
    // Transferir para quem não é membro é recusado.
    const outsider = await account("Fora6");
    const bad = await req(f.member, "POST", `/playgroups/${f.id}/transfer`, { userId: outsider.id });
    assert.equal(bad.status, 404);
    console.log("C5.6 transferir →", res.status, "| antigo dono:", await roleOf(f.id, f.owner.id), "| alvo:", await roleOf(f.id, f.member.id),
        "| remover o novo dono →", removeNew.status, removeNew.body.code, "| donos no banco:", owners.length,
        "| 2º dono direto no banco → recusado pelo índice uq_playgroup_members_owner");
});

test("C5.7 membro e administrador saem; o dono não", async () => {
    const f = await fixture();
    const byMember = await req(f.member, "POST", `/playgroups/${f.id}/leave`);
    const byAdmin = await req(f.admin, "POST", `/playgroups/${f.id}/leave`);
    assert.equal(byMember.status, 204);
    assert.equal(byAdmin.status, 204);
    assert.equal(await roleOf(f.id, f.member.id), undefined);
    assert.equal(await roleOf(f.id, f.admin.id), undefined);

    const byOwner = await req(f.owner, "POST", `/playgroups/${f.id}/leave`);
    assert.equal(byOwner.status, 409);
    assert.equal(byOwner.body.code, "owner-must-transfer");
    assert.match(byOwner.body.message, /Transfira a posse antes de sair/);

    // Único membro: continua recusado (a saída é apagar).
    const solo = await account("Sozinho");
    const mine = (await req(solo, "POST", "/playgroups", { name: "Só eu" })).body;
    const alone = await req(solo, "POST", `/playgroups/${mine.id}/leave`);
    assert.deepEqual({ s: alone.status, b: alone.body }, { s: byOwner.status, b: byOwner.body });
    assert.equal(await roleOf(mine.id, solo.id), "owner");
    console.log("C5.7 sair membro/admin →", byMember.status, byAdmin.status, "| dono →", byOwner.status, JSON.stringify(byOwner.body),
        "| dono único membro →", alone.status);
});

test("C5.8 só o dono apaga, digitando o nome; some o dado de jogo, ficam decks e coleção", async () => {
    const f = await fixture();
    // Dado de jogo: partida encerrada + regras; dado de cartas: deck e coleção.
    const start = await api.request("POST", "/match/start", {
        token: f.member.token, headers: { "X-Playgroup-Id": f.id },
        body: { players: [{ userId: f.member.id, commander: "M" }, { userId: f.admin.id, commander: "A" }] },
    });
    assert.equal(start.status, 201);
    await api.request("PATCH", `/match/finish/${start.body.matchId}`, {
        token: f.member.token, body: { winnerId: f.member.id, matchTimeInMinutes: 10 },
    });
    await api.request("GET", "/house-rules", { token: f.member.token, headers: { "X-Playgroup-Id": f.id } });
    await req(f.member, "POST", "/decks", { name: "Deck que fica" });
    await api.query(
        `INSERT INTO collection_entries (user_id, "scryfallId", "oracleId", name, "nameEn") VALUES ($1, 'sid-1', 'oid-1', 'Sol Ring', 'Sol Ring')`,
        [f.member.id],
    );

    const users = [f.owner.id, f.admin.id, f.admin2.id, f.member.id, f.member2.id];
    const count = async () => ({
        matches: (await api.query(`SELECT count(*)::int AS n FROM matches WHERE playgroup_id = $1`, [f.id]))[0].n,
        matchPlayers: (await api.query(`SELECT count(*)::int AS n FROM match_players WHERE match_id = $1`, [start.body.matchId]))[0].n,
        houseRules: (await api.query(`SELECT count(*)::int AS n FROM house_rules WHERE playgroup_id = $1`, [f.id]))[0].n,
        members: (await api.query(`SELECT count(*)::int AS n FROM playgroup_members WHERE playgroup_id = $1`, [f.id]))[0].n,
        decks: (await api.query(`SELECT count(*)::int AS n FROM decks WHERE user_id = ANY($1)`, [users]))[0].n,
        collection: (await api.query(`SELECT count(*)::int AS n FROM collection_entries WHERE user_id = ANY($1)`, [users]))[0].n,
    });
    const before = await count();
    assert.ok(before.matches === 1 && before.matchPlayers === 2 && before.houseRules === 1 && before.decks >= 1 && before.collection === 1, JSON.stringify(before));

    const wrong = await req(f.owner, "DELETE", `/playgroups/${f.id}`, { confirmName: "grupo errado" });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, "name-mismatch");
    const byAdmin = await req(f.admin, "DELETE", `/playgroups/${f.id}`, { confirmName: f.name });
    assert.equal(byAdmin.status, 403);
    assert.deepEqual(await count(), before);

    const ok = await req(f.owner, "DELETE", `/playgroups/${f.id}`, { confirmName: f.name });
    assert.equal(ok.status, 204);
    const after = await count();
    assert.deepEqual(
        { matches: after.matches, matchPlayers: after.matchPlayers, houseRules: after.houseRules, members: after.members },
        { matches: 0, matchPlayers: 0, houseRules: 0, members: 0 },
    );
    assert.equal(after.decks, before.decks);
    assert.equal(after.collection, before.collection);
    console.log("C5.8 nome errado →", wrong.status, wrong.body.code, "| admin →", byAdmin.status,
        "| antes:", JSON.stringify(before), "| depois:", JSON.stringify(after));
});

test("C5.9 duas remoções simultâneas do mesmo membro terminam sem erro confuso", async () => {
    const f = await fixture();
    const [first, second] = await Promise.all([
        req(f.admin, "DELETE", `/playgroups/${f.id}/members/${f.member.id}`),
        req(f.admin2, "DELETE", `/playgroups/${f.id}/members/${f.member.id}`),
    ]);
    for (const res of [first, second]) {
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(!res.body.members.some((m: any) => m.id === f.member.id));
    }
    assert.equal(await roleOf(f.id, f.member.id), undefined);
    console.log("C5.9 DELETE paralelos →", first.status, second.status, "| membros na resposta:", first.body.members.length, second.body.members.length);
});

test("C5.10 admin rebaixado ou removido tem a próxima ação administrativa recusada", async () => {
    const f = await fixture();
    await req(f.owner, "PATCH", `/playgroups/${f.id}/members/${f.admin.id}`, { role: "member" });

    const rename = await req(f.admin, "PATCH", `/playgroups/${f.id}`, { name: "Golpe" });
    const remove = await req(f.admin, "DELETE", `/playgroups/${f.id}/members/${f.member.id}`);
    const renew = await req(f.admin, "POST", `/playgroups/${f.id}/invite/renew`);
    for (const res of [rename, remove, renew]) {
        assert.equal(res.status, 403);
        assert.equal(res.body.code, "forbidden-role");
        assert.ok(res.body.message);
    }
    const detail = await req(f.admin, "GET", `/playgroups/${f.id}`);
    assert.equal(detail.body.role, "member");

    // Removido: a próxima ação vira not-a-member.
    await req(f.owner, "DELETE", `/playgroups/${f.id}/members/${f.admin2.id}`);
    const removed = await req(f.admin2, "POST", `/playgroups/${f.id}/invite/renew`);
    assert.equal(removed.status, 403);
    assert.equal(removed.body.code, "not-a-member");
    console.log("C5.10 ex-admin renomear/remover/renovar →", rename.status, remove.status, renew.status, rename.body.code,
        "| detalhe devolve papel:", detail.body.role, "| admin removido →", removed.status, removed.body.code);
});
