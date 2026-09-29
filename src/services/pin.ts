import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";

export const PIN_LENGTH = 6;

/** PIN temporário do email vale um dia: dá tempo de a pessoa ver a caixa de entrada. */
export const TEMP_PIN_TTL_MS = 24 * 60 * 60 * 1000;

/** Um reenvio por conta a cada 2 min — o limite por IP não segura quem troca de rede. */
export const RESEND_COOLDOWN_MS = 2 * 60 * 1000;

/** 6 dígitos são só 1 milhão de combinações: 5 erros travam a conta por 15 min. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60 * 1000;

const BCRYPT_ROUNDS = 10;

/** PIN aleatório com zeros à esquerda ("004271"), via gerador criptográfico. */
export function generatePin(): string {
    return String(randomInt(0, 10 ** PIN_LENGTH)).padStart(PIN_LENGTH, "0");
}

export function isValidPin(pin: unknown): pin is string {
    return typeof pin === "string" && /^\d{6}$/.test(pin);
}

/**
 * PIN que qualquer um chuta primeiro: todos os dígitos iguais ("000000") ou
 * uma sequência de passo 1 ("123456", "654321"). O gerador aleatório pode
 * sortear um destes — a regra vale só para o PIN que a pessoa escolhe.
 */
export function isWeakPin(pin: string): boolean {
    const digits = [...pin].map(Number);
    const steps = digits.slice(1).map((digit, i) => digit - digits[i]!);
    return steps.every(step => step === 0) || steps.every(step => step === 1) || steps.every(step => step === -1);
}

export function hashPin(pin: string): Promise<string> {
    return bcrypt.hash(pin, BCRYPT_ROUNDS);
}

export function matchesPin(pin: string, hash: string | null | undefined): Promise<boolean> {
    return hash ? bcrypt.compare(pin, hash) : Promise.resolve(false);
}
