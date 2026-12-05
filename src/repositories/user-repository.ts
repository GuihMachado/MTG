import { AppDataSource } from "../data-source.js";
import { User } from "../models/user.js";
import { PlaygroupMember } from "../models/playgroup-member.js";
import type { ProfileUpdate, PublicUser } from "../interfaces/profile-interface.js";

const repository = AppDataSource.getRepository(User);

/**
 * Lista para montar a mesa: id, nome e ícone. O email de todo mundo não tem
 * por que circular — quem monta a partida só precisa saber quem é quem.
 */
async function getAllUsers(playgroupId?: string): Promise<Pick<User, "id" | "name" | "avatar" | "isActive">[]> {
    // Com playgroup, só os membros atuais dele: é a escolha de jogadores da
    // nova partida, e quem saiu não senta mais à mesa.
    if (playgroupId) {
        return await repository.createQueryBuilder("user")
            .innerJoin(PlaygroupMember, "pm", "pm.user_id = user.id AND pm.playgroup_id = :playgroupId", { playgroupId })
            .select(["user.id", "user.name", "user.avatar", "user.isActive"])
            .orderBy("user.id", "ASC")
            .getMany();
    }
    return await repository.find({
        select: { id: true, name: true, avatar: true, isActive: true }
    });
}

async function getUserById(id: number): Promise<User | null> {
    return await repository.findOneBy({ id: id });
}

/** A conta é a própria ou divide algum playgroup com quem pergunta? */
async function sharesPlaygroup(viewerId: number, userId: number): Promise<boolean> {
    if (viewerId === userId) return true;
    const [row]: { ok: number }[] = await AppDataSource.query(
        `SELECT 1 AS ok FROM playgroup_members a
           JOIN playgroup_members b ON b.playgroup_id = a.playgroup_id
          WHERE a.user_id = $1 AND b.user_id = $2 LIMIT 1`,
        [viewerId, userId],
    );
    return !!row;
}
/**
 * Atualiza o perfil do próprio usuário. Só nome, email e ícone entram: um
 * merge do body inteiro deixaria qualquer requisição mexer em isActive, id e
 * — pior — nos hashes de PIN, que só o auth-service grava.
 */
async function updateProfile(id: number, data: ProfileUpdate): Promise<PublicUser | null> {
    const user = await repository.findOneBy({ id: id });
    if (!user) {
        return null;
    }

    if (data.name !== undefined) {
        // alterarNome carrega a regra de mínimo de 3 letras.
        user.alterarNome(data.name.trim());
    }

    if (data.email !== undefined) {
        const email = data.email.trim().toLowerCase();

        if (!/^[^s@]+@[^s@]+.[^s@]+$/.test(email)) {
            throw new Error("Email inválido.");
        }

        // A coluna é unique: sem esta checagem o conflito volta como erro de
        // banco, com mensagem que não serve para mostrar na tela.
        const taken = await repository.findOneBy({ email: email });
        if (taken && taken.id !== id) {
            throw new Error("Este email já está cadastrado.");
        }

        user.email = email;
    }

    if (data.avatar !== undefined) {
        user.avatar = data.avatar;
    }

    const saved = await repository.save(user);

    return {
        id: saved.id,
        name: saved.name,
        email: saved.email,
        avatar: saved.avatar ?? null,
        isActive: saved.isActive
    };
}

async function deleteUser(id: number): Promise<boolean> {
    const userExisting = await repository.findOneBy({ id: id });
    if (!userExisting) {
        return false;
    }
    await repository.remove(userExisting);
    return true;
}

export default {
    getAllUsers,
    getUserById,
    sharesPlaygroup,
    updateProfile,
    deleteUser
};

export const userRepository = repository;
