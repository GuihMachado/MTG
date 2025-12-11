import { AppDataSource } from "../data-source.js";
import type { CreateMatch, FinishMatch } from "../interfaces/match-interface.js";
import { MatchPlayer } from "../models/match-player.js";
import { Match } from "../models/match.js";
import type { User } from "../models/user.js";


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