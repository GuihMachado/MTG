import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import {
    getJwtSecret,
    SESSION_RENEW_AFTER_SECONDS,
    SESSION_TOKEN_HEADER,
    SET_PIN_PURPOSE,
    signSessionToken,
} from '../config/jwt.js';

export interface TokenPayload {
    id: number;
}

declare global {
    namespace Express {
        interface Request {
            user?: TokenPayload;
            /** Playgroup ativo, posto pelo requirePlaygroup só com a chave ligada. */
            playgroup?: { id: string; role: 'owner' | 'admin' | 'member' };
        }
    }
}

function readBearerToken(req: Request): string | null {
    const header = req.headers.authorization;

    if (!header) {
        return null;
    }

    const [scheme, token] = header.split(' ');

    if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
        return null;
    }

    return token.trim() || null;
}

/**
 * Valida o token e confere se ele é do tipo esperado: sessão (sem `purpose`)
 * ou o token curto de criar PIN. Responde sempre 401 quando não bate, para o
 * front saber que precisa mandar o usuário ao login.
 */
function guard(purpose: string | undefined) {
    return (req: Request, res: Response, next: NextFunction) => {
        const token = readBearerToken(req);

        if (!token) {
            res.status(401).json({ message: "Faça login para continuar." });
            return;
        }

        try {
            const payload = jwt.verify(token, getJwtSecret());

            if (typeof payload === 'string' || typeof payload.id !== 'number' || payload.purpose !== purpose) {
                res.status(401).json({ message: "Sessão inválida. Faça login novamente." });
                return;
            }

            req.user = { id: payload.id };

            // Sessão deslizante: token de sessão com mais de um dia ganha um
            // substituto de 30 dias, que o front troca sem a pessoa perceber.
            // O token curto de criar PIN nunca é renovado.
            const issuedAt = typeof payload.iat === 'number' ? payload.iat : 0;
            if (purpose === undefined && Date.now() / 1000 - issuedAt >= SESSION_RENEW_AFTER_SECONDS) {
                res.setHeader(SESSION_TOKEN_HEADER, signSessionToken(payload.id));
            }

            next();
        } catch (error) {
            const expired = error instanceof jwt.TokenExpiredError;

            res.status(401).json({
                message: expired
                    ? "Sua sessão expirou. Faça login novamente."
                    : "Sessão inválida. Faça login novamente."
            });
        }
    };
}

/**
 * Sessão normal. Recusa o token de criar PIN: ele nasce do PIN temporário do
 * email e não pode abrir o resto da API.
 */
export const authenticate = guard(undefined);

/** Só o token curto emitido no login com PIN temporário. */
export const authenticateSetPin = guard(SET_PIN_PURPOSE);
