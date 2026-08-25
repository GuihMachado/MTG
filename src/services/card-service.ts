import axios from 'axios';
import type {
    CardDto,
    CardFaceDto,
    ScryfallCard,
    ScryfallCardFace,
} from '../interfaces/card-interface.js';
import { translateLines } from '../utils/translate-card.js';

const SCRYFALL_API = "https://api.scryfall.com/cards";

/**
 * Uma carta pronta para a tela de tradução: metadados da impressão, faces
 * separadas e o texto de oráculo já quebrado em linhas de regra.
 *
 * A ordem das tentativas importa. Primeiro a carta em inglês, que é a versão
 * canônica e a única que sempre existe — dela saem coleção, raridade, artista,
 * P/T e as imagens. Depois a impressão em português, se houver: ela é melhor
 * que qualquer tradução automática. Só quando não existe impressão PT-BR o
 * DeepL entra, e a resposta marca `translated: true` para a tela avisar.
 */
async function getCardByName(name: string, translate = false): Promise<CardDto> {
    const english = await fetchEnglish(name);
    const facesEn = mapFaces(english, 'en');

    const printedPt = await fetchPortuguesePrinting(english.name);

    if (printedPt) {
        const faces = mapFaces(printedPt, 'pt');
        return {
            ...meta(english, printedPt),
            // Carta de duas faces não traz printed_name na raiz: o nome em
            // português é a junção das faces, como a Scryfall monta o inglês.
            name: printedPt.printed_name ?? faces.map(face => face.name).join(' // '),
            faces,
            facesEn,
            translated: false,
            language: 'pt',
        };
    }

    // O DeepL cobra por caractere, então ele só roda quando o usuário pede o
    // português — a tela abre em inglês e a aba PT dispara a segunda chamada.
    // A impressão PT da Scryfall (acima) continua de graça e sempre preferida.
    if (!translate) {
        return {
            ...meta(english, null),
            faces: facesEn,
            facesEn,
            translated: false,
            language: 'en',
        };
    }

    try {
        return {
            ...meta(english, null),
            faces: await translateFaces(facesEn),
            facesEn,
            translated: true,
            language: 'pt',
        };
    } catch (error) {
        // Sem DeepL configurado (ou fora do ar) a carta ainda vale: devolve o
        // original e diz que é inglês, em vez de derrubar a tela inteira.
        console.error("Tradução indisponível, devolvendo a carta em inglês:", error);
        return {
            ...meta(english, null),
            faces: facesEn,
            facesEn,
            translated: false,
            language: 'en',
        };
    }
}

/** Metadados da impressão — sempre os da carta em inglês, que é a canônica. */
function meta(english: ScryfallCard, printedPt: ScryfallCard | null) {
    const images = english.image_uris ?? english.card_faces?.[0]?.image_uris;

    return {
        name: printedPt?.printed_name ?? printedPt?.name ?? english.name,
        englishName: english.name,
        imageUrl: images?.normal ?? namedImageUrl(english.name),
        artCropUrl: images?.art_crop ?? namedImageUrl(english.name, 'art_crop'),
        setCode: (english.set ?? '').toUpperCase(),
        collectorNumber: english.collector_number ?? '',
        rarity: english.rarity ?? '',
        artist: english.artist ?? english.card_faces?.[0]?.artist ?? '',
    };
}

function namedImageUrl(name: string, version = 'normal'): string {
    return `${SCRYFALL_API}/named?format=image&version=${version}&exact=${encodeURIComponent(name)}`;
}

async function fetchEnglish(name: string): Promise<ScryfallCard> {
    try {
        // fuzzy porque o nome pode vir digitado; quando vem da lista de busca,
        // o nome é exato e o fuzzy acerta igual.
        const response = await axios.get(`${SCRYFALL_API}/named`, { params: { fuzzy: name } });
        return response.data as ScryfallCard;
    } catch (error: any) {
        if (error.response?.status === 404) {
            throw new Error("Carta não encontrada no Scryfall.");
        }
        throw new Error(`Erro ao buscar carta: ${error.message}`);
    }
}

/** Impressão em português da mesma carta, ou null quando não existe. */
async function fetchPortuguesePrinting(englishName: string): Promise<ScryfallCard | null> {
    try {
        const response = await axios.get(`${SCRYFALL_API}/search`, {
            params: { q: `!"${englishName}" lang:pt`, unique: 'prints' }
        });
        return (response.data?.data?.[0] as ScryfallCard) ?? null;
    } catch {
        // 404 aqui é o caso comum: a maioria das cartas não tem impressão PT-BR.
        return null;
    }
}

/**
 * Faces da carta no idioma pedido. Carta de uma face devolve um array de um
 * elemento, para a tela não precisar de dois caminhos.
 */
function mapFaces(card: ScryfallCard, lang: 'pt' | 'en'): CardFaceDto[] {
    if (card.card_faces?.length) {
        return card.card_faces.map(face => mapFace(face, card, lang));
    }
    return [mapFace(card as ScryfallCardFace, card, lang)];
}

function mapFace(face: ScryfallCardFace, card: ScryfallCard, lang: 'pt' | 'en'): CardFaceDto {
    const printed = lang === 'pt';
    const images = face.image_uris;

    return {
        name: (printed ? face.printed_name : undefined) ?? face.name,
        typeLine: (printed ? face.printed_type_line : undefined) ?? face.type_line ?? '',
        // Custo vazio ('' na face transformada) é ausência de custo, não custo zero.
        manaCost: face.mana_cost ? face.mana_cost : null,
        oracleLines: splitOracle((printed ? face.printed_text : undefined) ?? face.oracle_text),
        power: face.power ?? null,
        toughness: face.toughness ?? null,
        colors: face.colors ?? card.colors ?? card.color_identity ?? [],
        artCropUrl: images?.art_crop ?? null,
        imageUrl: images?.normal ?? null,
    };
}

/** Uma linha por habilidade — é como a carta é lida. */
function splitOracle(text: string | undefined): string[] {
    if (!text) return [];
    return text
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 0);
}

/**
 * Traduz as faces em uma só chamada ao DeepL: type line e cada linha de regra
 * vão como itens de um array, e voltam na mesma ordem. Uma chamada por carta
 * (em vez de uma por linha) mantém a quota previsível, e traduzir linha a
 * linha preserva a quebra de habilidades — traduzir o bloco inteiro devolve o
 * texto refluído, com as linhas grudadas.
 */
async function translateFaces(faces: CardFaceDto[]): Promise<CardFaceDto[]> {
    const inputs: string[] = [];
    for (const face of faces) {
        inputs.push(face.typeLine, ...face.oracleLines);
    }

    const nonEmpty = inputs.filter(text => text.length > 0);
    if (nonEmpty.length === 0) return faces;

    const translated = await translateLines(nonEmpty);
    const byOriginal = new Map(nonEmpty.map((text, i) => [text, translated[i] ?? text]));
    const pick = (text: string) => (text ? byOriginal.get(text) ?? text : text);

    return faces.map(face => ({
        ...face,
        typeLine: pick(face.typeLine),
        oracleLines: face.oracleLines.map(pick),
    }));
}

async function getImageCard(name: string) {
    try {
        const response = await axios.get(`${SCRYFALL_API}/named`, {
            params: {
                fuzzy: name
            }
        });

        const card: ScryfallCard = response.data;
        return card.image_uris?.art_crop;

    } catch (error: any) {
        throw new Error(`Erro ao buscar imagem da carta: ${error.message}`);
    }
}

export default {
    getCardByName,
    getImageCard
};
