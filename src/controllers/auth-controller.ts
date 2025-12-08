import type { Request, Response, NextFunction } from 'express';
import authService from '../services/auth-service.js';

interface RegisterRequest {
    name: string;
    email: string;
    password: string;
}

async function register(req: Request, res: Response, next: NextFunction) {
    try {
        const newUser : RegisterRequest = req.body;
        const result = await authService.register(newUser.name, newUser.email, newUser.password);
        res.status(201).json(result);
    } catch (error) {
        next(error);
    }
}

async function login(req: Request, res: Response, next: NextFunction) {
    const userCredentials = req.body;
    try {
        const result = await authService.login(userCredentials.email, userCredentials.password);
        res.json(result);
    } catch (error) {
        next(error);
    }
}

export default {
    register, 
    login
};