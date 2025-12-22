import { AppDataSource } from "../data-source.js";
import type { CreateMatch, FinishMatch } from "../interfaces/match-interface.js";
import { MatchPlayer } from "../models/match-player.js";
import { Match } from "../models/match.js";
import type { User } from "../models/user.js";
import cardService from "./card-service.js";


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
            relations: ["playersConnection", "playersConnection.user"] 
        });
        return match;
    }

    async getMatchesByUser(userId: number) {
        const matches = await this.matchRepository.find({
            where: {
                playersConnection: {
                    user: {
                        id: userId
                    }
                }
            },
            relations: ["playersConnection", "playersConnection.user", "winner"],
            order: {
                id: "DESC"
            }
        });
        return matches;
    }

    async getUserRecentDecks(userId: number, limit: number = 5) {
        const matches = await this.matchRepository.find({
            where: {
                playersConnection: {
                    user: { id: userId }
                }
            },

            relations: ["playersConnection", "playersConnection.user"],
            order: {
                id: "DESC"
            },
            take: limit
        });

        return matches.map(match => {
            const myPlayerInfo = match.playersConnection.find(p => p.user.id === userId);

            const commander = myPlayerInfo?.commander;
            const imageCard = cardService.getCardByName(commander || "");

            return {
                imageCard: imageCard,
                colors: myPlayerInfo?.colors || []
            };
        });
    }

    async getTopWinners(limit: number = 10) {
        const ranking = await this.matchRepository.createQueryBuilder("match")
            .innerJoin("match.winner", "user") 
        
            .select("user.id", "userId")
            .addSelect("user.name", "userName") 
            // .addSelect("user.avatar", "userAvatar") // Opcional: se quiser mostrar foto
            
            .addSelect("COUNT(match.id)", "wins")
            
            .groupBy("user.id")
            .addGroupBy("user.name") 
            
            .orderBy("wins", "DESC")
            .limit(limit)
    
            .getRawMany();

        return ranking.map(r => ({
            ...r,
            wins: Number(r.wins)
        }));
    }

    
    async startMatch(input: CreateMatch) {
        const match = new Match();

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
            relations: ["playersConnection", "playersConnection.user"] 
        });

        if (!match) {
            throw new Error("Partida não encontrada.");
        }

        match.winner = { id: input.winnerId } as User;
        match.matchTime = input.matchTimeInMinutes;

        return await this.matchRepository.save(match);
    }
}

export default new MatchService();