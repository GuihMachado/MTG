import { AppDataSource } from "../data-source.js";
import { User } from "../models/user.js";
import type { ProfileUpdate, PublicUser } from "../interfaces/profile-interface.js";

const repository = AppDataSource.getRepository(User);

/**
 * Lista para montar a mesa: id, nome e ícone. O email de todo mundo não tem
 * por que circular — quem monta a partida só precisa saber quem é quem.
 */
async function getAllUsers(): Promise<Pick<User, "id" | "name" | "avatar" | "isActive">[]> {
    return await repository.find({
        select: { id: true, name: true, avatar: true, isActive: true }
    });
}

async function getUserById(id: number): Promise<User | null> {
    return await repository.findOneBy({ id: id });
}
async function createUser(data: Partial<User>): Promise<User> {
    const user = new User();
    
    user.name = data.name!;
    user.email = data.email!;
    user.isActive = data.isActive ?? true;
    user.password = data.password!;
   
    return await repository.save(user);
}

/**
 * Atualiza o perfil do próprio usuário. Só nome, email e ícone entram: um
 * merge do body inteiro deixaria qualquer requisição mexer em isActive, id e
 * — pior — na senha, que o @BeforeInsert do modelo só faz hash na criação
 * (uma senha vinda por update seria gravada em texto puro).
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
    createUser,
    updateProfile,
    deleteUser
};

export const userRepository = repository;
