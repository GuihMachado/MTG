import { In } from "typeorm";
import { AppDataSource } from "../data-source.js";
import type { CreateMatch, FinishMatch } from "../interfaces/match-interface.js";
import { MatchPlayer } from "../models/match-player.js";
import { Match } from "../models/match.js";
import { User } from "../models/user.js";

const SCRYFALL_IMAGE_API = "https://api.scryfall.com/cards/named";

function buildCommanderImageUrl(commander?: string | null) {
    if (!commander) return null;
    return `${SCRYFALL_IMAGE_API}?format=image&version=art_crop&fuzzy=${encodeURIComponent(commander)}`;
}

export class MatchService {
    private matchRepository = AppDataSource.getRepository(Match);

    async getAllMatches() {
        const matches = await this.matchRepository.find({
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });
        return matches;
    }

    async getMatch(matchId: number) {
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });
        return match;
    }

    async getMatchesByUser(userId: number) {
        // Filtrar direto por playersConnection.user.id também filtraria a relação
        // carregada (cada partida viria só com o próprio usuário). Por isso a busca
        // é em duas etapas: primeiro os ids, depois as partidas completas.
        const rows = await this.matchRepository.createQueryBuilder("match")
            .innerJoin("match.playersConnection", "mp")
            .where("mp.user_id = :userId", { userId })
            .select("match.id", "id")
            .getRawMany();

        if (rows.length === 0) return [];

        return await this.matchRepository.find({
            where: { id: In(rows.map(r => Number(r.id))) },
            relations: ["playersConnection", "playersConnection.user", "winner"],
            order: { id: "DESC" }
        });
    }

    async getUserRecentDecks(userId: number, limit: number = 5) {
        const matches = await this.getMatchesByUser(userId);

        const decks: { commander: string; imageCard: string | null; colors: string }[] = [];
        const seen = new Set<string>();

        for (const match of matches) {
            const myPlayerInfo = match.playersConnection.find(p => p.user.id === userId);
            if (!myPlayerInfo) continue;

            const commander = myPlayerInfo.commander || "";
            const key = commander.trim().toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);

            decks.push({
                commander,
                imageCard: buildCommanderImageUrl(commander),
                colors: myPlayerInfo.colors || ""
            });

            if (decks.length >= limit) break;
        }

        return decks;
    }

    async getRanking(limit: number = 10) {
        const rows = await AppDataSource.getRepository(User).createQueryBuilder("user")
            .leftJoin("user.matchesConnection", "mp")
            // O filtro fica no ON, não no WHERE: no WHERE, jogador sem nenhuma
            // partida sairia do ranking em vez de aparecer com zero. Vale para
            // wins e totalMatches ao mesmo tempo, senão o winRate distorce.
            .leftJoin("mp.match", "match", "match.winner_id IS NOT NULL AND match.\"isFun\" = false")
            .select("user.id", "userId")
            .addSelect("user.name", "userName")
            .addSelect("COUNT(DISTINCT match.id) FILTER (WHERE match.winner_id = user.id)", "wins")
            .addSelect("COUNT(DISTINCT match.id)", "totalMatches")
            .where("user.isActive = true")
            .groupBy("user.id")
            .addGroupBy("user.name")
            .orderBy("wins", "DESC")
            .addOrderBy("user.name", "ASC")
            .limit(limit)
            .getRawMany();

        return rows.map(r => {
            const wins = Number(r.wins);
            const totalMatches = Number(r.totalMatches);
            return {
                userId: Number(r.userId),
                userName: r.userName,
                wins,
                totalMatches,
                winRate: totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0
            };
        });
    }

    async getUserStats(userId: number) {
        // Só partidas finalizadas contam: uma partida em andamento não é derrota.
        const raw = await this.matchRepository.createQueryBuilder("match")
            .innerJoin("match.playersConnection", "mp")
            .where("mp.user_id = :userId", { userId })
            .andWhere("match.winner_id IS NOT NULL")
            .select("COUNT(DISTINCT match.id)", "total")
            .addSelect("COUNT(DISTINCT match.id) FILTER (WHERE match.winner_id = :userId)", "wins")
            .getRawOne();

        const total = Number(raw?.total ?? 0);
        const wins = Number(raw?.wins ?? 0);
        return {
            wins,
            losses: total - wins,
            total,
            winRate: total > 0 ? Math.round((wins / total) * 100) : 0
        };
    }

    async startMatch(input: CreateMatch) {
        const match = new Match();

        // Comparação estrita: o controller não valida o body, e a string "false"
        // seria verdadeira num teste de truthiness.
        match.isFun = input.isFun === true;

        match.playersConnection = input.players.map(p => {
            const mp = new MatchPlayer();
            mp.user = { id: p.userId } as User;
            mp.colors = p.colors;
            mp.commander = p.commander;
            return mp;
        });

        return await this.matchRepository.save(match);
    }

    async finishMatch(matchId: number, input: FinishMatch) {
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });

        if (!match) {
            throw new Error("Partida não encontrada.");
        }

        if (match.winner) {
            throw new Error("Esta partida já foi encerrada.");
        }

        if (!match.playersConnection.some(p => p.user.id === input.winnerId)) {
            throw new Error("O vencedor deve ser um dos jogadores da partida.");
        }

        match.winner = { id: input.winnerId } as User;
        match.matchTime = Math.max(0, Math.round(Number(input.matchTimeInMinutes) || 0));

        return await this.matchRepository.save(match);
    }
}

export default new MatchService();
