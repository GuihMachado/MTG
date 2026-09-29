import type { Request, Response, NextFunction } from 'express';
import authService, { AuthError } from '../services/auth-service.js';
import type { Register } from '../interfaces/register-interface.js';

/**
 * As rotas de auth respondem com status reais (401, 409, 429, 400) — o front
 * distingue PIN errado de conta travada. O resto segue para o handler global.
 */
function fail(error: unknown, res: Response, next: NextFunction) {
    if (error instanceof AuthError) {
        res.status(error.status).json({ message: error.message });
        return;
    }
    next(error);
}

async function register(req: Request, res: Response, next: NextFunction) {
    try {
        const body: Partial<Register> = req.body ?? {};
        res.status(201).json(await authService.register(body.name, body.email));
    } catch (error) {
        fail(error, res, next);
    }
}

async function login(req: Request, res: Response, next: NextFunction) {
    try {
        const body = req.body ?? {};
        res.json(await authService.login(body.email, body.pin));
    } catch (error) {
        fail(error, res, next);
    }
}

async function forgotPin(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await authService.forgotPin(req.body?.email));
    } catch (error) {
        fail(error, res, next);
    }
}

async function setPin(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await authService.setPin(req.user!.id, req.body?.pin));
    } catch (error) {
        fail(error, res, next);
    }
}

async function changePin(req: Request, res: Response, next: NextFunction) {
    try {
        const body = req.body ?? {};
        res.json(await authService.changePin(req.user!.id, body.currentPin, body.newPin));
    } catch (error) {
        fail(error, res, next);
    }
}

export default {
    register,
    login,
    forgotPin,
    setPin,
    changePin
};
