-- Busca por efeito: texto de regras e palavras-chave por carta.
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir a versão (o
-- `synchronize` está desligado lá). É idempotente: rodar duas vezes não quebra.
--
-- Não precisa de backfill por SQL. As duas tabelas se preenchem sozinhas, por
-- caminhos diferentes:
--   collection_entries  o refreshPrices roda a cada abertura da coleção e já
--                       pede as cartas à Scryfall em lote — o mesmo caminho do
--                       "imageUrl" (db/2026-08-26-carta-imagem.sql).
--   deck_cards          o deck não tem refresh de preço, então o preenchimento
--                       acontece ao abrir o deck, uma vez por carta.
--
-- `oracleText` fica NULL apenas enquanto a linha nunca foi preenchida; carta
-- sem texto de regras grava string vazia. É o que impede o retro-preenchimento
-- de buscar a mesma carta vazia a cada abertura.
--
-- `keywords` guarda a lista da Scryfall unida por "|" ("Connive|Deathtouch"),
-- em inglês: a API não publica as palavras-chave em português.
ALTER TABLE collection_entries ADD COLUMN IF NOT EXISTS "oracleText" text;
ALTER TABLE collection_entries ADD COLUMN IF NOT EXISTS "keywords" text;

ALTER TABLE deck_cards ADD COLUMN IF NOT EXISTS "oracleText" text;
ALTER TABLE deck_cards ADD COLUMN IF NOT EXISTS "keywords" text;
