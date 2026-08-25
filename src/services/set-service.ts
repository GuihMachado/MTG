import scryfall from './scryfall-service.js';
import type { ScryfallCard, ScryfallSet } from '../interfaces/card-interface.js';

/**
 * Edições e famílias de edição.
 *
 * O que a Scryfall chama de edição é o código de três letras; o que o usuário
 * chama de coleção é a família inteira — "The Hobbit" é `hob` (o set) + `hoc`
 * (o Eternal) + `thob` (os tokens). Toda a tela de coleção fala em família, e
 * é aqui que o parentesco vira dado.
 *
 * Nada disso vai para o banco: a entrada já guarda `setCode`, e o resto se
 * deriva deste catálogo em cache. Sem coluna nova, sem migração, sem backfill.
 */

const CATALOG_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Token, série de arte, front card e minigame não são cartas que se colecione:
 * inflariam o denominador com coisa que ninguém procura fechar. Ficam de fora
 * da conta — mas continuam aparecendo na coleção de quem registrou uma.
 */
const UNCOUNTABLE_TYPES = new Set(['token', 'memorabilia', 'minigame']);

export interface SetInfo {
    /** Sempre minúsculo, como a Scryfall publica. */
    code: string;
    name: string;
    /** Raiz da família: o próprio código quando a edição não tem mãe. */
    familyCode: string;
    setType: string;
    iconUrl: string | null;
    releasedAt: string | null;
    /** Entra na conta de "fechar a coleção"? */
    countable: boolean;
}

interface Catalog {
    at: number;
    byCode: Map<string, SetInfo>;
}

let catalog: Catalog | null = null;
let loading: Promise<Catalog> | null = null;

/** Denominador por família: uma busca na Scryfall, guardada pelo processo. */
const uniqueCounts = new Map<string, number | null>();

/** Lista de cartas por família — cara de buscar, então poucas e por último uso. */
const cardsByFamily = new Map<string, ScryfallCard[]>();
const CARD_CACHE_LIMIT = 8;

async function build(): Promise<Catalog> {
    const raw = await scryfall.sets();
    const parents = new Map<string, string | undefined>();
    const byCode = new Map<string, SetInfo>();

    for (const set of raw) {
        parents.set(set.code, set.parent_set_code);
    }

    for (const set of raw) {
        byCode.set(set.code, {
            code: set.code,
            name: set.name,
            familyCode: rootOf(set, parents),
            setType: set.set_type,
            iconUrl: set.icon_svg_uri ?? null,
            releasedAt: set.released_at ?? null,
            countable: !UNCOUNTABLE_TYPES.has(set.set_type),
        });
    }

    return { at: Date.now(), byCode };
}

/**
 * Sobe até a cabeça da família. O parentesco tem dois níveis em alguns casos
 * (`fmsc` → `msc` → `msh`), e o teto de saltos existe só para um ciclo no dado
 * da API não travar o servidor.
 */
function rootOf(set: ScryfallSet, parents: Map<string, string | undefined>): string {
    let code = set.code;
    let parent = set.parent_set_code;

    for (let hops = 0; parent && hops < 5; hops++) {
        code = parent;
        parent = parents.get(parent);
    }

    return code;
}

/**
 * O catálogo, com uma requisição por dia. Chamadas simultâneas dividem a mesma
 * promessa — o primeiro acesso do dia costuma vir de várias telas ao mesmo
 * tempo, e uma delas basta.
 */
export async function catalogOf(): Promise<Map<string, SetInfo>> {
    if (catalog && Date.now() - catalog.at < CATALOG_TTL_MS) return catalog.byCode;
    if (loading) return (await loading).byCode;

    loading = build()
        .then(built => {
            catalog = built;
            return built;
        })
        .finally(() => {
            loading = null;
        });

    try {
        return (await loading).byCode;
    } catch {
        // Scryfall fora do ar não pode derrubar a coleção: sem catálogo, cada
        // edição é uma família de uma edição só.
        return catalog?.byCode ?? new Map();
    }
}

/** O que se sabe de um código de edição — inclusive de um que não está no catálogo. */
export function infoOf(code: string, byCode: Map<string, SetInfo>, fallbackName = ''): SetInfo {
    const key = (code ?? '').toLowerCase();
    const known = byCode.get(key);
    if (known) return known;

    return {
        code: key,
        name: fallbackName || key.toUpperCase(),
        familyCode: key,
        setType: 'unknown',
        iconUrl: null,
        releasedAt: null,
        countable: true,
    };
}

/** As edições contáveis de uma família, o próprio código incluído. */
export function membersOf(familyCode: string, byCode: Map<string, SetInfo>): SetInfo[] {
    const key = familyCode.toLowerCase();
    const members = [...byCode.values()]
        .filter(set => set.familyCode === key && set.countable)
        // A edição-mãe primeiro: é o nome que a família carrega. O resto sai
        // por código, para a ordem não depender de como a Scryfall devolveu.
        .sort((a, b) => {
            if (a.code === key) return -1;
            if (b.code === key) return 1;
            return a.code.localeCompare(b.code);
        });

    if (members.length > 0) return members;

    // Família que o catálogo não conhece: ela é ela mesma.
    return [infoOf(key, byCode)];
}

/**
 * Quantas cartas distintas a família tem — o denominador de "34 de 310".
 *
 * `e:hob or e:hoc` em vez de contar impressões: 321 impressões de The Hobbit
 * são 193 cartas, e é o segundo número que alguém reconhece como "a coleção".
 */
export async function uniqueCountOf(
    familyCode: string,
    byCode: Map<string, SetInfo>,
): Promise<number | null> {
    const key = familyCode.toLowerCase();
    if (uniqueCounts.has(key)) return uniqueCounts.get(key) ?? null;

    const query = membersOf(key, byCode)
        .map(set => `e:${set.code}`)
        .join(' or ');

    const total = await scryfall.searchCount(query);
    uniqueCounts.set(key, total);
    return total;
}

/**
 * Todas as cartas da família, na ordem em que estão no fichário: edição por
 * edição, número de coleção crescente.
 */
export async function cardsOf(
    familyCode: string,
    byCode: Map<string, SetInfo>,
): Promise<ScryfallCard[]> {
    const key = familyCode.toLowerCase();
    const cached = cardsByFamily.get(key);

    if (cached) {
        // Reinsere para o mais usado não ser o próximo a sair.
        cardsByFamily.delete(key);
        cardsByFamily.set(key, cached);
        return cached;
    }

    const query = membersOf(key, byCode)
        .map(set => `e:${set.code}`)
        .join(' or ');

    const cards = await scryfall.searchAll(query, { unique: 'cards', order: 'set' });

    cardsByFamily.set(key, cards);
    if (cardsByFamily.size > CARD_CACHE_LIMIT) {
        const oldest = cardsByFamily.keys().next().value;
        if (oldest) cardsByFamily.delete(oldest);
    }

    return cards;
}

export default { catalogOf, infoOf, membersOf, uniqueCountOf, cardsOf };
