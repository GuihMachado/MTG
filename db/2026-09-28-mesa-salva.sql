-- Mesa salva: o estado da mesa (vidas, veneno, contadores, ordem e cor dos
-- assentos) guardado na partida, para outro celular continuar dela. Também é
-- gravado no encerramento — é daí que sai a vida final no detalhe da partida.
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir o backend (o
-- `synchronize` está desligado lá). É idempotente: rodar duas vezes não quebra.
-- Sem backfill: partidas antigas ficam sem mesa salva, e a tela lida com isso.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS "tableState" jsonb;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS "tableSavedAt" timestamptz;
