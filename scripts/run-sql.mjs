/**
 * Roda um arquivo .sql no banco — o jeito de aplicar `db/*.sql` sem ter o
 * cliente `psql` instalado (o Windows não traz).
 *
 *   npm run db:sql -- db/2026-08-24-colecao.sql            (produção)
 *   npm run db:sql -- db/2026-08-24-colecao.sql --local    (banco local)
 *
 * O alvo é sempre explícito. Sem `--local`, o script EXIGE `DATABASE_URL` e se
 * recusa a cair no banco local por omissão: um arquivo de migração rodado no
 * banco errado é o tipo de engano que só se descobre depois.
 *
 * O arquivo inteiro vai numa transação. No Postgres o DDL é transacional, então
 * ou o schema muda todo, ou não muda nada — nunca metade.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const args = process.argv.slice(2);
const local = args.includes('--local');
const file = args.find(arg => !arg.startsWith('--'));

if (!file) {
    console.error('Uso: npm run db:sql -- <arquivo.sql> [--local]');
    process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;

if (!local && !databaseUrl) {
    console.error(
        'DATABASE_URL não está definida.\n' +
        'Para o banco de produção, defina a variável só nesta chamada:\n' +
        '  PowerShell:  $env:DATABASE_URL="postgresql://..."; npm run db:sql -- ' + file + '\n' +
        'Para o banco local, rode com --local.',
    );
    process.exit(1);
}

const config = local
    ? {
          host: process.env.DB_HOST || 'localhost',
          port: Number(process.env.DB_PORT || 5432),
          user: process.env.DB_USER || 'postgres',
          password: process.env.DB_PASSWORD || 'postgres',
          database: process.env.DB_NAME || 'mtg_db',
          ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
      }
    : {
          connectionString: databaseUrl,
          // Postgres gerenciado só aceita TLS, e o certificado é da CA do
          // provedor — mesma razão do data-source.
          ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
      };

/** Host sem usuário nem senha: serve para conferir o alvo sem vazar segredo. */
function describeTarget() {
    if (local) return `${config.host}:${config.port}/${config.database} (local)`;
    try {
        const url = new URL(databaseUrl);
        return `${url.hostname}${url.pathname} (remoto)`;
    } catch {
        return 'remoto';
    }
}

const path = resolve(process.cwd(), file);
const sql = await readFile(path, 'utf8');
const client = new pg.Client(config);

console.log(`→ ${file}`);
console.log(`→ banco: ${describeTarget()}`);

try {
    await client.connect();
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('✔ aplicado.');
} catch (error) {
    // O rollback pode falhar se a conexão caiu junto; o erro que importa é o de cima.
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('✖ nada foi aplicado:', error.message);
    process.exitCode = 1;
} finally {
    await client.end().catch(() => undefined);
}
