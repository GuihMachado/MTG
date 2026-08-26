-- Imagem da carta inteira na coleção.
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir a versão (o
-- `synchronize` está desligado lá — ver db/2026-08-24-colecao.sql).
-- É idempotente: rodar duas vezes não quebra nada.
--
-- Não precisa de backfill por SQL: o refreshPrices roda a cada abertura da
-- coleção e preenche a coluna das linhas antigas na primeira visita.
ALTER TABLE collection_entries ADD COLUMN IF NOT EXISTS "imageUrl" text;
