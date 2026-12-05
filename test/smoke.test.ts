import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { DEV_DB_NAME, startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;

before(async () => {
    api = await startTestApi();
    console.log(`banco de teste: ${api.database} (desenvolvimento: ${DEV_DB_NAME})`);
});

after(async () => {
    await api?.close();
});

test("fumaça: a API sobe no banco de teste, cria conta, loga e lê /match", async () => {
    assert.notEqual(api.database, DEV_DB_NAME, "o teste não pode rodar no banco de desenvolvimento");

    const email = `fumaca-${Date.now()}@exemplo.dev`;
    const register = await api.request("POST", "/auth/register", { body: { name: "Fumaça", email } });
    assert.equal(register.status, 201, JSON.stringify(register.body));

    // O PIN temporário sai só no console fora de produção: o arranjo grava o
    // PIN próprio direto no banco para poder logar.
    const { hashPin } = await import("../src/services/pin.js");
    await api.query(`UPDATE users SET "pinHash" = $1 WHERE email = $2`, [await hashPin("482915"), email]);

    const login = await api.request("POST", "/auth/login", { body: { email, pin: "482915" } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    assert.equal(typeof login.body.token, "string");

    const matches = await api.request("GET", "/match", { token: login.body.token });
    assert.equal(matches.status, 200);
    assert.deepEqual(matches.body, []);

    const anonymous = await api.request("GET", "/match");
    assert.equal(anonymous.status, 401);
});
