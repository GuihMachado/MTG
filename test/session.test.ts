/**
 * Sessão deslizante: o token de sessão dura 30 dias e é renovado no cabeçalho
 * X-Session-Token quando tem mais de um dia. O token curto de criar PIN nunca.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { startTestApi, type TestApi } from "./helpers.js";

let api: TestApi;
let secret: string;
before(async () => {
    api = await startTestApi();
    secret = process.env.JWT_SECRET!;
});
after(async () => { await api.close(); });

const DAY = 24 * 60 * 60;

test("login entrega token de sessão de 30 dias", async () => {
    const user = await api.createUser();
    const login = await api.request("POST", "/auth/login", { body: { email: user.email, pin: user.pin } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const payload = jwt.decode(login.body.token) as jwt.JwtPayload;
    assert.equal(payload.exp! - payload.iat!, 30 * DAY);
});

test("token de sessão com menos de um dia não é renovado", async () => {
    const user = await api.createUser();
    const res = await fetch(`${api.baseUrl}/match`, { headers: { Authorization: `Bearer ${api.tokenFor(user.id)}` } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-session-token"), null);
});

test("token de sessão com mais de um dia volta renovado e o novo vale", async () => {
    const user = await api.createUser();
    const now = Math.floor(Date.now() / 1000);
    const old = jwt.sign({ id: user.id, iat: now - 2 * DAY }, secret, { expiresIn: "30d" });
    const res = await fetch(`${api.baseUrl}/match`, { headers: { Authorization: `Bearer ${old}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("access-control-expose-headers") ?? "", /X-Session-Token/i);
    const renewed = res.headers.get("x-session-token");
    assert.ok(renewed, "esperava o cabeçalho X-Session-Token");
    const payload = jwt.verify(renewed!, secret) as jwt.JwtPayload;
    assert.equal(payload.id, user.id);
    assert.equal(payload.purpose, undefined);
    assert.ok(payload.iat! >= now);
    assert.equal(payload.exp! - payload.iat!, 30 * DAY);
    const again = await api.request("GET", "/match", { token: renewed! });
    assert.equal(again.status, 200);
});

test("token vencido continua recusado com 401, sem renovação", async () => {
    const user = await api.createUser();
    const now = Math.floor(Date.now() / 1000);
    const expired = jwt.sign({ id: user.id, iat: now - 31 * DAY, exp: now - DAY }, secret);
    const res = await fetch(`${api.baseUrl}/match`, { headers: { Authorization: `Bearer ${expired}` } });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("x-session-token"), null);
});

test("token de criar PIN nunca é renovado", async () => {
    const user = await api.createUser();
    const now = Math.floor(Date.now() / 1000);
    const setup = jwt.sign({ id: user.id, purpose: "set-pin", iat: now - 2 * DAY }, secret, { expiresIn: "30d" });
    const res = await fetch(`${api.baseUrl}/auth/set-pin`, {
        method: "POST",
        headers: { Authorization: `Bearer ${setup}`, "Content-Type": "application/json" },
        body: JSON.stringify({ pin: "abc" }),
    });
    assert.equal(res.headers.get("x-session-token"), null);
});
