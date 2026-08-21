const FALLBACK_SECRET = "default_secret";

let alreadyWarned = false;

/**
 * Lê o segredo na hora do uso, e não no topo do arquivo: o dotenv roda depois
 * que os módulos são carregados, então guardar o valor em uma constante de
 * módulo depende da ordem dos imports para funcionar.
 */
export function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;

    if (!secret) {
        if (!alreadyWarned) {
            console.warn("⚠️  JWT_SECRET não definido no .env — usando segredo padrão. Qualquer pessoa pode forjar tokens assim.");
            alreadyWarned = true;
        }

        return FALLBACK_SECRET;
    }

    return secret;
}
