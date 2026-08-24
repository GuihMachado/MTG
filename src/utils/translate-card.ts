import * as deepl from 'deepl-node';

// O Translator exige uma chave não-vazia já no construtor, então a criação
// fica adiada para o primeiro uso: sem DEEPL_API_KEY o servidor sobe normal
// e só a tradução fica indisponível. (Ler a env aqui em cima também quebraria:
// o dotenv roda depois que os módulos carregam.)
let translator: deepl.Translator | null = null;

function getTranslator(): deepl.Translator {
    if (!translator) {
        const authKey = process.env.DEEPL_API_KEY;
        if (!authKey) {
            throw new Error("Tradução indisponível: DEEPL_API_KEY não configurada.");
        }
        translator = new deepl.Translator(authKey);
    }
    return translator;
}

/**
 * Traduz várias linhas em uma só chamada. O DeepL aceita um array de textos e
 * devolve na mesma ordem, então a tela de carta paga uma requisição por carta
 * — e cada linha de regra chega traduzida separada, sem o refluxo que aconteceria
 * se o bloco inteiro fosse num único texto.
 */
export async function translateLines(lines: string[]): Promise<string[]> {
    if (lines.length === 0) return [];

    const glossary = requireGlossary();

    try {
        const result = await getTranslator().translateText(lines, 'en', 'pt-BR', {
            glossary,
            tagHandling: 'html'
        });

        const list = result instanceof Array ? result : [result];
        return list.map(item => item.text);
    } catch (error) {
        console.error("Falha na tradução DeepL:", error);
        throw error;
    }
}

/** O glossário carrega os termos de Magic; sem ele a tradução sai errada. */
function requireGlossary(): string {
    const glossaryId = process.env.DEEPL_GLOSSARY_ID || "";

    if (!glossaryId) {
        throw new Error("Glossary ID não configurado! Rode o script de setup primeiro.");
    }

    return glossaryId;
}
