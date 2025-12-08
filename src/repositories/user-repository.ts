import { AppDataSource } from "../data-source.js";
import { User } from "../models/user.js";

const userRepository = AppDataSource.getRepository(User);

async function getAllUsers(): Promise<User[]> {
    return await userRepository.find();
}

async function getUserById(id: number): Promise<User | null> {
    return await userRepository.findOneBy({ id: id });
}
async function createUser(data: Partial<User>): Promise<User> {
    const user = new User();
    
    user.name = data.name!;
    user.email = data.email!;
    user.isActive = data.isActive ?? true;
   
    return await userRepository.save(user);
}

async function updateUser(id: number, data: Partial<User>): Promise<User | null> {
    const userExisting = await userRepository.findOneBy({ id: id });
    if (!userExisting) {
        return null;
    }

    userRepository.merge(userExisting, data);

    return await userRepository.save(userExisting);
}

async function deleteUser(id: number): Promise<boolean> {
    const userExisting = await userRepository.findOneBy({ id: id });
    if (!userExisting) {
        return false;
    }
    await userRepository.remove(userExisting);
    return true;
}

export default {
    getAllUsers,
    getUserById,
    createUser,
    updateUser,
    deleteUser
};