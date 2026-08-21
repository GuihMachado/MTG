import * as deepl from 'deepl-node';

interface TranslateResponse {
    original: string;
    translated: string;
}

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

export async function translateCardText(cardText: string): Promise<TranslateResponse> {
    const glossary_id = process.env.DEEPL_GLOSSARY_ID || "";

    if (!glossary_id) {
        console.error("Nao existe glossario");

        throw new Error("Glossary ID não configurado! Rode o script de setup primeiro.");
    }

    try {
        const result = await getTranslator().translateText(
            cardText,
            'en',
            'pt-BR',
            {
                glossary: glossary_id,
                tagHandling: 'html'
            }
        );

        const translatedText = result instanceof Array ? result[0].text : result.text;

        return {
            original: cardText,
            translated: translatedText
        };

    } catch (error) {
        console.error("Falha na tradução DeepL:", error);
        throw error;
    }
}
