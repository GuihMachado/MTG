import { userRepository } from "../repositories/user-repository.js";
import repoFunctions from "../repositories/user-repository.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Login } from "../interfaces/login-interface.js";

const JWT_SECRET = process.env.JWT_SECRET || "default_secret";

async function register(name: string, email: string, pass: string) {
    const existingUser = await userRepository.findOneBy({ email: email });
    
    if (existingUser) {
        throw new Error("Este email já está cadastrado.");
    }

    const newUser = await repoFunctions.createUser({
        name,
        email,
        password: pass,
        isActive: true
    });

    const { password, ...userResponse } = newUser;
    return userResponse;
}

async function login(email: string, pass: string): Promise<Login> {
    const user = await userRepository.findOneBy({ email: email });
    if (!user) {
        throw new Error("Email ou senha inválidos.");
    }

    if (!user.isActive) {
        throw new Error("Usuário inativo.");
    }

    const isPasswordValid = await bcrypt.compare(pass, user.password);

    if (!isPasswordValid) {
        throw new Error("Email ou senha inválidos.");
    }

    const token = jwt.sign(
        { id: user.id },
        JWT_SECRET, 
        { expiresIn: '8h' }
    );

    return {
        token,
        user: {
            id: user.id,
            name: user.name,
            email: user.email
        }
    };
}

export default {
    register,
    login
};