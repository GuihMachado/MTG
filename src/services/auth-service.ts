import { userRepository } from "../repositories/user-repository.js";
import repoFunctions from "../repositories/user-repository.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Login } from "../interfaces/login-interface.js";
import { getJwtSecret } from "../config/jwt.js";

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
    // O hash é o único lugar que precisa dele, e a coluna é select: false.
    const user = await userRepository.findOne({
        where: { email: email },
        select: { id: true, name: true, email: true, password: true, isActive: true }
    });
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
        getJwtSecret(),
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