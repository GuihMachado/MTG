-- Partida encerrada: closed_at marca o fim da partida, com ou sem vencedor.
-- closed_at nulo = partida aberta; vencedor nulo com closed_at = fechada sem
-- vencedor (fora do ranking e das estatísticas, presente no histórico).
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir o backend (o
-- `synchronize` está desligado lá) e confira com `npm run db:check`.
-- É idempotente: rodar duas vezes não quebra.
--
-- O preenchimento é obrigatório: sem ele, as partidas já encerradas (com
-- vencedor) voltariam a parecer abertas para a API e para o front.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS closed_at timestamptz;
UPDATE matches SET closed_at = "matchDate" WHERE winner_id IS NOT NULL AND closed_at IS NULL;
