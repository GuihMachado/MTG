import { userRepository } from "../repositories/user-repository.js";
import jwt from "jsonwebtoken";
import type { Login, PinSetupRequired } from "../interfaces/login-interface.js";
import { getJwtSecret, SET_PIN_PURPOSE } from "../config/jwt.js";
import { sendPinEmail } from "./mail-service.js";
import {
    generatePin,
    hashPin,
    isValidPin,
    isWeakPin,
    LOCK_MS,
    matchesPin,
    MAX_FAILED_ATTEMPTS,
    RESEND_COOLDOWN_MS,
    TEMP_PIN_TTL_MS,
} from "./pin.js";

/**
 * Erro de autenticação com status HTTP de verdade. O handler global responde
 * tudo como 500; aqui o front precisa distinguir 401 (PIN errado), 409 (email
 * já cadastrado), 429 (conta travada) e 400 (PIN novo inválido).
 */
export class AuthError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message);
    }
}

const INVALID_LOGIN = "Email ou PIN inválidos.";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email: unknown): string {
    return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function sessionToken(userId: number): string {
    return jwt.sign({ id: userId }, getJwtSecret(), { expiresIn: "8h" });
}

/** Token curto que só abre o POST /auth/set-pin — o authenticate recusa. */
function setupToken(userId: number): string {
    return jwt.sign({ id: userId, purpose: SET_PIN_PURPOSE }, getJwtSecret(), { expiresIn: "15m" });
}

function minutesLeft(until: Date): number {
    return Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
}

/** Gera um PIN temporário novo, grava o hash e manda por email. */
async function issueTempPin(user: { id: number; name: string; email: string }, reason: "welcome" | "recover") {
    const pin = generatePin();
    const now = new Date();

    await userRepository.update(user.id, {
        tempPinHash: await hashPin(pin),
        tempPinExpiresAt: new Date(now.getTime() + TEMP_PIN_TTL_MS),
        tempPinSentAt: now,
    });

    await sendPinEmail(user.email, user.name, pin, reason);
}

/**
 * Cadastro só com nome e email: a conta nasce sem PIN próprio e recebe um
 * temporário por email. Não loga — o primeiro login já é com esse PIN.
 */
async function register(name: unknown, emailInput: unknown) {
    const email = normalizeEmail(emailInput);
    const trimmedName = typeof name === "string" ? name.trim() : "";

    if (trimmedName.length < 3) {
        throw new AuthError(400, "O nome deve ter pelo menos 3 letras.");
    }
    if (!EMAIL_PATTERN.test(email)) {
        throw new AuthError(400, "Email inválido.");
    }
    if (await userRepository.findOneBy({ email })) {
        throw new AuthError(409, "Este email já está cadastrado.");
    }

    const user = userRepository.create({ name: trimmedName, email, isActive: true });
    const saved = await userRepository.save(user);

    try {
        await issueTempPin(saved, "welcome");
    } catch (error) {
        // Sem o email a conta fica inacessível: desfaz para a pessoa poder
        // tentar o cadastro de novo, em vez de cair em "email já cadastrado".
        await userRepository.delete(saved.id);
        throw error;
    }

    return { message: "Conta criada. Enviamos um PIN para o seu email." };
}

/**
 * Login com o PIN próprio ou com o temporário do email. O temporário não abre
 * sessão: devolve um token de 15 min que só serve para criar o PIN próprio.
 */
async function login(emailInput: unknown, pin: unknown): Promise<Login | PinSetupRequired> {
    const email = normalizeEmail(emailInput);

    const user = await userRepository.findOne({
        where: { email },
        select: {
            id: true, name: true, email: true, isActive: true,
            pinHash: true, tempPinHash: true, tempPinExpiresAt: true,
            failedAttempts: true, lockedUntil: true,
        },
    });

    if (!user || !isValidPin(pin)) {
        throw new AuthError(401, INVALID_LOGIN);
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        throw new AuthError(429, `Muitas tentativas erradas. Tente de novo em ${minutesLeft(user.lockedUntil)} min.`);
    }

    if (!user.isActive) {
        throw new AuthError(401, "Usuário inativo.");
    }

    const ownPin = await matchesPin(pin, user.pinHash);
    const tempValid = !!user.tempPinExpiresAt && user.tempPinExpiresAt.getTime() > Date.now();
    const tempPin = !ownPin && tempValid && (await matchesPin(pin, user.tempPinHash));

    if (!ownPin && !tempPin) {
        await registerFailure(user.id, user.failedAttempts);
        throw new AuthError(401, INVALID_LOGIN);
    }

    if (user.failedAttempts > 0 || user.lockedUntil) {
        await userRepository.update(user.id, { failedAttempts: 0, lockedUntil: null });
    }

    const publicUser = { id: user.id, name: user.name, email: user.email };

    if (tempPin) {
        return { mustSetPin: true, setupToken: setupToken(user.id), user: publicUser };
    }

    return { token: sessionToken(user.id), user: publicUser };
}

/** Conta mais um erro; no limite trava a conta e zera a contagem. */
async function registerFailure(userId: number, failedAttempts: number) {
    const attempts = failedAttempts + 1;

    if (attempts >= MAX_FAILED_ATTEMPTS) {
        await userRepository.update(userId, { failedAttempts: 0, lockedUntil: new Date(Date.now() + LOCK_MS) });
        throw new AuthError(429, `Muitas tentativas erradas. Tente de novo em ${LOCK_MS / 60000} min.`);
    }

    await userRepository.update(userId, { failedAttempts: attempts });
}

/**
 * "Esqueci meu PIN". A resposta é sempre a mesma, exista a conta ou não —
 * senão a tela vira um jeito de descobrir quem tem cadastro. O PIN próprio
 * continua valendo até a pessoa criar outro.
 */
async function forgotPin(emailInput: unknown) {
    const email = normalizeEmail(emailInput);
    const answer = { message: "Se houver uma conta com esse email, enviamos um PIN para ele." };

    if (!EMAIL_PATTERN.test(email)) {
        return answer;
    }

    const user = await userRepository.findOne({
        where: { email },
        select: { id: true, name: true, email: true, isActive: true, tempPinSentAt: true },
    });

    if (!user || !user.isActive) {
        return answer;
    }

    if (user.tempPinSentAt && Date.now() - user.tempPinSentAt.getTime() < RESEND_COOLDOWN_MS) {
        return answer;
    }

    await issueTempPin(user, "recover");
    return answer;
}

function assertNewPin(pin: unknown): asserts pin is string {
    if (!isValidPin(pin)) {
        throw new AuthError(400, "O PIN precisa ter 6 números.");
    }
    if (isWeakPin(pin)) {
        throw new AuthError(400, "Esse PIN é fácil demais de adivinhar. Evite números repetidos ou em sequência.");
    }
}

/** Cria o PIN próprio (depois do temporário) e já abre a sessão. */
async function setPin(userId: number, pin: unknown): Promise<Login> {
    assertNewPin(pin);

    const user = await userRepository.findOne({
        where: { id: userId },
        select: { id: true, name: true, email: true, isActive: true },
    });

    if (!user || !user.isActive) {
        throw new AuthError(400, "Conta não encontrada.");
    }

    await userRepository.update(user.id, {
        pinHash: await hashPin(pin),
        tempPinHash: null,
        tempPinExpiresAt: null,
        failedAttempts: 0,
        lockedUntil: null,
    });

    return { token: sessionToken(user.id), user: { id: user.id, name: user.name, email: user.email } };
}

/**
 * Troca de PIN com a sessão aberta. PIN atual errado responde 400, nunca 401:
 * o front derruba a sessão em qualquer 401 enviado com token.
 */
async function changePin(userId: number, currentPin: unknown, newPin: unknown) {
    const user = await userRepository.findOne({
        where: { id: userId },
        select: { id: true, pinHash: true, failedAttempts: true, lockedUntil: true },
    });

    if (!user) {
        throw new AuthError(400, "Conta não encontrada.");
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        throw new AuthError(429, `Muitas tentativas erradas. Tente de novo em ${minutesLeft(user.lockedUntil)} min.`);
    }

    if (!isValidPin(currentPin) || !(await matchesPin(currentPin, user.pinHash))) {
        // No limite, registerFailure já lança o 429 de conta travada.
        await registerFailure(user.id, user.failedAttempts);
        throw new AuthError(400, "PIN atual incorreto.");
    }

    assertNewPin(newPin);

    await userRepository.update(user.id, {
        pinHash: await hashPin(newPin),
        failedAttempts: 0,
        lockedUntil: null,
    });

    return { message: "PIN alterado." };
}

export default {
    register,
    login,
    forgotPin,
    setPin,
    changePin,
};
