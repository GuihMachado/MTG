import type { Request, Response, NextFunction } from 'express';
import userRepository from '../repositories/user-repository.js';

async function getUsers(req: Request, res: Response, next: NextFunction) {
    const users = await userRepository.getAllUsers();
    res.json(users);
}

async function getUser(req: Request, res: Response, next: NextFunction) {
    const id = Number(req.params.id);
    const user = await userRepository.getUserById(id);
    
    if (user) {
        res.json(user);
    } else {
        res.status(404).json({ message: "User not found" });
    }
}

async function createUser(req: Request, res: Response, next: NextFunction) {
    try {
        const newUser = await userRepository.createUser(req.body);
        res.status(201).json(newUser);
    } catch (error) {
        next(error);
    }
}

async function updateUser(req: Request, res: Response, next: NextFunction) {
    const id = Number(req.params.id);
    const updatedUser = await userRepository.updateUser(id, req.body);
    if (updatedUser) {
        res.json(updatedUser);
    } else {
        res.status(404).json({ message: "User not found or could not be updated" });
    }
}

async function deleteUser(req: Request, res: Response, next: NextFunction) {
    const id = Number(req.params.id);
    const success = await userRepository.deleteUser(id);
    if (success) {
        res.status(204).send();
    } else {
        res.status(404).json({ message: "User not found or could not be deleted" });
    }
}

export default {
    getUsers,
    getUser,
    createUser,
    updateUser,
    deleteUser
};