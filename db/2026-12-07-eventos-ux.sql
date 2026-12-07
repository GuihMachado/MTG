-- Medição anônima de uso (Fase 0 do roteiro de UX, MTG-ui/docs/ux/metrics-mtg-track.md).
-- Uma linha por evento, sem nenhuma coluna que identifique a pessoa: nada de
-- usuário, partida, playgroup ou IP. `session` é um id aleatório da aba.
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir o backend (o
-- `synchronize` está desligado lá). É idempotente: rodar duas vezes não quebra.
CREATE TABLE IF NOT EXISTS ux_events (
    id bigserial PRIMARY KEY,
    name varchar(40) NOT NULL,
    route varchar(80),
    session varchar(36) NOT NULL,
    props jsonb NOT NULL DEFAULT '{}',
    "occurredAt" timestamptz NOT NULL,
    "receivedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ux_events_name_received ON ux_events (name, "receivedAt");
