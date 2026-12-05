/**
 * Fase 5 — convite: prévia aberta, aceitar, renovar, remover com renovar.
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
const req = (who: Account | null, method: string, path: string, body?: unknown) =>
    api.request(method, path, { token: who?.token, body });

async function newPlaygroup(owner: Account, name: string) {
    const res = await req(owner, "POST", "/playgroups", { name });
    assert.equal(res.status, 201);
    return res.body as { id: string; inviteToken: string };
}

before(async () => {
    process.env.PLAYGROUPS_ENFORCED = "true";
    api = await startTestApi();
});
after(async () => {
    delete process.env.PLAYGROUPS_ENFORCED;
    await api.close();
});

test("C5.1 a prévia do convite devolve só o nome; link inválido não revela nada", async () => {
    const dono = await account("Dono");
    const pg = await newPlaygroup(dono, "Quinta do Commander");

    const preview = await req(null, "GET", `/invites/${pg.inviteToken}`);
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.body, { name: "Quinta do Commander" });

    // Inexistente, renovado e de playgroup apagado: mesma resposta.
    const missing = await req(null, "GET", `/invites/naoexisteessetokenaqui1234`);
    const renewed = await newPlaygroup(dono, "Renovado");
    await req(dono, "POST", `/playgroups/${renewed.id}/invite/renew`);
    const afterRenew = await req(null, "GET", `/invites/${renewed.inviteToken}`);
    const gone = await newPlaygroup(dono, "Apagado");
    await req(dono, "DELETE", `/playgroups/${gone.id}`, { confirmName: "Apagado" });
    const afterDelete = await req(null, "GET", `/invites/${gone.inviteToken}`);
    const garbage = await req(null, "GET", `/invites/%3Cscript%3E`);

    for (const res of [afterRenew, afterDelete, garbage]) {
        assert.deepEqual({ status: res.status, body: res.body }, { status: missing.status, body: missing.body });
    }
    assert.equal(missing.status, 404);
    assert.deepEqual(Object.keys(missing.body).sort(), ["code", "message"]);
    console.log("C5.1 prévia →", preview.status, JSON.stringify(preview.body),
        "| inexistente/renovado/apagado/lixo →", [missing, afterRenew, afterDelete, garbage].map(r => r.status).join(" "),
        JSON.stringify(missing.body));
});

test("C5.2 aceitar cria o vínculo na hora, sem duplicar", async () => {
    const dono = await account("Dona");
    const novo = await account("Novato");
    const pg = await newPlaygroup(dono, "Mesa do Bairro");

    const first = await req(novo, "POST", `/invites/${pg.inviteToken}/accept`);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body, { playgroup: { id: pg.id, name: "Mesa do Bairro", role: "member" }, alreadyMember: false });
    const second = await req(novo, "POST", `/invites/${pg.inviteToken}/accept`);
    assert.equal(second.status, 200);
    assert.equal(second.body.alreadyMember, true);
    const rows = await api.query(`SELECT role FROM playgroup_members WHERE playgroup_id = $1 AND user_id = $2`, [pg.id, novo.id]);
    assert.deepEqual(rows, [{ role: "member" }]);

    // O dono que abre o próprio link continua dono.
    const own = await req(dono, "POST", `/invites/${pg.inviteToken}/accept`);
    assert.deepEqual([own.body.alreadyMember, own.body.playgroup.role], [true, "owner"]);

    // Aceitar exige sessão.
    assert.equal((await req(null, "POST", `/invites/${pg.inviteToken}/accept`)).status, 401);
    console.log("C5.2 1ª →", JSON.stringify(first.body), "| 2ª → alreadyMember:", second.body.alreadyMember, "| linhas no banco:", rows.length);
});

test("C5.3 um link vigente por playgroup; dono e admin renovam, membro não; o antigo morre na hora", async () => {
    const dono = await account("Dono3");
    const adm = await account("Adm3");
    const membro = await account("Membro3");
    const pg = await newPlaygroup(dono, "Link Único");
    await req(adm, "POST", `/invites/${pg.inviteToken}/accept`);
    await req(membro, "POST", `/invites/${pg.inviteToken}/accept`);
    await req(dono, "PATCH", `/playgroups/${pg.id}/members/${adm.id}`, { role: "admin" });

    // Qualquer membro lê o token no detalhe.
    for (const who of [dono, adm, membro]) {
        assert.equal((await req(who, "GET", `/playgroups/${pg.id}`)).body.inviteToken, pg.inviteToken);
    }

    const byMember = await req(membro, "POST", `/playgroups/${pg.id}/invite/renew`);
    assert.equal(byMember.status, 403);
    assert.equal(byMember.body.code, "forbidden-role");

    const byAdmin = await req(adm, "POST", `/playgroups/${pg.id}/invite/renew`);
    assert.equal(byAdmin.status, 200);
    assert.notEqual(byAdmin.body.inviteToken, pg.inviteToken);
    const byOwner = await req(dono, "POST", `/playgroups/${pg.id}/invite/renew`);
    assert.equal(byOwner.status, 200);
    const current = byOwner.body.inviteToken;

    assert.equal((await req(null, "GET", `/invites/${pg.inviteToken}`)).status, 404);
    assert.equal((await req(null, "GET", `/invites/${byAdmin.body.inviteToken}`)).status, 404);
    const late = await account("Atrasado");
    assert.equal((await req(late, "POST", `/invites/${pg.inviteToken}/accept`)).status, 404);

    // O novo serve para várias contas, sem validade.
    const joined = [];
    for (const name of ["Um", "Dois", "Três"]) {
        const who = await account(name);
        const res = await req(who, "POST", `/invites/${current}/accept`);
        assert.equal(res.status, 200);
        joined.push(res.body.playgroup.role);
    }
    const [{ n }] = await api.query(`SELECT count(*)::int AS n FROM playgroup_members WHERE playgroup_id = $1`, [pg.id]);
    assert.equal(n, 6);
    console.log("C5.3 detalhe mostra o token aos 3 papéis | renovar membro/admin/dono →", byMember.status, byAdmin.status, byOwner.status,
        "| token antigo →", 404, "| novo aceitou 3 contas →", JSON.stringify(joined), "| membros:", n);
});

test("C5.5 remover pode renovar o link na mesma ação, e remover não bloqueia", async () => {
    const dono = await account("Dono5");
    const alvo = await account("Alvo5");
    const pg = await newPlaygroup(dono, "Remover e Renovar");
    await req(alvo, "POST", `/invites/${pg.inviteToken}/accept`);

    const removed = await req(dono, "DELETE", `/playgroups/${pg.id}/members/${alvo.id}`, { renewInvite: true });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.ok(!removed.body.members.some((m: any) => m.id === alvo.id));
    assert.notEqual(removed.body.inviteToken, pg.inviteToken);

    assert.equal((await req(alvo, "POST", `/invites/${pg.inviteToken}/accept`)).status, 404);
    const back = await req(alvo, "POST", `/invites/${removed.body.inviteToken}/accept`);
    assert.equal(back.status, 200);
    assert.equal(back.body.alreadyMember, false);

    // Sem renovar, o link segue o mesmo e o removido entra de novo por ele.
    const plain = await req(dono, "DELETE", `/playgroups/${pg.id}/members/${alvo.id}`);
    assert.equal(plain.body.inviteToken, removed.body.inviteToken);
    assert.equal((await req(alvo, "POST", `/invites/${plain.body.inviteToken}/accept`)).status, 200);
    console.log("C5.5 DELETE com renewInvite → 200, token trocado:", removed.body.inviteToken !== pg.inviteToken,
        "| token antigo → 404 | removido volta com o novo →", back.status, "| sem renovar o token fica e ele volta → 200");
});

test("com a chave desligada o convite é recusado", async () => {
    const dono = await account("Dono Off");
    const pg = await newPlaygroup(dono, "Desligado");
    process.env.PLAYGROUPS_ENFORCED = "false";
    try {
        const preview = await req(null, "GET", `/invites/${pg.inviteToken}`);
        const accept = await req(dono, "POST", `/invites/${pg.inviteToken}/accept`);
        const renew = await req(dono, "POST", `/playgroups/${pg.id}/invite/renew`);
        for (const res of [preview, accept, renew]) {
            assert.equal(res.status, 404);
            assert.equal(res.body.code, "disabled");
        }
    } finally {
        process.env.PLAYGROUPS_ENFORCED = "true";
    }
});
