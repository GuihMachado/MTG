-- Deck na mesa: cada assento da partida passa a apontar para o deck que jogou
-- (do próprio jogador ou emprestado de outra conta).
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir o backend (o
-- `synchronize` está desligado lá). É idempotente: rodar duas vezes não quebra.
--
-- commander e colors continuam em match_players: são o retrato do deck no dia
-- da partida. Apagar o deck só zera o vínculo (ON DELETE SET NULL) — o
-- histórico, as estatísticas e a arte da mesa seguem lendo o retrato.
ALTER TABLE match_players ADD COLUMN IF NOT EXISTS deck_id uuid;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_match_player_deck'
    ) THEN
        ALTER TABLE match_players
            ADD CONSTRAINT fk_match_player_deck FOREIGN KEY (deck_id)
            REFERENCES decks(id) ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_match_player_deck ON match_players (deck_id);
