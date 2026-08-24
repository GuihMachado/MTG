-- Coleção pessoal, decks e importação de listas — schema novo.
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir a versão. O
-- `synchronize` do TypeORM cria estas três tabelas sozinho, mas em produção ele
-- está desligado por padrão — e ligá-lo hoje derrubaria o boot por outro
-- motivo: existe uma mudança de largura pendente em `match_players.commander`,
-- e o synchronize tenta DROP + ADD numa coluna NOT NULL com dados (erro 23502).
--
-- Ordem: (1) a extensão de uuid, (2) o ALTER pendente, (3) as três tabelas.
-- É idempotente: rodar duas vezes não quebra nada.

-- (1) As chaves primárias são uuid gerado no banco. Postgres gerenciado costuma
--     vir sem a extensão instalada.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- (2) Pendência anterior a esta feature: nome de carta de dupla face passa de
--     50 caracteres ("Frente // Verso"). O synchronize não alarga varchar.
ALTER TABLE match_players ALTER COLUMN commander TYPE varchar(120);

-- (3) Uma linha por impressão: 2 Anel Solar de C21 em português e 1 Sol Ring de
--     LTC em inglês são duas entradas. A chave única é (usuário, impressão,
--     foil) — o id da Scryfall já é por idioma.
CREATE TABLE IF NOT EXISTS collection_entries (
    id                uuid          NOT NULL DEFAULT uuid_generate_v4(),
    "scryfallId"      varchar(64)   NOT NULL,
    "oracleId"        varchar(64)   NOT NULL,
    name              varchar(160)  NOT NULL,
    "nameEn"          varchar(160)  NOT NULL,
    "artCropUrl"      text,
    "setCode"         varchar(16)   NOT NULL DEFAULT '',
    "setName"         varchar(160)  NOT NULL DEFAULT '',
    "collectorNumber" varchar(16)   NOT NULL DEFAULT '',
    language          varchar(8)    NOT NULL DEFAULT 'en',
    foil              boolean       NOT NULL DEFAULT false,
    quantity          integer       NOT NULL DEFAULT 1,
    -- Preço em DÓLAR: a Scryfall publica usd/eur/tix e nunca brl. null é preço
    -- indisponível, e a tela mostra "—" em vez de zero.
    "priceUsd"        numeric(10,2),
    "pricedAt"        timestamptz,
    colors            varchar(16)   NOT NULL DEFAULT '',
    "typeLine"        varchar(160)  NOT NULL DEFAULT '',
    "addedAt"         timestamptz   NOT NULL DEFAULT now(),
    user_id           integer       NOT NULL,
    CONSTRAINT pk_collection_entries PRIMARY KEY (id),
    CONSTRAINT fk_collection_entries_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT uq_collection_entry_print UNIQUE (user_id, "scryfallId", foil)
);

-- O casamento deck × coleção é por oracleId; este índice é o que o mantém
-- barato com algumas centenas de entradas.
CREATE INDEX IF NOT EXISTS idx_collection_entry_oracle
    ON collection_entries (user_id, "oracleId");

CREATE TABLE IF NOT EXISTS decks (
    id                 uuid         NOT NULL DEFAULT uuid_generate_v4(),
    name               varchar(160) NOT NULL,
    "commanderName"    varchar(160),
    "commanderArtUrl"  text,
    colors             varchar(16)  NOT NULL DEFAULT '',
    "createdAt"        timestamptz  NOT NULL DEFAULT now(),
    "updatedAt"        timestamptz  NOT NULL DEFAULT now(),
    user_id            integer      NOT NULL,
    CONSTRAINT pk_decks PRIMARY KEY (id),
    CONSTRAINT fk_decks_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS deck_cards (
    id           uuid         NOT NULL DEFAULT uuid_generate_v4(),
    "oracleId"   varchar(64)  NOT NULL,
    "scryfallId" varchar(64),
    name         varchar(160) NOT NULL,
    quantity     integer      NOT NULL DEFAULT 1,
    "priceUsd"   numeric(10,2),
    "artCropUrl" text,
    -- 'main' | 'commander' | 'sideboard' | … : só main e commander contam no
    -- "cabe no que eu tenho".
    section      varchar(32)  NOT NULL DEFAULT 'main',
    deck_id      uuid         NOT NULL,
    CONSTRAINT pk_deck_cards PRIMARY KEY (id),
    CONSTRAINT fk_deck_cards_deck FOREIGN KEY (deck_id)
        REFERENCES decks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_deck_card_oracle ON deck_cards ("oracleId");
