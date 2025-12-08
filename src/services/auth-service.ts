import { userRepository } from "../repositories/user-repository.js";
import repoFunctions from "../repositories/user-repository.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "default_secret";

interface LoginResponse {
    token: string;
    user: {
        id: number;
        name: string;
        email: string;
    };
}

async function register(name: string, email: string, pass: string) {
    const existingUser = await userRepository.findOneBy({ email: email });
    
    if (existingUser) {
        throw new Error("Este email já está cadastrado.");
    }

    // 2. Criar o usuário
    // Passamos a senha pura. O @BeforeInsert no seu Model User vai criptografar ela.
    const newUser = await repoFunctions.createUser({
        name,
        email,
        password: pass,
        isActive: true
    });

    // 3. Retornar sem a senha (segurança)
    const { password, ...userResponse } = newUser;
    return userResponse;
}

async function login(email: string, pass: string): Promise<LoginResponse> {
    // 1. Buscar usuário pelo email
    const user = await userRepository.findOneBy({ email: email });

    // Segurança: Mensagem genérica para não revelar se o email existe ou não
    if (!user) {
        throw new Error("Email ou senha inválidos.");
    }

    if (!user.isActive) {
        throw new Error("Usuário inativo.");
    }

    // 2. Comparar a senha enviada com o Hash do banco
    // pass = "123456", user.password = "$2a$10$..."
    const isPasswordValid = await bcrypt.compare(pass, user.password);

    if (!isPasswordValid) {
        throw new Error("Email ou senha inválidos.");
    }

    // 3. Gerar o Token JWT
    const token = jwt.sign(
        { id: user.id }, // Payload (o que vai dentro do token)
        JWT_SECRET,      // Chave de assinatura
        { expiresIn: '8h' } // Tempo de expiração
    );

    // Retorna token e dados básicos do usuário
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