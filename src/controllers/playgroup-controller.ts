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

/** Chave conferida, depois a operação; PlaygroupError vira status + code. */
function action(run: (req: Request, res: Response) => Promise<void>) {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            assertEnforced();
            await run(req, res);
        } catch (error) {
            handlePlaygroupError(error, res, next);
        }
    };
}

/** `renewInvite` aceito no corpo (DELETE com corpo) ou na query. */
function wantsRenew(req: Request): boolean {
    return req.body?.renewInvite === true || req.query.renewInvite === 'true';
}

const renewInvite = action(async (req, res) => {
    res.json(await playgroupService.renewInvite(req.user!.id, req.params.id));
});

const setRole = action(async (req, res) => {
    res.json(await playgroupService.setRole(req.user!.id, req.params.id, req.params.userId, req.body?.role));
});

const removeMember = action(async (req, res) => {
    res.json(await playgroupService.removeMember(req.user!.id, req.params.id, req.params.userId, wantsRenew(req)));
});

const leave = action(async (req, res) => {
    await playgroupService.leave(req.user!.id, req.params.id);
    res.status(204).send();
});

const transfer = action(async (req, res) => {
    res.json(await playgroupService.transferOwnership(req.user!.id, req.params.id, req.body?.userId));
});

const remove = action(async (req, res) => {
    await playgroupService.remove(req.user!.id, req.params.id, req.body?.confirmName);
    res.status(204).send();
});

export default { list, create, detail, rename, renewInvite, setRole, removeMember, leave, transfer, remove };
