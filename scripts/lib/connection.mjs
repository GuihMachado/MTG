/**
 * Conexão dos scripts de banco — a mesma regra do `run-sql.mjs`: o alvo é
 * sempre explícito. Sem `--local`, exige `DATABASE_URL`; com `--local`, usa as
 * variáveis DB_* do .env (DB_NAME escolhe o banco, o que permite ensaiar numa
 * cópia).
 */
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

export function connectionFromArgs(args = process.argv.slice(2)) {
    const local = args.includes('--local');
    const databaseUrl = process.env.DATABASE_URL;

    if (!local && !databaseUrl) {
        console.error(
            'DATABASE_URL não está definida.\n' +
            'Para a produção, defina a variável só nesta chamada:\n' +
            '  PowerShell:  $env:DATABASE_URL="postgresql://..."; node <script>\n' +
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
              // Postgres gerenciado só aceita TLS, com certificado da CA do provedor.
              ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
          };

    /** Host sem usuário nem senha: confere o alvo sem vazar segredo. */
    function describeTarget() {
        if (local) return `${config.host}:${config.port}/${config.database} (local)`;
        try {
            const url = new URL(databaseUrl);
            return `${url.hostname}${url.pathname} (remoto)`;
        } catch {
            return 'remoto';
        }
    }

    return { client: new pg.Client(config), describeTarget, local };
}
