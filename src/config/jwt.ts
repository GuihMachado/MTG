import jwt from "jsonwebtoken";

const FALLBACK_SECRET = "default_secret";

/**
 * Marca do token curto emitido no login com PIN temporário: ele só abre o
 * POST /auth/set-pin, e o `authenticate` recusa em qualquer outra rota.
 */
export const SET_PIN_PURPOSE = "set-pin";

/**
 * Sessão deslizante: o token vale 30 dias e, enquanto a pessoa usa o app, a
 * API devolve um token novo no cabeçalho `X-Session-Token` uma vez por dia
 * (`authenticate`). Quem abre o app pelo menos uma vez por mês não cai nunca —
 * o caso do PWA no celular, que com o token de 8h pedia login quase toda vez.
 */
export const SESSION_TTL = "30d";
export const SESSION_RENEW_AFTER_SECONDS = 24 * 60 * 60;
export const SESSION_TOKEN_HEADER = "X-Session-Token";

let alreadyWarned = false;

/**
 * Lê o segredo na hora do uso, e não no topo do arquivo: o dotenv roda depois
 * que os módulos são carregados, então guardar o valor em uma constante de
 * módulo depende da ordem dos imports para funcionar.
 */
export function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;

    if (!secret) {
        // Em produção um segredo padrão significa que qualquer pessoa forja
        // tokens válidos — melhor não subir do que subir aberto.
        if (process.env.NODE_ENV === "production") {
            throw new Error("JWT_SECRET não definido. Configure a variável de ambiente antes de subir em produção.");
        }

        if (!alreadyWarned) {
            console.warn("⚠️  JWT_SECRET não definido no .env — usando segredo padrão. Qualquer pessoa pode forjar tokens assim.");
            alreadyWarned = true;
        }

        return FALLBACK_SECRET;
    }

    return secret;
}

/** Token de sessão normal (sem `purpose`). */
export function signSessionToken(userId: number): string {
    return jwt.sign({ id: userId }, getJwtSecret(), { expiresIn: SESSION_TTL });
}
