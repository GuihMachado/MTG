import type { Request, Response, NextFunction } from 'express';
import playgroupService, { assertEnforced } from '../services/playgroup-service.js';
import { PlaygroupError } from '../services/playgroup-error.js';
import { isPlaygroupsEnforced } from '../config/playgroups.js';

/** PlaygroupError vira o status e o code dele; o resto segue para o handler global. */
export function handlePlaygroupError(error: unknown, res: Response, next: NextFunction) {
    if (error instanceof PlaygroupError) {
        res.status(error.status).json({ message: error.message, code: error.code });
        return;
    }
    next(error);
}

async function list(req: Request, res: Response, next: NextFunction) {
    try {
        // Chave desligada: o front descobre por aqui e segue como sempre.
        if (!isPlaygroupsEnforced()) {
            res.json({ enforced: false, playgroups: [] });
            return;
        }
        res.json({ enforced: true, playgroups: await playgroupService.listFor(req.user!.id) });
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}

async function create(req: Request, res: Response, next: NextFunction) {
    try {
        assertEnforced();
        res.status(201).json(await playgroupService.create(req.user!.id, req.body?.name));
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}

async function detail(req: Request, res: Response, next: NextFunction) {
    try {
        assertEnforced();
        res.json(await playgroupService.detail(req.user!.id, req.params.id));
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}

async function rename(req: Request, res: Response, next: NextFunction) {
    try {
        assertEnforced();
        res.json(await playgroupService.rename(req.user!.id, req.params.id, req.body?.name));
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}

export default { list, create, detail, rename };
