/**
 * Retrato dos números do jogo — a prova de que uma mudança (a virada para
 * playgroups, ou uma versão nova com a chave desligada) não mexeu em nada.
 *
 *   node scripts/snapshot-jogo.mjs --local > antes.json   (banco local)
 *   node scripts/snapshot-jogo.mjs > antes.json           (produção, via DATABASE_URL)
 *
 * Só lê. Imprime um JSON estável (ordenado) com: ranking, lista de partidas,
 * estatísticas e decks recentes de cada conta, e o documento de Regras da Casa.
 * Os números saem direto do banco com as mesmas regras do match-service:
 * 4Fun fora do ranking, só partida finalizada conta, jogador sem vitória
 * listado com zero. Tire antes e depois e compare os dois arquivos.
 */
import { connectionFromArgs } from './lib/connection.mjs';

const { client, describeTarget } = connectionFromArgs();

const RECENT_DECKS = 5;

const iso = value => (value instanceof Date ? value.toISOString() : value);

await client.connect();

try {
    // Ranking: todo usuário ativo, com o filtro no ON (não no WHERE) para quem
    // não tem partida aparecer com zero — igual ao getRanking.
    const { rows: rankingRows } = await client.query(`
        SELECT u.id AS "userId", u.name AS "userName",
               COUNT(DISTINCT m.id) FILTER (WHERE m.winner_id = u.id) AS wins,
               COUNT(DISTINCT m.id) AS "totalMatches"
          FROM users u
          LEFT JOIN match_players mp ON mp.user_id = u.id
          LEFT JOIN matches m ON m.id = mp.match_id AND m.winner_id IS NOT NULL AND m."isFun" = false
         WHERE u."isActive" = true
         GROUP BY u.id, u.name
         ORDER BY wins DESC, u.name ASC, u.id ASC`);

    const ranking = rankingRows.map(row => {
        const wins = Number(row.wins);
        const totalMatches = Number(row.totalMatches);
        return {
            userId: row.userId,
            userName: row.userName,
            wins,
            totalMatches,
            winRate: totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0,
        };
    });

    const { rows: matchRows } = await client.query(`
        SELECT id, "matchDate", "matchTime", "isFun", winner_id AS "winnerId", "tableState"
          FROM matches ORDER BY id`);
    const { rows: playerRows } = await client.query(`
        SELECT mp.id, mp.match_id AS "matchId", mp.user_id AS "userId", u.name AS "userName",
               mp.commander, mp.colors, mp.deck_id AS "deckId"
          FROM match_players mp JOIN users u ON u.id = mp.user_id
         ORDER BY mp.match_id, mp.id`);

    const playersByMatch = new Map();
    for (const player of playerRows) {
        const list = playersByMatch.get(player.matchId) ?? [];
        list.push({
            userId: player.userId,
            userName: player.userName,
            commander: player.commander,
            colors: player.colors,
            deckId: player.deckId,
        });
        playersByMatch.set(player.matchId, list);
    }

    const matches = matchRows.map(match => ({
        id: match.id,
        matchDate: iso(match.matchDate),
        matchTime: match.matchTime,
        isFun: match.isFun,
        winnerId: match.winnerId,
        tableState: match.tableState,
        players: playersByMatch.get(match.id) ?? [],
    }));

    const { rows: users } = await client.query(`SELECT id, name FROM users ORDER BY id`);

    const perUser = users.map(user => {
        // Estatísticas: só partidas finalizadas (4Fun conta aqui, como no getUserStats).
        const finished = matches.filter(m => m.winnerId !== null && m.players.some(p => p.userId === user.id));
        const wins = finished.filter(m => m.winnerId === user.id).length;
        const total = finished.length;

        // Decks recentes: partidas do jogador da mais nova para a mais velha,
        // um por comandante (sem caixa nem espaço nas pontas), até 5.
        const recentDecks = [];
        const seen = new Set();
        for (const match of [...matches].reverse()) {
            const me = match.players.find(p => p.userId === user.id);
            if (!me) continue;
            const commander = me.commander || '';
            const key = commander.trim().toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            recentDecks.push({ commander, colors: me.colors || '' });
            if (recentDecks.length >= RECENT_DECKS) break;
        }

        return {
            userId: user.id,
            userName: user.name,
            stats: { wins, losses: total - wins, total, winRate: total > 0 ? Math.round((wins / total) * 100) : 0 },
            matchIds: matches.filter(m => m.players.some(p => p.userId === user.id)).map(m => m.id),
            recentDecks,
        };
    });

    // O documento de regras que a versão atual lê (a linha de menor id).
    const { rows: rulesRows } = await client.query(`
        SELECT id, title, subtitle, sections, banlist, "lastUpdated"
          FROM house_rules ORDER BY id LIMIT 1`);
    const houseRules = rulesRows[0] ? { ...rulesRows[0], lastUpdated: iso(rulesRows[0].lastUpdated) } : null;

    console.error(`→ retrato de ${describeTarget()}: ${matches.length} partidas, ${users.length} contas`);
    console.log(JSON.stringify({ ranking, matches, perUser, houseRules }, null, 2));
} finally {
    await client.end().catch(() => undefined);
}
