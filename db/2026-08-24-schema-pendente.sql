-- Schema pendente de DUAS versões anteriores à coleção.
--
-- Descoberto em 2026-08-24 sondando a API em produção: ela responde 404 em
-- `/house-rules`, ou seja, o que está no ar é anterior ao commit 2b870c8
-- ("Regras da Casa e partidas 4Fun"). Com o `synchronize` desligado lá — e ele
-- precisa ficar desligado —, nada disso foi criado sozinho, e subir a versão
-- nova sem rodar este arquivo derruba as telas que leem estas colunas.
--
-- Ordem: rode este arquivo E o `2026-08-24-colecao.sql`. Os dois são
-- idempotentes: rodar de novo o que já existe não faz nada.
--
--   npm run db:sql -- db/2026-08-24-schema-pendente.sql
--   npm run db:check

-- ── Regras da Casa (commit 2b870c8) ──────────────────────────────────────────
-- Documento único da mesa: o grupo é fixo, então uma linha basta e o editor
-- salva o documento inteiro — daí seções e banlist em jsonb.
CREATE TABLE IF NOT EXISTS house_rules (
    id            serial       NOT NULL,
    title         varchar(255) NOT NULL DEFAULT 'Regras da Casa',
    subtitle      varchar(255) NOT NULL DEFAULT '',
    sections      jsonb        NOT NULL DEFAULT '[]'::jsonb,
    banlist       jsonb        NOT NULL DEFAULT '[]'::jsonb,
    "lastUpdated" timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT pk_house_rules PRIMARY KEY (id)
);

-- ── Partida 4Fun (commit 2b870c8) ────────────────────────────────────────────
-- Conta no histórico e nas estatísticas pessoais, fica fora do ranking. O
-- default é obrigatório: a tabela já tem dados e a coluna é NOT NULL.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS "isFun" boolean NOT NULL DEFAULT false;

-- ── Ícone de perfil (commit e033a9a) ─────────────────────────────────────────
-- Data URL na própria linha do usuário: o app não tem storage de arquivo, e o
-- front reduz a imagem para 256px antes de enviar.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar text;
