/**
 * Confere se o schema está no ar — para rodar depois do `db:sql`,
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

/**
 * Tudo o que a versão atual precisa e o `synchronize` NÃO cria em produção
 * (ele fica desligado lá). Vem de quatro releases: regras da casa + 4Fun, perfil,
 * a coleção e o deck na partida.
 */
const TABLES = [
    { name: 'house_rules', file: '2026-08-24-schema-pendente.sql' },
    { name: 'collection_entries', file: '2026-08-24-colecao.sql' },
    { name: 'decks', file: '2026-08-24-colecao.sql' },
    { name: 'deck_cards', file: '2026-08-24-colecao.sql' },
    // Playgroups: a versão com as entidades novas lê estas tabelas em toda partida.
    { name: 'playgroups', file: '2026-12-04-playgroups.sql' },
    { name: 'playgroup_members', file: '2026-12-04-playgroups.sql' },
    // Sem ela, todo POST /events cai em 500 e a medição de uso some calada.
    { name: 'ux_events', file: '2026-12-07-eventos-ux.sql' },
];

const COLUMNS = [
    { table: 'matches', column: 'isFun', file: '2026-08-24-schema-pendente.sql' },
    { table: 'users', column: 'avatar', file: '2026-08-24-schema-pendente.sql' },
    { table: 'match_players', column: 'deck_id', file: '2026-09-28-deck-na-partida.sql' },
    { table: 'matches', column: 'tableState', file: '2026-09-28-mesa-salva.sql' },
    { table: 'matches', column: 'tableSavedAt', file: '2026-09-28-mesa-salva.sql' },
    // Sem estas, ninguém entra: o login por PIN lê e grava todas.
    { table: 'users', column: 'pinHash', file: '2026-09-29-login-por-pin.sql' },
    { table: 'users', column: 'tempPinHash', file: '2026-09-29-login-por-pin.sql' },
    { table: 'users', column: 'tempPinExpiresAt', file: '2026-09-29-login-por-pin.sql' },
    { table: 'users', column: 'tempPinSentAt', file: '2026-09-29-login-por-pin.sql' },
    { table: 'users', column: 'failedAttempts', file: '2026-09-29-login-por-pin.sql' },
    { table: 'users', column: 'lockedUntil', file: '2026-09-29-login-por-pin.sql' },
    // Sem estas, a busca por efeito da coleção não acha nada — e nada avisa.
    { table: 'collection_entries', column: 'oracleText', file: '2026-08-26-busca-texto.sql' },
    { table: 'collection_entries', column: 'keywords', file: '2026-08-26-busca-texto.sql' },
    { table: 'collection_entries', column: 'imageUrl', file: '2026-08-26-carta-imagem.sql' },
    { table: 'collection_entries', column: 'manaCost', file: '2026-08-26-carta-indicadores.sql' },
    { table: 'collection_entries', column: 'rarity', file: '2026-08-26-carta-indicadores.sql' },
    // Sem estas, toda leitura de partida quebra: a entidade seleciona playgroup_id.
    { table: 'matches', column: 'playgroup_id', file: '2026-12-04-playgroups.sql' },
    { table: 'house_rules', column: 'playgroup_id', file: '2026-12-04-playgroups.sql' },
    // Sem ela, toda leitura de partida quebra (a entidade seleciona closed_at).
    { table: 'matches', column: 'closed_at', file: '2026-12-07-partida-encerrada.sql' },
];

await client.connect();

/** Arquivos que ainda precisam rodar — a saída diz o que fazer, não só o que falta. */
const missing = new Set();

const { rows: tables } = await client.query(
    `SELECT table_name FROM information_schema.tables WHERE table_name = ANY($1)`,
    [TABLES.map(table => table.name)],
);
const foundTables = new Set(tables.map(row => row.table_name));

for (const table of TABLES) {
    const ok = foundTables.has(table.name);
    if (!ok) missing.add(table.file);
    console.log(`${ok ? '✔' : '✖'} tabela ${table.name}`);
}

const { rows: columns } = await client.query(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE (table_name, column_name) IN (${COLUMNS.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ')})`,
    COLUMNS.flatMap(item => [item.table, item.column]),
);
const foundColumns = new Set(columns.map(row => `${row.table_name}.${row.column_name}`));

for (const item of COLUMNS) {
    const ok = foundColumns.has(`${item.table}.${item.column}`);
    if (!ok) missing.add(item.file);
    console.log(`${ok ? '✔' : '✖'} coluna ${item.table}.${item.column}`);
}

const { rows: ext } = await client.query(
    `SELECT extname FROM pg_extension WHERE extname = 'uuid-ossp'`,
);
if (!ext.length) missing.add('2026-08-24-colecao.sql');
console.log(`${ext.length ? '✔' : '✖'} extensão uuid-ossp`);

// A largura de match_players.commander é a pendência mais antiga: nome de dupla
// face tem até 120 caracteres, e o synchronize não alarga varchar sozinho.
const { rows: commander } = await client.query(
    `SELECT character_maximum_length AS len FROM information_schema.columns
      WHERE table_name = 'match_players' AND column_name = 'commander'`,
);
const length = commander[0]?.len;
if (length !== 120) missing.add('2026-08-24-colecao.sql');
console.log(`${length === 120 ? '✔' : '✖'} match_players.commander varchar(${length ?? '?'})`);

// O modelo não grava mais senha: com users.password ainda NOT NULL, todo
// cadastro novo quebra no insert.
const { rows: password } = await client.query(
    `SELECT is_nullable FROM information_schema.columns
      WHERE table_name = 'users' AND column_name = 'password'`,
);
const passwordOk = !password.length || password[0].is_nullable === 'YES';
if (!passwordOk) missing.add('2026-09-29-login-por-pin.sql');
console.log(`${passwordOk ? '✔' : '✖'} users.password ${password.length ? (passwordOk ? 'nula' : 'NOT NULL') : 'removida'}`);

await client.end();

if (missing.size === 0) {
    console.log('\nSchema pronto para o deploy.');
    process.exitCode = 0;
} else {
    console.log('\nFalta rodar:');
    for (const file of missing) console.log(`  npm run db:sql -- db/${file}`);
    process.exitCode = 1;
}
