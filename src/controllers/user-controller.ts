import type { Request, Response, NextFunction } from 'express';
import userRepository from '../repositories/user-repository.js';
import type { ProfileUpdate } from '../interfaces/profile-interface.js';
import { isPlaygroupsEnforced } from '../config/playgroups.js';
import { handlePlaygroupError } from './playgroup-controller.js';

/** Data URL de imagem, com teto de tamanho: ~1 MB de base64. */
const AVATAR_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const AVATAR_MAX_CHARS = 1_400_000;

async function getUsers(req: Request, res: Response, next: NextFunction) {
    const users = await userRepository.getAllUsers(req.playgroup?.id);
    res.json(users);
}

async function getUser(req: Request, res: Response, next: NextFunction) {
    const id = Number(req.params.id);

    // Com a chave ligada, só a própria conta ou quem divide playgroup — o
    // resto responde como conta inexistente.
    if (isPlaygroupsEnforced() && (!Number.isInteger(id) || !(await userRepository.sharesPlaygroup(req.user!.id, id)))) {
        res.status(404).json({ message: "User not found" });
        return;
    }

    const user = await userRepository.getUserById(id);
    
    if (user) {
        res.json(user);
    } else {
        res.status(404).json({ message: "User not found" });
    }
}

/**
 * Perfil do próprio usuário. O id da rota tem de bater com o do token: sem
 * isso qualquer sessão válida editaria o perfil de qualquer jogador da mesa.
 */
async function updateUser(req: Request, res: Response, next: NextFunction) {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id)) {
            res.status(400).json({ message: "Usuário inválido." });
            return;
        }

        if (req.user?.id !== id) {
            res.status(403).json({ message: "Você só pode editar o seu próprio perfil." });
            return;
        }

        const body = req.body ?? {};
        const update: ProfileUpdate = {};

        if (typeof body.name === 'string') {
            update.name = body.name;
        }

        if (typeof body.email === 'string') {
            update.email = body.email;
        }

        if (body.avatar === null || body.avatar === '') {
            update.avatar = null;
        } else if (typeof body.avatar === 'string') {
            if (body.avatar.length > AVATAR_MAX_CHARS || !AVATAR_PATTERN.test(body.avatar)) {
                res.status(400).json({ message: "Imagem inválida. Use PNG, JPEG ou WebP." });
                return;
            }
            update.avatar = body.avatar;
        }

        if (Object.keys(update).length === 0) {
            res.status(400).json({ message: "Nada para atualizar." });
            return;
        }

        const updatedUser = await userRepository.updateProfile(id, update);

        if (updatedUser) {
            res.json(updatedUser);
        } else {
            res.status(404).json({ message: "Usuário não encontrado." });
        }
    } catch (error) {
        next(error);
    }
}

/**
 * Apagar conta. Com os playgroups ligados, só a própria conta: sem isso uma
 * sessão de qualquer playgroup apagaria contas de outro (RN-001). Com a chave
 * desligada o comportamento é o de antes (o front não usa esta rota).
 */
async function deleteUser(req: Request, res: Response, next: NextFunction) {
    try {
        const id = Number(req.params.id);
        if (isPlaygroupsEnforced()) {
            if (!Number.isInteger(id)) {
                res.status(400).json({ message: "Usuário inválido." });
                return;
            }
            if (req.user?.id !== id) {
                res.status(403).json({ message: "Você só pode apagar a sua própria conta." });
                return;
            }
        }
        const success = await userRepository.deleteUser(id);
        if (success) {
            res.status(204).send();
        } else {
            res.status(404).json({ message: "User not found or could not be deleted" });
        }
    } catch (error) {
        handlePlaygroupError(error, res, next);
    }
}

export default {
    getUsers,
    getUser,
    updateUser,
    deleteUser
};