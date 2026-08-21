# MTG

Banco de dados: **PostgreSQL** (via TypeORM).

## Como rodar o projeto

- Rodar o comando `npm i`
- Criar o arquivo `.env` (raiz do projeto)
- Rodar a API com `npm run dev`

### Variáveis de ambiente

Local (Postgres na máquina) — o banco precisa existir antes de subir a API:

```
PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=(senha do postgres)
DB_NAME=mtg_db
JWT_SECRET=(token aleatorio para a autenticacao)
DEEPL_API_KEY=(chave da DeepL)
DEEPL_GLOSSARY_ID=(id do glossario da DeepL)
```

Criar o banco uma vez: `createdb -U postgres mtg_db` (ou `CREATE DATABASE mtg_db;` no psql/pgAdmin).

Hospedado (Neon, Supabase, Railway) — basta a URL de conexão, que substitui
`DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME`:

```
DATABASE_URL=postgresql://usuario:senha@host/banco?sslmode=require
```

### Variáveis opcionais

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `DB_SSL` | `true` com `DATABASE_URL`, `false` sem | Força ou desliga TLS na conexão |
| `DB_POOL_MAX` | `5` | Máximo de conexões no pool (free tier limita) |
| `DB_SYNCHRONIZE` | `true` | `false` desliga a criação/alteração automática de tabelas |

> `synchronize` deixa o TypeORM ajustar o schema conforme as entidades. É prático
> em desenvolvimento, mas pode alterar ou remover colunas — use
> `DB_SYNCHRONIZE=false` e migrations quando o banco tiver dados reais.
