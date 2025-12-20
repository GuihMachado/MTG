import * as deepl from 'deepl-node';

const authKey = process.env.DEEPL_API_KEY || ""; 
const glossary_id = process.env.DEEPL_GLOSSARY_ID || ""; 
const translator = new deepl.Translator(authKey);

interface TranslateResponse {
    original: string;
    translated: string;
}

export async function translateCardText(cardText: string): Promise<TranslateResponse> {
    if (!glossary_id) {
        console.error("Nao existe glossario");
        
        throw new Error("Glossary ID não configurado! Rode o script de setup primeiro.");
    }

    try {
        const result = await translator.translateText(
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