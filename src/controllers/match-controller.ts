import type { Request, Response, NextFunction } from 'express';
import matchService from '../services/match-service.js';
import type { CreateMatch, FinishMatch } from '../interfaces/match-interface.js';

async function startMatch(req: Request, res: Response, next: NextFunction) {
    try {
        const data = req.body;
        const matchId = await matchService.startMatch(data as CreateMatch);
        res.status(201).json({ matchId });
    } catch (error: any) {
        res.status(404).json({ message: error.message });
    }
}

async function finishMatch(req: Request, res: Response, next: NextFunction) {
    try {
        const data = req.body;
        await matchService.finishMatch(Number(req.params.id), data as FinishMatch);
        res.status(200).json({ message: "Partida finalizada com sucesso." });
    } catch (error: any) {
        res.status(404).json({ message: error.message });
    } 
}

async function getMatches(req: Request, res: Response, next: NextFunction) {
    try {
        const matches = await matchService.getAllMatches();
        res.json(matches);
    } catch (error: any) {
        res.status(404).json({ message: error.message });
    }
}

async function getMatchById(req: Request, res: Response, next: NextFunction) {
    try {
        const matchId = Number(req.params.id);
        const match = await matchService.getMatch(matchId);
        if (match) {
            res.json(match);
        } else {
            res.status(404).json({ message: "Match not found" });
        }
    } catch (error: any) {
        res.status(404).json({ message: error.message });
    }
}

export default {
    startMatch,
    finishMatch,
    getMatches,
    getMatchById
};