import axios from 'axios';
import scryfall from './scryfall-service.js';
import sets, { type SetInfo } from './set-service.js';
import { artOf, colorIdentityOf, imageOf, priceOf, printedName, typeLineOf } from './collection-service.js';
import type { ScryfallCard } from '../interfaces/card-interface.js';
import type {
    ResolutionDto,
    ResolvedPrint,
    ResolveLine,
} from '../interfaces/collection-interface.js';

/**
 * Resolução de lista importada. A ordem das tentativas é a do handoff:
 * `nameEn` exato em lote, depois nome em português, depois `fuzzy`.
 *
 * O lote vem primeiro porque é uma requisição para até 75 linhas — cem chamadas
 * individuais estouram o limite da Scryfall no meio da importação. Só o que o
 * lote não resolve cai nas tentativas de uma linha por vez.
 *
 * Nada aqui grava: quem grava é a tela de revisão, depois de o usuário decidir.
 */

/** O catálogo é opcional de propósito: só o seletor de impressões mostra o
 *  símbolo da edição — a resolução de lista não paga essa ida ao catálogo. */
export function toPrint(card: ScryfallCard, catalog?: Map<string, SetInfo>): ResolvedPrint {
    return {
        scryfallId: card.id,
        oracleId: card.oracle_id ?? '',
        name: printedName(card),
        nameEn: card.name,
        setCode: (card.set ?? '').toUpperCase(),
        setName: card.set_name ?? '',
        collectorNumber: card.collector_number ?? '',
        language: card.lang ?? 'en',
        priceUsd: priceOf(card, false),
        priceUsdFoil: priceOf(card, true),
        artCropUrl: artOf(card),
        imageUrl: imageOf(card),
        setIconUrl: catalog ? sets.infoOf(card.set ?? '', catalog).iconUrl : null,
        typeLine: typeLineOf(card),
        colors: colorIdentityOf(card) ? colorIdentityOf(card).split('') : [],
        rarity: card.rarity ?? '',
        manaCost: card.mana_cost || card.card_faces?.[0]?.mana_cost || null,
        releasedAt: card.released_at ?? null,
        // `finishes` ausente é carta antiga no cache: assume que o foil existe,
        // porque esconder o controle é pior que oferecê-lo sem preço.
        hasFoil: card.finishes ? card.finishes.some(finish => finish !== 'nonfoil') : true,
    };
}

/** Identificador do lote: com edição e número, a impressão é exata. */
function identifierFor(line: ResolveLine): Record<string, string> {
    if (line.setCode && line.collectorNumber) {
        return { set: line.setCode.toLowerCase(), collector_number: String(line.collectorNumber) };
    }
    return { name: line.name };
}

function keyOf(identifier: Record<string, string>): string {
    return identifier.name
        ? `name:${identifier.name.toLowerCase()}`
        : `print:${identifier.set}/${identifier.collector_number}`;
}

/** Casa a resposta do lote com a linha que a pediu. */
function matchKeys(card: ScryfallCard): string[] {
    return [
        `name:${card.name.toLowerCase()}`,
        `print:${(card.set ?? '').toLowerCase()}/${card.collector_number ?? ''}`,
    ];
}

async function resolveLines(lines: ResolveLine[]): Promise<ResolutionDto[]> {
    const identifiers = lines.map(identifierFor);
    const unique = new Map<string, Record<string, string>>();
    for (const identifier of identifiers) unique.set(keyOf(identifier), identifier);

    const { data } = await scryfall.cardCollection([...unique.values()]);

    const byKey = new Map<string, ScryfallCard>();
    for (const card of data) {
        for (const key of matchKeys(card)) {
            if (!byKey.has(key)) byKey.set(key, card);
        }
    }

    const results: ResolutionDto[] = [];

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const exact = byKey.get(keyOf(identifiers[i]!));

        if (exact) {
            results.push({
                ...line,
                status: 'ready',
                reason: '',
                match: toPrint(await preferPrinting(exact, line)),
                alternatives: [],
            });
            continue;
        }

        results.push(await resolveOne(line));
    }

    return results;
}

/**
 * A linha pediu uma edição que o lote não achou pelo número? Ainda vale tentar
 * a mesma carta naquela edição — número de colecionador é o campo que mais vem
 * errado nas listas exportadas.
 */
