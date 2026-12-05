import type { Request, Response, NextFunction } from 'express';
import playgroupService, { assertEnforced } from '../services/playgroup-service.js';
import { handlePlaygroupError } from './playgroup-controller.js';

/** Prévia aberta do convite: só o nome do playgroup. */
async function preview(req: Request, res: Response, next: NextFunction) {
    try {
        assertEnforced();
        res.json(await playgroupService.previewInvite(req.params.token));
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}

/** Entrar pelo link (sessão obrigatória). */
async function accept(req: Request, res: Response, next: NextFunction) {
    try {
        assertEnforced();
        res.json(await playgroupService.acceptInvite(req.user!.id, req.params.token));
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}

export default { preview, accept };
