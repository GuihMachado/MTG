const FALLBACK_SECRET = "default_secret";

/**
 * Marca do token curto emitido no login com PIN temporário: ele só abre o
 * POST /auth/set-pin, e o `authenticate` recusa em qualquer outra rota.
 */
export const SET_PIN_PURPOSE = "set-pin";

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