async function preferPrinting(card: ScryfallCard, line: ResolveLine): Promise<ScryfallCard> {
    const wanted = line.setCode?.toLowerCase();
    if (!wanted || (card.set ?? '').toLowerCase() === wanted) return card;

    const found = await scryfall.search(`!"${card.name}" set:${wanted}`, { unique: 'prints' });
    return found[0] ?? card;
}

/**
 * Linha por linha, quando o lote não resolveu. Cada estratégia devolve uma
 * pendência com o motivo escrito: a tela mostra o texto original e o palpite,
 * e quem decide é o usuário.
 */
async function resolveOne(line: ResolveLine): Promise<ResolutionDto> {
    // 1. Nome em português impresso.
    const printedPt = await scryfall.search(`lang:pt "${line.name}"`, { unique: 'cards' });
    const ptMatch = printedPt.find(
        card => normalize(card.printed_name ?? '') === normalize(line.name),
    );

    if (ptMatch) {
        return {
            ...line,
            status: 'ambiguous',
            reason: 'nome em português',
            match: toPrint(ptMatch),
            alternatives: [],
        };
    }

    // 2. Apelido, abreviação, erro de digitação.
    const fuzzy = await scryfall.namedFuzzy(line.name);

    if (fuzzy) {
        // Cada palavra do texto vira condição: `name:cyc name:rift` acha
        // "Cyclonic Rift" e mais nada, que é a resposta honesta.
        const others = await scryfall.search(`name:${sanitizeQuery(line.name)}`, { unique: 'cards' });
        return {
            ...line,
            status: 'ambiguous',
            reason: 'apelido',
            match: toPrint(fuzzy),
            alternatives: others
                .filter(card => card.id !== fuzzy.id)
                .slice(0, 4)
                // Sem point-free: o índice do map entraria como catálogo.
                .map(card => toPrint(card)),
        };
    }

    // 3. Nem palpite: a linha fica de fora, mas com sugestão quando existe.
    const suggestion = await autocomplete(line.name);

    return {
        ...line,
        status: 'notfound',
        reason: suggestion ? `talvez "${suggestion}"?` : 'não encontrada',
        match: null,
        alternatives: [],
    };
}

function normalize(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
}

