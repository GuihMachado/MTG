-- Decks a partir do histórico: cada commander distinto que um jogador já levou
-- à mesa vira um deck SEM LISTA na conta dele, e as partidas antigas passam a
-- apontar para esse deck. É o que faz o select de deck da nova partida não
-- começar vazio — e o que dá ao assento o "último deck jogado" para
-- pré-selecionar.
--
-- Rode DEPOIS de db/2026-09-28-deck-na-partida.sql e DEPOIS de subir o backend
-- novo (assim nenhuma partida gravada pelo front antigo fica de fora). É
-- idempotente: só olha assentos ainda sem deck, e não duplica deck que o
-- jogador já tem com o mesmo commander. Rodar de novo apanha as partidas
-- gravadas desde a última vez.
--
-- O que ele NÃO sabe: partida antiga não guarda de quem era o deck. O deck vai
-- para quem jogou — se era emprestado, essa pessoa pode apagar a cópia (as
-- partidas continuam de pé, o vínculo só cai).
--
-- Nome, commander e cores vêm da partida MAIS RECENTE com aquele commander. A
-- arte fica vazia: o front cai na arte da Scryfall pelo nome, a mesma que a
-- mesa já usa. Commander com menos de 4 letras é lixo de digitação (a tela de
-- estatísticas já o esconde) e fica de fora.

-- 1. Um deck por (jogador, commander) que ainda não tem.
WITH historico AS (
    SELECT
        mp.user_id,
        btrim(mp.commander) AS commander,
        mp.colors,
        row_number() OVER (
            PARTITION BY mp.user_id, lower(btrim(mp.commander))
            ORDER BY m."matchDate" DESC, m.id DESC
        ) AS ordem
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id
    WHERE mp.deck_id IS NULL
      AND length(btrim(mp.commander)) >= 4
)
INSERT INTO decks (user_id, name, "commanderName", "commanderArtUrl", colors)
SELECT
    h.user_id,
    left(h.commander, 160),
    left(h.commander, 160),
    NULL,
    -- "W/U/B" (partida) vira "WUB" (deck), na ordem WUBRG.
    concat_ws('',
        CASE WHEN h.colors LIKE '%W%' THEN 'W' END,
        CASE WHEN h.colors LIKE '%U%' THEN 'U' END,
        CASE WHEN h.colors LIKE '%B%' THEN 'B' END,
        CASE WHEN h.colors LIKE '%R%' THEN 'R' END,
        CASE WHEN h.colors LIKE '%G%' THEN 'G' END)
FROM historico h
WHERE h.ordem = 1
  AND NOT EXISTS (
      SELECT 1 FROM decks d
       WHERE d.user_id = h.user_id
         AND lower(btrim(coalesce(d."commanderName", d.name))) = lower(h.commander)
  );

-- 2. Cada assento sem deck aponta para o deck do mesmo jogador com o mesmo
--    commander. Se o jogador tem dois decks com o mesmo commander, fica o
--    mais antigo — é o que existia na época das partidas.
UPDATE match_players mp
   SET deck_id = alvo.id
  FROM (
      SELECT DISTINCT ON (d.user_id, lower(btrim(coalesce(d."commanderName", d.name))))
             d.id, d.user_id, lower(btrim(coalesce(d."commanderName", d.name))) AS chave
        FROM decks d
       ORDER BY d.user_id, lower(btrim(coalesce(d."commanderName", d.name))), d."createdAt" ASC
  ) alvo
 WHERE mp.deck_id IS NULL
   AND alvo.user_id = mp.user_id
   AND alvo.chave = lower(btrim(mp.commander));
