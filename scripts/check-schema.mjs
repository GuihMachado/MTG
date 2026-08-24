/**
 * Confere se o schema da coleção está no ar — para rodar depois do `db:sql`,
 * antes de subir a versão.
 *
 *   npm run db:check                (produção, via DATABASE_URL)
 *   npm run db:check -- --local     (banco local)
 *
 * Só lê: nenhuma consulta aqui escreve nada.
 */
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const local = process.argv.includes('--local');
const databaseUrl = process.env.DATABASE_URL;

if (!local && !databaseUrl) {
    console.error('DATABASE_URL não está definida (ou rode com --local).');
    process.exit(1);
}

const client = new pg.Client(
    local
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
              ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
          },
);

const TABLES = ['collection_entries', 'decks', 'deck_cards'];

await client.connect();

const { rows: tables } = await client.query(
    `SELECT table_name FROM information_schema.tables WHERE table_name = ANY($1)`,
    [TABLES],
);
const found = new Set(tables.map(row => row.table_name));

for (const table of TABLES) {
    console.log(`${found.has(table) ? '✔' : '✖'} tabela ${table}`);
}

const { rows: ext } = await client.query(
    `SELECT extname FROM pg_extension WHERE extname = 'uuid-ossp'`,
);
console.log(`${ext.length ? '✔' : '✖'} extensão uuid-ossp`);

// A largura de match_players.commander é a pendência antiga: nome de dupla face
// tem até 120 caracteres, e o synchronize não alarga varchar sozinho.
const { rows: commander } = await client.query(
    `SELECT character_maximum_length AS len FROM information_schema.columns
      WHERE table_name = 'match_players' AND column_name = 'commander'`,
);
const length = commander[0]?.len;
console.log(`${length === 120 ? '✔' : '✖'} match_players.commander varchar(${length ?? '?'})`);

await client.end();

const ok = TABLES.every(table => found.has(table)) && ext.length > 0 && length === 120;
console.log(ok ? '\nSchema pronto para o deploy.' : '\nFalta rodar db/2026-08-24-colecao.sql.');
process.exitCode = ok ? 0 : 1;