/** A sintaxe da Scryfall usa esses caracteres como operador; texto de lista não. */
function sanitizeQuery(value: string): string {
    return value.replace(/[!"()/:<>=]/g, ' ').trim();
}

/** O "talvez" da pendência sem palpite. */
async function autocomplete(name: string): Promise<string | null> {
    try {
        const response = await axios.get('https://api.scryfall.com/cards/autocomplete', {
            params: { q: name },
            timeout: 10000,
            headers: { 'User-Agent': 'MTGTrack/1.0', Accept: 'application/json' },
        });
        return (response.data?.data?.[0] as string) ?? null;
    } catch {
        return null;
    }
}

/**
 * Impressões de uma carta para o seletor de edição, com preço em cada uma.
 *
 * Por padrão só inglês e português — são os dois idiomas da mesa, e a lista
 * completa de uma carta muito reimpressa passa de 400 linhas. O terceiro
 * segmento do controle de idioma ("Outro") pede `allLanguages`, e aí a lista
 * inteira aparece com o idioma visível em cada impressão.
 */
async function printsOf(name: string, allLanguages = false): Promise<ResolvedPrint[]> {
    const english = await scryfall.namedFuzzy(name);
    if (!english) throw new Error("Carta não encontrada no Scryfall.");

    const languageFilter = allLanguages ? '' : ' (lang:en or lang:pt)';
    const [prints, catalog] = await Promise.all([
        scryfall.search(
            `!"${english.name}" include:extras include:multilingual${languageFilter}`,
            { unique: 'prints', order: 'released' },
        ),
        // O símbolo da edição vem do catálogo em cache — o seletor mostra o
        // ícone ao lado da sigla, e a sigla sozinha não diz nada a quem escolhe.
        sets.catalogOf(),
    ]);

    return (prints.length ? prints : [english]).map(card => toPrint(card, catalog));
}

// ─── Import por link ────────────────────────────────────────────────────────
// A requisição sai do servidor, não do navegador: as fontes não mandam CORS e
// algumas limitam por IP. E o resultado volta como TEXTO, na mesma gramática do
// campo de colar — assim a lista buscada aparece na tela, revisável, em vez de
// virar um deck que ninguém viu.

export type ImportSource = 'moxfield' | 'archidekt' | 'deckstats' | 'tappedout' | null;

export function detectSource(url: string): ImportSource {
    const value = url.toLowerCase();
    if (value.includes('moxfield.com')) return 'moxfield';
    if (value.includes('archidekt.com')) return 'archidekt';
    if (value.includes('deckstats.net')) return 'deckstats';
    if (value.includes('tappedout.net')) return 'tappedout';
    return null;
}

const MOXFIELD_MESSAGE =
    "O Moxfield restringiu o acesso de outros aplicativos à API dele. Abra o deck, use Export e cole a lista em texto aqui.";

interface FetchedDeck {
    source: Exclude<ImportSource, null>;
    deckName: string | null;
    text: string;
}

async function fetchFromUrl(rawUrl: string): Promise<FetchedDeck> {
    const url = (rawUrl ?? '').trim();
    const source = detectSource(url);

    if (!source) {
        throw new Error("Não conheço esse site. Cole a lista em texto que eu leio.");
    }

    if (source === 'moxfield') {
        throw new Error(MOXFIELD_MESSAGE);
    }

    if (source === 'archidekt') return fetchArchidekt(url);
    if (source === 'deckstats') return fetchText(url, 'deckstats', { export_txt: '1' });
    return fetchText(url, 'tappedout', { fmt: 'txt' });
}

interface ArchidektCard {
    quantity: number;
    modifier?: string | null;
    categories?: string[] | null;
    card?: {
        collectorNumber?: string;
        edition?: { editioncode?: string };
        oracleCard?: { name?: string };
    };
}

/**
 * O Archidekt tem API pública de deck em JSON e devolve edição, número e
 * acabamento de cada carta — a lista sai exata, sem depender de casamento por
 * nome depois.
 */
async function fetchArchidekt(url: string): Promise<FetchedDeck> {
    const id = url.match(/decks\/(\d+)/)?.[1];
    if (!id) throw new Error("Não achei o id do deck nesse link do Archidekt.");

    const response = await axios.get(`https://archidekt.com/api/decks/${id}/`, {
        timeout: 15000,
        headers: { 'User-Agent': 'MTGTrack/1.0', Accept: 'application/json' },
    });

    const cards = (response.data?.cards ?? []) as ArchidektCard[];
    const lines: string[] = [];
    let currentSection = '';

    for (const entry of cards) {
        const name = entry.card?.oracleCard?.name;
        if (!name) continue;

        const section = sectionOf(entry.categories);
        if (section !== currentSection) {
            currentSection = section;
            if (section) lines.push(`${section}:`);
        }

        const set = entry.card?.edition?.editioncode?.toUpperCase();
        const number = entry.card?.collectorNumber;
        const foil = (entry.modifier ?? '').toLowerCase() === 'foil';

        lines.push(
            [`${entry.quantity} ${name}`, set ? `(${set})` : '', number ?? '', foil ? '*F*' : '']
                .filter(Boolean)
                .join(' '),
        );
    }

    if (lines.length === 0) throw new Error("Esse deck do Archidekt veio vazio.");

    return { source: 'archidekt', deckName: response.data?.name ?? null, text: lines.join('\n') };
}

/** Só duas categorias mudam o destino da carta; o resto é organização do autor. */
function sectionOf(categories: string[] | null | undefined): string {
    const list = (categories ?? []).map(category => category.toLowerCase());
    if (list.includes('commander')) return 'Commander';
    if (list.includes('sideboard')) return 'Sideboard';
    if (list.includes('maybeboard')) return 'Maybeboard';
    return '';
}

/** Deckstats e TappedOut exportam a lista em texto por URL. */
async function fetchText(
    url: string,
    source: 'deckstats' | 'tappedout',
    params: Record<string, string>,
): Promise<FetchedDeck> {
    const target = new URL(url.startsWith('http') ? url : `https://${url}`);
    for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);

    const response = await axios.get(target.toString(), {
        timeout: 15000,
        responseType: 'text',
        headers: { 'User-Agent': 'MTGTrack/1.0', Accept: 'text/plain,*/*' },
    });

    const text = String(response.data ?? '').trim();

    // Resposta em HTML é a página, não a exportação: o link estava errado ou o
    // deck é privado. Prometer que leu seria pior que dizer que não leu.
    if (!text || text.startsWith('<')) {
        throw new Error("Esse link não devolveu a lista em texto. Abra o deck, exporte e cole aqui.");
    }

    return { source, deckName: null, text };
}

export default { resolveLines, printsOf, fetchFromUrl, detectSource };
