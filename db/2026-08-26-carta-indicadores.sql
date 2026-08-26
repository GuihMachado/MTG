-- Indicadores da grade da coleção: custo de mana e raridade por entrada.
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir a versão (o
-- `synchronize` está desligado lá). É idempotente: rodar duas vezes não quebra.
--
-- Não precisa de backfill por SQL: o refreshPrices roda a cada abertura da
-- coleção e preenche as duas colunas das linhas antigas na primeira visita —
-- o mesmo caminho do "imageUrl" (db/2026-08-26-carta-imagem.sql).
ALTER TABLE collection_entries ADD COLUMN IF NOT EXISTS "manaCost" varchar(80);
ALTER TABLE collection_entries ADD COLUMN IF NOT EXISTS "rarity" varchar(16) NOT NULL DEFAULT '';
