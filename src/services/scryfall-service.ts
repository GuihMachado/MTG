import axios from 'axios';
import type { ScryfallCard } from '../interfaces/card-interface.js';

const SCRYFALL_API = "https://api.scryfall.com";

/**
 * A Scryfall pede identificação e no máximo 10 requisições por segundo. Um
 * intervalo mínimo entre chamadas é mais barato que tratar 429: a importação de
 * uma lista de 100 linhas faz várias buscas em sequência, e sem freio ela
 * estoura o limite no meio e volta metade resolvida.
 */
const MIN_INTERVAL_MS = 110;
let lastCall = 0;

async function polite(): Promise<void> {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastCall);
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastCall = Date.now();
}

const client = axios.create({
    baseURL: SCRYFALL_API,
    timeout: 15000,
    headers: {
        // A documentação da Scryfall pede User-Agent próprio; sem ele a API
        // responde, mas o tráfego entra no balde do "cliente desconhecido".
        'User-Agent': 'MTGTrack/1.0 (https://github.com/GuihMachado)',
        Accept: 'application/json',
    },
});

/** Uma impressão específica, pelo id da Scryfall (o id é por idioma). */
export async function cardById(id: string): Promise<ScryfallCard> {
    await polite();
    const response = await client.get(`/cards/${encodeURIComponent(id)}`);
    return response.data as ScryfallCard;
}

/**
 * Até 75 identificadores por requisição — é o teto do endpoint. Devolve o que
 * achou e o que não achou, sem lançar: linha não resolvida é resultado
 * esperado numa importação, não erro.
 */
export async function cardCollection(
    identifiers: Record<string, string>[],
): Promise<{ data: ScryfallCard[]; notFound: Record<string, string>[] }> {
    const found: ScryfallCard[] = [];
    const notFound: Record<string, string>[] = [];

    for (let i = 0; i < identifiers.length; i += 75) {
        const chunk = identifiers.slice(i, i + 75);
        await polite();
        try {
            const response = await client.post('/cards/collection', { identifiers: chunk });
            found.push(...((response.data?.data ?? []) as ScryfallCard[]));
            notFound.push(...((response.data?.not_found ?? []) as Record<string, string>[]));
        } catch {
            // Lote inteiro perdido: devolve as linhas dele como não encontradas
            // para o fluxo seguir pelas outras estratégias.
            notFound.push(...chunk);
        }
    }

    return { data: found, notFound };
}

/** Busca por sintaxe da Scryfall. Devolve lista vazia no 404 (nada casou). */
export async function search(
    query: string,
    params: Record<string, string> = {},
): Promise<ScryfallCard[]> {
    await polite();
    try {
        const response = await client.get('/cards/search', { params: { q: query, ...params } });
        return (response.data?.data ?? []) as ScryfallCard[];
    } catch {
        return [];
    }
}

/** Nome aproximado — é o que resolve apelido ("Cyc Rift" → "Cyclonic Rift"). */
export async function namedFuzzy(name: string): Promise<ScryfallCard | null> {
    await polite();
    try {
        const response = await client.get('/cards/named', { params: { fuzzy: name } });
        return response.data as ScryfallCard;
    } catch {
        return null;
    }
}

/** Todas as impressões de uma carta, em todos os idiomas. */
export async function printsOf(englishName: string): Promise<ScryfallCard[]> {
    return search(`!"${englishName}" include:extras`, { unique: 'prints', order: 'released' });
}

export default { cardById, cardCollection, search, namedFuzzy, printsOf };
