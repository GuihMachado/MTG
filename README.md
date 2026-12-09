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
| `BREVO_API_KEY` | — | Chave da API do Brevo para enviar o PIN por email. **Obrigatória em produção**; sem ela, fora de produção o PIN sai no console da API |
| `MAIL_FROM` | — | Remetente verificado no Brevo. **Obrigatório em produção** |
| `MAIL_FROM_NAME` | `MTG Track` | Nome que aparece como remetente |
| `FRONTEND_URL` | aberto | Origens do CORS (lista por vírgula); a primeira vira o link do email do PIN |
| `PLAYGROUPS_ENFORCED` | `false` | Liga os playgroups: dado de jogo passa a ser isolado por grupo. Desligada, a API se comporta exatamente como antes da feature: `GET /playgroups` responde `{ enforced: false }` e as demais rotas de playgroup e convite, 404 `disabled`. Exceção, valendo nos dois estados: `DELETE /users/:id` só apaga a própria conta (403 para outra) e recusa com 409 `owner-must-transfer` quem é dono de um playgroup. Lida a cada requisição |

### Login por PIN

Não há senha: cada conta entra com email + PIN de 6 dígitos.

- `POST /auth/register` `{ name, email }` cria a conta e manda um PIN temporário por email (vale 24h).
- `POST /auth/login` `{ email, pin }` devolve `{ token, user }` com o PIN próprio, ou
  `{ mustSetPin: true, setupToken, user }` com o temporário.
- `POST /auth/set-pin` `{ pin }` com `Authorization: Bearer <setupToken>` cria o PIN próprio e devolve `{ token, user }`.
- `POST /auth/forgot-pin` `{ email }` manda um PIN temporário novo (resposta sempre igual, exista a conta ou não).
- `POST /auth/change-pin` `{ currentPin, newPin }` com o token de sessão.

5 PINs errados seguidos travam a conta por 15 minutos (429). PIN atual errado na troca responde 400, não 401.

> `synchronize` deixa o TypeORM ajustar o schema conforme as entidades. É prático
> em desenvolvimento, mas pode alterar ou remover colunas — use
> `DB_SYNCHRONIZE=false` e migrations quando o banco tiver dados reais.

## Playgroups

Um playgroup é o grupo com quem a pessoa joga. Com `PLAYGROUPS_ENFORCED=true`:

- **Dado de jogo** (partidas, ranking, estatísticas, Regras da Casa, escolha de jogadores) pertence
  a um playgroup e só é visível aos seus membros atuais. **Dado de cartas** (decks, coleção) pertence
  à pessoa e não muda com o playgroup. Toda feature nova que crie dado precisa dizer de que lado fica.
- O front manda o playgroup ativo no cabeçalho **`X-Playgroup-Id`**. As rotas de jogo
  (`/match`, `/match/ranking`, `/users`, `/house-rules`, `/decks/table`…) recusam com:
  - **403 `not-a-member`** — playgroup alheio ou inexistente (respondem igual);
  - **409 `no-playgroup`** — a conta não está em nenhum playgroup.
- Erros de playgroup têm status real e `{ code, message }` (nunca 401, que derruba a sessão no front).
  Outros códigos: 403 `forbidden-role` e `owner-protected`, 400 `invalid-name`, `invalid-role`,
  `invalid-target` e `name-mismatch`, 404 `member-not-found` e `invalid-invite`.
- `GET /match/total` devolve o total geral da conta (`{ wins, total, winRate }`) somando os
  playgroups atuais, sem adversários nem nomes de grupo.
- `GET /match/user/:userId?limit=N` devolve só as N partidas mais recentes (por id, da mais nova
  para a mais velha), com N de 1 a 50; acima de 50 vale 50, e valor inválido ou menor que 1 é
  ignorado (lista inteira, como sem o parâmetro). A Nova partida usa `?limit=1` para a última mesa.
- O mesmo histórico aceita página e filtros, todos opcionais e combináveis (a resposta continua
  uma lista; sem parâmetros, a lista inteira):
  - `?offset=N` pula as N primeiras (inteiro ≥ 0; inválido vale 0). Partidas pede `?limit=21&offset=…`
    e mostra 20: a 21ª só diz que há mais.
  - `?result=wins|losses|fun|open`, do ponto de vista de `:userId` (vitórias, derrotas, 4Fun, em
    andamento); outro valor é ignorado.
  - `?commander=<nome>` casa com o comandante do assento de `:userId`, sem acento, sem caixa e sem
    espaços nas pontas (a mesma chave do `deckKey` do front). O filtro roda no Node, e `offset`/`limit`
    valem depois dele.
  - `?deck=<uuid>` traz só as partidas em que o assento de `:userId` usou esse deck (o placar do
    Deck da vez no Painel). Partida sem vínculo com deck fica fora; valor que não é uuid é ignorado.
- `GET /match/user/:userId/recent-decks` devolve, para cada comandante recente, `deckId`: o deck da
  partida mais recente com ele, ou `null` quando ela não tem vínculo com deck.

