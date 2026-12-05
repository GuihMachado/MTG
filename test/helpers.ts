/**
 * Arranjo dos testes da API: banco de teste próprio, a `app` de verdade numa
 * porta livre e atalhos para criar conta e obter token.
 *
 * O banco é `mtg_test` (ou TEST_DB_NAME), NUNCA o de desenvolvimento: cada
 * arquivo de teste zera o schema, e o `synchronize` o monta a partir
 * das entidades. Os arquivos rodam um de cada vez (`--test-concurrency=1` no
 * `npm test`) justamente porque dividem esse banco.
 *
 * As variáveis são fixadas ANTES de importar o data-source: ele lê o ambiente
 * no carregamento do módulo, e o dotenv não sobrescreve o que já existe.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import pg from "pg";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";

dotenv.config({ quiet: true });

export const TEST_DB_NAME = process.env.TEST_DB_NAME || "mtg_test";

export const DEV_DB_NAME = process.env.DB_NAME || "mtg_db";
if (TEST_DB_NAME === DEV_DB_NAME) {
    throw new Error(`O banco de teste (${TEST_DB_NAME}) não pode ser o de desenvolvimento.`);
}

// Nada de produção nem de URL remota nos testes: só o Postgres local.
delete process.env.DATABASE_URL;
process.env.NODE_ENV = "test";
process.env.DB_NAME = TEST_DB_NAME;
process.env.DB_SYNCHRONIZE = "true";
process.env.DB_SSL = "false";
// Sem chave, o PIN do email sai no console: nenhum email de verdade sai daqui.
process.env.BREVO_API_KEY = "";
process.env.JWT_SECRET = process.env.JWT_SECRET || "segredo-dos-testes";

function adminConfig(database: string): pg.ClientConfig {
    return {
        host: process.env.DB_HOST || "localhost",
        port: Number(process.env.DB_PORT || 5432),
        user: process.env.DB_USER || "postgres",
        password: process.env.DB_PASSWORD || "postgres",
        database,
    };
}

/**
 * Deixa o banco de teste vazio: cria o banco se faltar e zera o schema public
 * (bem mais rápido que DROP/CREATE DATABASE), com a extensão de uuid.
 */
async function resetTestDatabase() {
    const admin = new pg.Client(adminConfig("postgres"));
    await admin.connect();
    try {
        const { rowCount } = await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [TEST_DB_NAME]);
        if (!rowCount) await admin.query(`CREATE DATABASE "${TEST_DB_NAME}"`);
    } finally {
        await admin.end();
    }
    const db = new pg.Client(adminConfig(TEST_DB_NAME));
    await db.connect();
    try {
        await db.query(`DROP SCHEMA IF EXISTS public CASCADE`);
        await db.query(`CREATE SCHEMA public`);
        await db.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    } finally {
        await db.end();
    }
}

export interface TestApi {
    baseUrl: string;
    database: string;
    /** Chamada HTTP já com JSON; `token` vira o Bearer. */
    request(method: string, path: string, options?: { token?: string; body?: unknown; headers?: Record<string, string> }): Promise<{ status: number; body: any }>;
    /** Conta com PIN já definido (gravado direto no banco), pronta para logar. */
    createUser(name?: string, pin?: string): Promise<{ id: number; name: string; email: string; pin: string }>;
    /** Token de sessão assinado como o auth-service assina — não gasta o limite do /auth. */
    tokenFor(userId: number): string;
    /** Consulta direta ao banco de teste. */
    query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
    close(): Promise<void>;
}

let counter = 0;

export async function startTestApi(): Promise<TestApi> {
    await resetTestDatabase();

    const { AppDataSource } = await import("../src/data-source.js");
    const { default: app } = await import("../src/app.js");
    const { hashPin } = await import("../src/services/pin.js");
    const { getJwtSecret } = await import("../src/config/jwt.js");

    await AppDataSource.initialize();

    const server: Server = await new Promise(resolve => {
        const listening = app.listen(0, () => resolve(listening));
    });
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    const api: TestApi = {
        baseUrl,
        database: String(AppDataSource.options.database),

        async request(method, path, options = {}) {
            const headers: Record<string, string> = { ...(options.headers ?? {}) };
            if (options.body !== undefined) headers["Content-Type"] = "application/json";
            if (options.token) headers["Authorization"] = `Bearer ${options.token}`;
            const response = await fetch(`${baseUrl}${path}`, {
                method,
                headers,
                ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
            });
            const text = await response.text();
            let body: any = text;
            try { body = text ? JSON.parse(text) : null; } catch { /* corpo não-JSON fica como texto */ }
            return { status: response.status, body };
        },

        async createUser(name, pin = "482915") {
            counter += 1;
            const finalName = name ?? `Jogador ${counter}`;
            const email = `jogador${counter}-${Date.now()}@exemplo.dev`;
            const [row] = await AppDataSource.query(
                `INSERT INTO users (name, email, "pinHash", "isActive") VALUES ($1, $2, $3, true) RETURNING id`,
                [finalName, email, await hashPin(pin)],
            );
            return { id: Number(row.id), name: finalName, email, pin };
        },

        tokenFor(userId) {
            return jwt.sign({ id: userId }, getJwtSecret(), { expiresIn: "1h" });
        },

        async query(sql, params = []) {
            return AppDataSource.query(sql, params);
        },

        async close() {
            await new Promise<void>(resolve => server.close(() => resolve()));
            await AppDataSource.destroy();
        },
    };

    return api;
}
