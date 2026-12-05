/**
 * Fase 3 — rotas básicas de playgroup (criar, listar, detalhe, renomear) e o
 * comportamento com a chave PLAYGROUPS_ENFORCED ligada e desligada.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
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

async function addMember(playgroupId: string, userId: number, role: "admin" | "member") {
    await api.query(
        `INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, $3)`,
        [playgroupId, userId, role],
    );
}

test("C3.1 criar devolve o playgroup com quem criou como dono e o link de convite", async () => {
    const ana = await newAccount("Ana");
    const created = await api.request("POST", "/playgroups", { token: ana.token, body: { name: "  Quinta do Commander  " } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.match(created.body.id, /^[0-9a-f-]{36}$/);
    assert.equal(created.body.name, "Quinta do Commander");
    assert.equal(created.body.role, "owner");
    assert.match(created.body.inviteToken, /^[A-Za-z0-9_-]{32}$/);

    const detail = await api.request("GET", `/playgroups/${created.body.id}`, { token: ana.token });
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    assert.equal(detail.body.inviteToken, created.body.inviteToken);
    assert.equal(typeof detail.body.members[0].joinedAt, "string");
    assert.deepEqual(detail.body.members.map(({ joinedAt, ...rest }: { joinedAt: string }) => rest), [{ id: ana.id, name: "Ana", avatar: null, role: "owner" }]);
    console.log("C3.1 POST /playgroups →", created.status, JSON.stringify({ ...created.body, inviteToken: "<32 chars>" }));
    console.log("C3.1 GET /playgroups/:id membros →", JSON.stringify(detail.body.members));
});

test("C3.2 nome fora de 3 a 40 é recusado com mensagem e nada é criado; nome repetido é aceito", async () => {
    const bia = await newAccount("Bia");
    const [{ count: before }] = await api.query(`SELECT count(*)::int AS count FROM playgroups`);

    for (const name of ["ab", "x".repeat(41), "   ", undefined]) {
        const res = await api.request("POST", "/playgroups", { token: bia.token, body: { name } });
        assert.equal(res.status, 400, JSON.stringify(res.body));
        assert.equal(res.body.message, "O nome precisa ter de 3 a 40 caracteres.");
        assert.equal(res.body.code, "invalid-name");
    }
    const [{ count: after }] = await api.query(`SELECT count(*)::int AS count FROM playgroups`);
    assert.equal(after, before, "nada pode ter sido criado");

    const first = await api.request("POST", "/playgroups", { token: bia.token, body: { name: "Mesa" } });
    const second = await api.request("POST", "/playgroups", { token: bia.token, body: { name: "Mesa" } });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.notEqual(first.body.id, second.body.id);
    console.log("C3.2 nomes de 2 e 41 caracteres → 400, playgroups antes/depois:", before, after,
        "| repetido → dois ids:", first.body.id !== second.body.id);
});

test("C3.3 a lista traz os playgroups da conta com o papel de cada um, e nada dos outros", async () => {
    const dono = await newAccount("Dono");
    const caio = await newAccount("Caio");
    const fora = await newAccount("Fora");

    const a = await api.request("POST", "/playgroups", { token: dono.token, body: { name: "Grupo A" } });
    const b = await api.request("POST", "/playgroups", { token: dono.token, body: { name: "Grupo B" } });
    await addMember(a.body.id, caio.id, "admin");
    await addMember(b.body.id, caio.id, "member");

    const list = await api.request("GET", "/playgroups", { token: caio.token });
    assert.equal(list.status, 200);
    assert.equal(list.body.enforced, true);
    const roles = Object.fromEntries(list.body.playgroups.map((p: any) => [p.name, p.role]));
    assert.deepEqual(roles, { "Grupo A": "admin", "Grupo B": "member" });
    assert.ok(list.body.playgroups.every((p: any) => p.memberCount === 2));

    const outsider = await api.request("GET", "/playgroups", { token: fora.token });
    assert.deepEqual(outsider.body, { enforced: true, playgroups: [] });

    // Playgroup alheio e inexistente respondem igual: 403 not-a-member.
    const alien = await api.request("GET", `/playgroups/${a.body.id}`, { token: fora.token });
    const missing = await api.request("GET", `/playgroups/00000000-0000-4000-8000-000000000000`, { token: fora.token });
    const garbage = await api.request("GET", `/playgroups/nao-e-uuid`, { token: fora.token });
    for (const res of [alien, missing, garbage]) {
        assert.equal(res.status, 403);
        assert.equal(res.body.code, "not-a-member");
    }
    console.log("C3.3 lista do Caio →", JSON.stringify(list.body.playgroups.map((p: any) => [p.name, p.role])),
        "| conta de fora →", JSON.stringify(outsider.body), "| alheio/inexistente →", alien.status, missing.status);
});

test("C3.4 dono e administrador renomeiam; membro comum é recusado; o nome novo aparece para os outros", async () => {
    const dono = await newAccount("Dona");
    const adm = await newAccount("Adm");
    const comum = await newAccount("Comum");
    const pg = await api.request("POST", "/playgroups", { token: dono.token, body: { name: "Original" } });
    await addMember(pg.body.id, adm.id, "admin");
    await addMember(pg.body.id, comum.id, "member");

    const byOwner = await api.request("PATCH", `/playgroups/${pg.body.id}`, { token: dono.token, body: { name: "Pelo dono" } });
    assert.equal(byOwner.status, 200, JSON.stringify(byOwner.body));
    const byAdmin = await api.request("PATCH", `/playgroups/${pg.body.id}`, { token: adm.token, body: { name: "Pelo admin" } });
    assert.equal(byAdmin.status, 200, JSON.stringify(byAdmin.body));
    const byMember = await api.request("PATCH", `/playgroups/${pg.body.id}`, { token: comum.token, body: { name: "Pelo membro" } });
    assert.equal(byMember.status, 403);
    assert.equal(byMember.body.code, "forbidden-role");
    const invalid = await api.request("PATCH", `/playgroups/${pg.body.id}`, { token: dono.token, body: { name: "x" } });
    assert.equal(invalid.status, 400);

    const seenByMember = await api.request("GET", "/playgroups", { token: comum.token });
    assert.equal(seenByMember.body.playgroups[0].name, "Pelo admin");
    console.log("C3.4 PATCH dono/admin/membro →", byOwner.status, byAdmin.status, byMember.status,
        "| lista do membro →", seenByMember.body.playgroups[0].name);
});

test("C3.5 com a chave desligada: GET responde enforced:false e o resto é recusado", async () => {
    const eva = await newAccount("Eva");
    const existing = await api.request("POST", "/playgroups", { token: eva.token, body: { name: "Antes" } });
    assert.equal(existing.status, 201);

    process.env.PLAYGROUPS_ENFORCED = "false";
    const list = await api.request("GET", "/playgroups", { token: eva.token });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body, { enforced: false, playgroups: [] });

    const create = await api.request("POST", "/playgroups", { token: eva.token, body: { name: "Depois" } });
    const detail = await api.request("GET", `/playgroups/${existing.body.id}`, { token: eva.token });
    const rename = await api.request("PATCH", `/playgroups/${existing.body.id}`, { token: eva.token, body: { name: "Outro" } });
    for (const res of [create, detail, rename]) {
        assert.equal(res.status, 404);
        assert.equal(res.body.code, "disabled");
    }
    const [{ count }] = await api.query(`SELECT count(*)::int AS count FROM playgroups WHERE name = 'Depois'`);
    assert.equal(count, 0);

    // Sem a variável, vale desligada.
    delete process.env.PLAYGROUPS_ENFORCED;
    const unset = await api.request("GET", "/playgroups", { token: eva.token });
    assert.deepEqual(unset.body, { enforced: false, playgroups: [] });

    // E as rotas de sempre seguem iguais.
    const matches = await api.request("GET", "/match", { token: eva.token });
    assert.equal(matches.status, 200);
    console.log("C3.5 chave desligada: GET →", JSON.stringify(list.body), "| POST/GET:id/PATCH →",
        create.status, detail.status, rename.status, "| sem variável →", JSON.stringify(unset.body));
});

test("anônimo continua recebendo 401 nas rotas de playgroup", async () => {
    const res = await api.request("GET", "/playgroups");
    assert.equal(res.status, 401);
});