| Método | Rota | O que faz |
| --- | --- | --- |
| GET | `/playgroups` | `{ enforced, playgroups }` da conta (o front segue esse `enforced`) |
| POST | `/playgroups` | Cria (nome de 3 a 40); quem cria vira dono |
| GET | `/playgroups/:id` | Detalhe: papel de quem pede, link de convite, membros com `joinedAt` |
| PATCH | `/playgroups/:id` | Renomeia (dono/admin) |
| DELETE | `/playgroups/:id` | Apaga, com `{ confirmName }` igual ao nome (só o dono) |
| POST | `/playgroups/:id/invite/renew` | Renova o link (o anterior para de valer) |
| PATCH | `/playgroups/:id/members/:userId` | Promove/rebaixa (`{ role: admin \| member }`, só o dono) |
| DELETE | `/playgroups/:id/members/:userId` | Remove membro (opcional `?renewInvite=true`) |
| POST | `/playgroups/:id/leave` | Sai (o dono precisa transferir antes) |
| POST | `/playgroups/:id/transfer` | Passa a posse (`{ userId }`); o dono vira admin |
| GET | `/invites/:token` | Prévia do convite (aberta, com limite de taxa) |
| POST | `/invites/:token/accept` | Entra no playgroup do convite |

Papéis: **dono** (tudo, inclusive apagar e transferir), **admin** (renomear, renovar o link,
remover membro comum), **membro** (ver, copiar o link, sair).

## Testes

`npm test` sobe a API de verdade numa porta livre contra um banco **próprio de teste**
(`mtg_test`, ou `TEST_DB_NAME`), nunca o de desenvolvimento: cada arquivo zera o schema e o
`synchronize` o remonta. Usa o Postgres local do `.env`; os arquivos rodam um de cada vez.

## Scripts de banco

O alvo é sempre explícito: `--local` usa as variáveis `DB_*` do `.env` (`DB_NAME` escolhe o banco);
sem `--local` o script exige `DATABASE_URL` (produção).

- `npm run db:sql -- db/<arquivo>.sql [--local]` — aplica um SQL de schema (aditivo e idempotente).
- `npm run db:check -- [--local]` — confere se as tabelas e colunas esperadas existem.
- `node scripts/snapshot-jogo.mjs [--local]` — **retrato** dos números do jogo (ranking, partidas,
  estatísticas e decks recentes por conta, Regras da Casa) em JSON estável. Só lê.
- `node scripts/virada-playgroups.mjs --owner-email=<email> [--local]` — **virada**: numa transação,
  cria o playgroup Magicria com o dono indicado por email, vincula todas as contas e atribui a ele
  todas as partidas e as Regras da Casa. Recusa se já houver playgroup ou se o email não existir.
  Com `--reconcile` (idempotente), atribui à Magicria as partidas que ainda estejam sem playgroup
  (e, com `--with-accounts`, vincula as contas sem playgroup).

## Virada para playgroups (produção)

Roteiro em PowerShell, na pasta `MTG`. `$env:DATABASE_URL` é a URL do banco de produção (Render);
nada aqui roda com `--local`.

1. **Schema** (aditivo; pode ir antes, com a chave desligada):
   ```powershell
   npm run db:sql -- db/2026-12-04-playgroups.sql
   npm run db:check
   ```
2. **Retrato antes**, com a chave ainda desligada:
   ```powershell
   node scripts/snapshot-jogo.mjs > antes.json
   ```
3. **Virada**, com o email da conta que vai ser dona da Magicria:
   ```powershell
   node scripts/virada-playgroups.mjs --owner-email=<email-do-dono>
   ```
4. **Ligar a chave**: no Render, em *Environment*, criar `PLAYGROUPS_ENFORCED=true` e salvar
   (o serviço reinicia). O front não tem chave própria: ele segue o `enforced` de `GET /playgroups`.
5. **Reconciliar** logo depois que o Render terminar de reiniciar: uma partida aberta na janela
   entre a virada e o restart nasce sem playgroup e sumiria com a chave ligada. É idempotente:
   ```powershell
   node scripts/virada-playgroups.mjs --reconcile --owner-email=<email-do-dono>
   ```
   (`--with-accounts` também vincula à Magicria as contas criadas nessa janela; ver H.3.)
   Só vão para a Magicria as partidas em que **todos** os jogadores são membros dela. As outras
   (jogadores de outro playgroup, ou misturados) continuam sem playgroup e saem listadas como
   "N partidas ambíguas não atribuídas", com id, data e jogadores. Elas ficam fora de todo
   histórico e ranking até alguém decidir a quem pertencem e rodar à mão
   `UPDATE matches SET playgroup_id = '<id do playgroup>' WHERE id IN (...)`; rodar a
   reconciliação de novo não as toca.
6. **Retrato depois** e comparação — o diff tem de sair vazio:
   ```powershell
   node scripts/snapshot-jogo.mjs > depois.json
   Compare-Object (Get-Content antes.json) (Get-Content depois.json)
   ```
7. **Conferir no app**: uma sessão já aberta recarrega e cai na Magicria com os mesmos números;
   uma conta nova criada agora, sem convite, vê o estado vazio (e 409 `no-playgroup` nas rotas de jogo).

**Rollback**: no Render, apagar `PLAYGROUPS_ENFORCED` (ou pôr `false`) e salvar. A API e o front
voltam ao comportamento de antes na hora; nada é apagado — playgroups, vínculos e o `playgroup_id`
das partidas ficam no banco, ignorados. A virada não roda de novo; para **religar**, ligue a
variável e rode a reconciliação (passo 5) logo em seguida: as partidas registradas durante o
rollback nasceram sem playgroup e só voltam a aparecer depois dela. As de quem não é da Magicria (outros playgroups) não
são atribuídas: saem na lista de ambíguas para decisão manual.
