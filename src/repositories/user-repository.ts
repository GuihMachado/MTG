import { AppDataSource } from "../data-source.js";
import { User } from "../models/user.js";

const repository = AppDataSource.getRepository(User);

async function getAllUsers(): Promise<User[]> {
    return await repository.find();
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

async function updateUser(id: number, data: Partial<User>): Promise<User | null> {
    const userExisting = await repository.findOneBy({ id: id });
    if (!userExisting) {
        return null;
    }

    repository.merge(userExisting, data);

    return await repository.save(userExisting);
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
    updateUser,
    deleteUser
};

export const userRepository = repository;
