import type { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../data-source.js';
import { isPlaygroupsEnforced } from '../config/playgroups.js';
import { membershipOf } from '../services/playgroup-service.js';
import { PlaygroupError } from '../services/playgroup-error.js';
import { handlePlaygroupError } from '../controllers/playgroup-controller.js';
import type { PlaygroupRole } from '../models/playgroup-member.js';

export const PLAYGROUP_HEADER = 'x-playgroup-id';

/**
 * Playgroup ativo da chamada, para as rotas de dado de jogo (partidas,
 * ranking, Regras da Casa, escolha de jogadores e decks da mesa).
 *
 * Chave ligada: vale o `X-Playgroup-Id`; sem ele, o vínculo mais antigo da
 * conta. Playgroup alheio ou inexistente → 403 not-a-member; conta sem
 * playgroup → 409 no-playgroup. Chave desligada: passa direto, sem
 * `req.playgroup`, e os services seguem o caminho de sempre.
 *
 * Rotas de partida por id NÃO usam este middleware: conferem a filiação no
 * playgroup da própria partida (decisão partida-por-id-confere-o-proprio-playgroup).
 */
export async function requirePlaygroup(req: Request, res: Response, next: NextFunction) {
    if (!isPlaygroupsEnforced()) {
        next();
        return;
    }

    try {
        const userId = req.user!.id;
        const header = req.headers[PLAYGROUP_HEADER];
        const requested = Array.isArray(header) ? header[0] : header;

        if (requested) {
            const member = await membershipOf(userId, requested.trim());
            req.playgroup = { id: member.playgroup.id, role: member.role };
            next();
            return;
        }

        const [oldest]: { id: string; role: PlaygroupRole }[] = await AppDataSource.query(
            `SELECT playgroup_id AS id, role FROM playgroup_members
              WHERE user_id = $1 ORDER BY "joinedAt" ASC, playgroup_id ASC LIMIT 1`,
            [userId],
        );
        if (!oldest) {
            throw new PlaygroupError(409, 'no-playgroup', 'Você ainda não está em nenhum playgroup.');
        }
        req.playgroup = { id: oldest.id, role: oldest.role };
        next();
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}
