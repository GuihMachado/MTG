    import type { Request, Response, NextFunction } from 'express';
    import matchService, { MatchClosedConflict, commanderKey, type HistoryResult } from '../services/match-service.js';
    import type { CreateMatch, FinishMatch, TableState } from '../interfaces/match-interface.js';

    async function startMatch(req: Request, res: Response, next: NextFunction) {
        try {
            const data = req.body;
            const match = await matchService.startMatch(data as CreateMatch, req.playgroup?.id);
            res.status(201).json({ matchId: match.id });
        } catch (error: any) {
            res.status(400).json({ message: error.message });
        }
    }

    async function finishMatch(req: Request, res: Response, next: NextFunction) {
        try {
            const data = req.body;
            await matchService.finishMatch(Number(req.params.id), data as FinishMatch, req.user?.id);
            res.status(200).json({ message: "Partida finalizada com sucesso." });
        } catch (error: any) {
            if (error instanceof MatchClosedConflict) {
                res.status(400).json({ message: error.message, winnerId: error.winnerId, closedAt: error.closedAt });
                return;
            }
            res.status(400).json({ message: error.message });
        }
    }

    /** Salva a mesa (vidas, veneno, contadores, assentos) para outro celular continuar. */
    async function saveTable(req: Request, res: Response, next: NextFunction) {
        try {
            const matchId = Number(req.params.id);
            if (!Number.isInteger(matchId)) {
                res.status(400).json({ message: "Partida inválida." });
                return;
            }
            res.json(await matchService.saveTable(matchId, req.body as TableState, req.user?.id));
        } catch (error: any) {
            res.status(400).json({ message: error.message });
        }
    }

    async function getMatches(req: Request, res: Response, next: NextFunction) {
        try {
            const matches = await matchService.getAllMatches(req.playgroup?.id);
            res.json(matches);
        } catch (error: any) {
            res.status(404).json({ message: error.message });
        }
    }

    async function getMatchById(req: Request, res: Response, next: NextFunction) {
        try {
            const matchId = Number(req.params.id);
            const match = await matchService.getMatch(matchId, req.user?.id);
            if (match) {
                res.json(match);
            } else {
                res.status(404).json({ message: "Match not found" });
            }
        } catch (error: any) {
            res.status(404).json({ message: error.message });
        }
    }

    /**
     * `?limit=N` do histórico: inteiro de 1 a 50; acima de 50 vale 50; ausente
     * ou inválido (0, negativo, texto) é sem limite, a resposta de sempre.
     */
    function historyLimit(raw: unknown): number | undefined {
        if (typeof raw !== "string" || !/^\d+$/.test(raw)) return undefined;
        const value = Number(raw);
        if (value < 1) return undefined;
        return Math.min(value, 50);
    }

    /** `?offset=N` do histórico: inteiro ≥ 0; ausente ou inválido vale 0. */
    function historyOffset(raw: unknown): number {
        if (typeof raw !== "string" || !/^\d+$/.test(raw)) return 0;
        return Number(raw);
    }

    const HISTORY_RESULTS: readonly HistoryResult[] = ["wins", "losses", "fun", "open"];

    /** `?result=` do histórico, do ponto de vista de `:userId`; outro valor é ignorado. */
    function historyResult(raw: unknown): HistoryResult | undefined {
        return HISTORY_RESULTS.find(value => value === raw);
    }

    /** `?commander=` do histórico, já normalizado; vazio é ignorado. */
    function historyCommander(raw: unknown): string | undefined {
        if (typeof raw !== "string") return undefined;
        const key = commanderKey(raw);
        return key || undefined;
    }

    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    /** `?deck=` do histórico: uuid do deck no assento de `:userId`; outro valor é ignorado. */
    function historyDeck(raw: unknown): string | undefined {
        return typeof raw === "string" && UUID.test(raw) ? raw : undefined;
    }

    async function getMatchesByUserId(req: Request, res: Response, next: NextFunction) {
        try {
            const userId = Number(req.params.userId);

            if (isNaN(userId)) {
                res.status(400).json({ message: "ID de usuário inválido." });
                return;
            }

            const matches = await matchService.getMatchesByUser(userId, req.playgroup?.id, req.user?.id, {
                limit: historyLimit(req.query.limit),
                offset: historyOffset(req.query.offset),
                result: historyResult(req.query.result),
                commander: historyCommander(req.query.commander),
                deck: historyDeck(req.query.deck),
            });
            res.json(matches);
        } catch (error: any) {
            res.status(404).json({ message: error.message });
        }
    }

    async function getRecentDecks(req: Request, res: Response, next: NextFunction) {
        try {
            const userId = Number(req.params.userId);
            const limit = req.query.limit ? Number(req.query.limit) : 5; 

            if (isNaN(userId)) {
                res.status(400).json({ message: "ID de usuário inválido." });
                return;
            }

            const recentDecks = await matchService.getUserRecentDecks(userId, limit, req.playgroup?.id, req.user?.id);
            res.json(recentDecks);
        } catch (error: any) {
            res.status(404).json({ message: error.message });
        }
    }

    async function getUserStats(req: Request, res: Response, next: NextFunction) {
        try {
            const userId = Number(req.params.userId);

            if (isNaN(userId)) {
                res.status(400).json({ message: "ID de usuário inválido." });
                return;
            }

            const stats = await matchService.getUserStats(userId, req.playgroup?.id, req.user?.id);
            res.json(stats);
        } catch (error: any) {
            res.status(500).json({ message: error.message });
        }
    }

    async function getRanking(req: Request, res: Response, next: NextFunction) {
        try {
            const limit = req.query.top ? Number(req.query.top) : 10;

            const ranking = await matchService.getRanking(limit, req.playgroup?.id);
            res.json(ranking);
        } catch (error: any) {
            res.status(500).json({ message: error.message });
        }
    }

    /** Total geral do perfil: só { wins, total, winRate } da própria conta. */
    async function getTotal(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await matchService.getTotal(req.user!.id));
        } catch (error) {
            next(error);
        }
    }

    export default {
        getTotal,
        startMatch,
        finishMatch,
        saveTable,
        getMatches,
        getMatchById,
        getMatchesByUserId,
        getRecentDecks,
        getUserStats,
        getRanking
    };