import { AppDataSource } from '../data-source.js';
import { Deck } from '../models/deck.js';
import { DeckCard } from '../models/deck-card.js';
import { User } from '../models/user.js';
import { PlaygroupMember } from '../models/playgroup-member.js';
import scryfall from './scryfall-service.js';
import {
    artOf,
    keywordsOf,
    oracleTextOf,
    ownedByOracle,
    priceOf,
    splitKeywords,
} from './collection-service.js';
import type { ScryfallCard } from '../interfaces/card-interface.js';
import type {
    DeckCardDto,
    DeckDto,
    DeckOptionDto,
    DeckPayload,
    ImportItem,
    TableDecksDto,
} from '../interfaces/collection-interface.js';

const deckRepository = () => AppDataSource.getRepository(Deck);

const WUBRG = ['W', 'U', 'B', 'R', 'G'];

/**
 * Cores escolhidas no formulário, em qualquer formato que o cliente mande
 * (`['U','W']`, `"WU"`, `"W/U"`), gravadas como o deck guarda: `"WU"`, na
 * ordem WUBRG. `null` quando o cliente não mandou cores — aí vale a identidade
 * do commander.
 */
export function normalizeColors(input: unknown): string | null {
    if (input === undefined || input === null) return null;

    const raw = Array.isArray(input) ? input.join('') : typeof input === 'string' ? input : '';
    const letters = new Set(raw.toUpperCase().split(''));

    return WUBRG.filter(color => letters.has(color)).join('');
}

/** O deck guarda `"WUB"`; a partida sempre guardou `"W/U/B"`. */
export function toMatchColors(deckColors: string): string {
    return deckColorList(deckColors).join('/');
}

/**
 * Cores gravadas, em WUBRG. A Scryfall publica `color_identity` em ordem
 * alfabética (Atraxa vem "BGUW"), e decks antigos foram gravados assim: a
 * ordem importa porque a placa se tinge pela primeira cor.
 */
function deckColorList(deckColors: string): string[] {
    return (normalizeColors(deckColors) ?? '').split('').filter(Boolean);
}

/** Identidade de cor do commander, já em WUBRG. */
function commanderColors(card: ScryfallCard): string {
    return normalizeColors(card.color_identity ?? []) ?? '';
}

/** O nome que vai para `match_players.commander` — deck sem commander usa o nome. */
export function commanderSnapshot(deck: Pick<Deck, 'commanderName' | 'name'>): string {
    return (deck.commanderName || deck.name).slice(0, 120);
}

/** Commander pedido pelo formulário. Id que a Scryfall não conhece é erro, não silêncio. */
async function fetchCommander(scryfallId: string | undefined): Promise<ScryfallCard | null> {
    if (!scryfallId) return null;

    try {
        return await scryfall.cardById(scryfallId);
    } catch {
        throw new Error("Não achei esse commander na Scryfall. Escolha de novo.");
    }
}

function toOption(deck: Deck, owner: { id: number; name: string }): DeckOptionDto {
    return {
        id: deck.id,
        name: deck.name,
        commanderName: deck.commanderName,
        commanderArtUrl: deck.commanderArtUrl,
        colors: deckColorList(deck.colors),
        owner: { id: owner.id, name: owner.name },
    };
}

/** Sideboard não conta no "cabe no que eu tenho": o deck é o que vai à mesa. */
const COUNTED_SECTIONS = new Set(['main', 'commander']);

/**
 * Casa o deck com a coleção por `oracleId`, nunca por impressão: uma Sol Ring
 * de qualquer edição, idioma ou acabamento serve para qualquer deck.
 *
 * As cópias são distribuídas uma vez por carta do deck — se o deck pede 1 e a
 * coleção tem 4, sobram 3 para nada, porque é a mesma linha de deck.
 */
function match(deck: Deck, owned: Map<string, number>, withCards: boolean): DeckDto {
    let totalCards = 0;
    let ownedCards = 0;
    let missingCards = 0;
    let missingValueUsd = 0;

    const cards: DeckCardDto[] = (deck.cards ?? []).map(card => {
        const inCollection = owned.get(card.oracleId) ?? 0;
        const ownedQuantity = Math.min(card.quantity, inCollection);
        const missing = card.quantity - ownedQuantity;

        if (COUNTED_SECTIONS.has(card.section)) {
            totalCards += card.quantity;
            ownedCards += ownedQuantity;
            missingCards += missing;
            if (card.priceUsd !== null) missingValueUsd += card.priceUsd * missing;
        }

        return {
            id: card.id,
            oracleId: card.oracleId,
            name: card.name,
            quantity: card.quantity,
            ownedQuantity,
            owned: missing === 0,
            priceUsd: card.priceUsd,
            artCropUrl: card.artCropUrl,
            section: card.section,
            oracleText: card.oracleText,
            keywords: splitKeywords(card.keywords),
        };
    });

    return {
        id: deck.id,
        name: deck.name,
        commanderName: deck.commanderName,
        commanderArtUrl: deck.commanderArtUrl,
        colors: deckColorList(deck.colors),
        totalCards,
        ownedCards,
        missingCards,
        missingValueUsd: Math.round(missingValueUsd * 100) / 100,
        updatedAt: deck.updatedAt?.toISOString?.() ?? new Date().toISOString(),
        ...(withCards ? { cards } : {}),
    };
}

async function listDecks(userId: number): Promise<DeckDto[]> {
    const [decks, owned] = await Promise.all([
        deckRepository().find({
            where: { user: { id: userId } },
            relations: { cards: true },
            order: { updatedAt: 'DESC' },
        }),
        ownedByOracle(userId),
    ]);

    return decks.map(deck => match(deck, owned, false));
}

async function getDeck(userId: number, deckId: string): Promise<DeckDto> {
    const [deck, owned] = await Promise.all([
        deckRepository().findOne({
            where: { id: deckId, user: { id: userId } },
            relations: { cards: true },
        }),
        ownedByOracle(userId),
    ]);

    if (!deck) throw new Error("Deck não encontrado.");

    await fillMissingText(deck);

    const dto = match(deck, owned, true);
    // Falta comprar primeiro, e o mais caro no topo: é a ordem em que a lista
    // vira decisão de compra.
    dto.cards?.sort((a, b) => {
        if (a.owned !== b.owned) return a.owned ? 1 : -1;
        return (b.priceUsd ?? 0) - (a.priceUsd ?? 0);
    });

    return dto;
}

/**
 * Retro-preenche o texto das cartas gravadas antes das colunas existirem.
 *
 * O deck não tem um `refreshPrices` para pegar carona, então o preenchimento
 * acontece ao abrir o deck — uma vez por carta, e só nas que estão sem texto.
 * O identificador é `oracle_id` e não o id da impressão: `deck_cards.scryfallId`
 * é anulável (lista importada só por nome não tem impressão), e o texto de
 * regras é da carta, não da impressão.
 *
 * Uma falha aqui não pode derrubar a abertura do deck: sem texto, a busca por
 * efeito simplesmente não acha aquela carta.
 */
async function fillMissingText(deck: Deck): Promise<void> {
    const pending = (deck.cards ?? []).filter(card => card.oracleText === null && card.oracleId);
    if (pending.length === 0) return;

    try {
        const oracleIds = [...new Set(pending.map(card => card.oracleId))];
        const { data } = await scryfall.cardCollection(oracleIds.map(id => ({ oracle_id: id })));
        const byOracle = new Map(data.map(card => [card.oracle_id ?? '', card]));

        const touched = pending.filter(card => byOracle.has(card.oracleId));
        for (const card of touched) {
            const found = byOracle.get(card.oracleId)!;
            card.oracleText = oracleTextOf(found);
            card.keywords = keywordsOf(found);
        }

        if (touched.length > 0) await AppDataSource.getRepository(DeckCard).save(touched);
    } catch (error) {
        console.error('Falha ao preencher o texto das cartas do deck:', error);
    }
}

/**
 * Deck pelo formulário: nome, commander e cores, sem lista. Sem cores no
 * corpo, vale a identidade do commander; sem nome, o nome do commander.
 */
async function createDeck(userId: number, payload: DeckPayload): Promise<DeckDto> {
    const saved = await insertDeck(userId, payload);
    return match({ ...saved, cards: [] } as Deck, new Map(), true);
}

async function insertDeck(userId: number, payload: DeckPayload): Promise<Deck> {
    const commander = await fetchCommander(payload.commanderScryfallId);

    const name = String(payload.name ?? '').trim() || commander?.name || '';
    if (!name) throw new Error("O deck precisa de um nome.");

    const deck = deckRepository().create({
        user: { id: userId } as User,
        name: name.slice(0, 160),
        commanderName: commander?.name ?? null,
        commanderArtUrl: commander ? artOf(commander) : null,
        colors: normalizeColors(payload.colors) ?? (commander ? commanderColors(commander) : ''),
        cards: [],
    });

    return deckRepository().save(deck);
}

/**
 * O "+ Novo deck" da partida: o deck nasce na conta do jogador do assento,
 * não na de quem está com o celular. É a única escrita numa conta alheia —
 * editar, pôr lista e apagar continuam só com o dono.
 */
async function createDeckFor(ownerId: number, payload: DeckPayload, playgroupId?: string): Promise<DeckOptionDto> {
    const owner = await AppDataSource.getRepository(User).findOne({
        where: { id: ownerId, isActive: true },
        select: { id: true, name: true },
    });
    if (!owner) throw new Error("Esse jogador não existe ou está desativado.");

    // Com playgroup, só se escreve na conta de quem senta nesta mesa.
    if (playgroupId) {
        const member = await AppDataSource.getRepository(PlaygroupMember).count({
            where: { playgroup: { id: playgroupId }, user: { id: owner.id } },
        });
        if (!member) throw new Error("Esse jogador não está no playgroup.");
    }

    const saved = await insertDeck(owner.id, payload);
    return toOption(saved, owner);
}

/**
 * Todos os decks que podem ir à mesa: os de qualquer conta ativa, porque o
 * assento aceita deck emprestado. Vem junto o último deck que cada jogador
 * levou à mesa — é o que o assento pré-seleciona.
 */
async function tableDecks(playgroupId?: string): Promise<TableDecksDto> {
    const query = deckRepository()
        .createQueryBuilder('deck')
        .innerJoin('deck.user', 'owner');
    // Com playgroup: só decks de membros atuais dele (emprestado, mas da mesa).
    if (playgroupId) {
        query.innerJoin(PlaygroupMember, 'pm', 'pm.user_id = owner.id AND pm.playgroup_id = :playgroupId', { playgroupId });
    }
    const decks = await query
        .select(['deck.id', 'deck.name', 'deck.commanderName', 'deck.commanderArtUrl', 'deck.colors', 'deck.updatedAt'])
        .addSelect(['owner.id', 'owner.name'])
        .where('owner.isActive = true')
        .orderBy('deck.updatedAt', 'DESC')
        .getMany();

    // DISTINCT ON fica com a primeira linha por jogador na ordem pedida: a
    // partida mais recente em que ele sentou com um deck vinculado.
    // Com playgroup, o último deck vem só das partidas dele.
    const rows: { userId: number; deckId: string }[] = playgroupId
        ? await AppDataSource.query(
            `SELECT DISTINCT ON (mp.user_id) mp.user_id AS "userId", mp.deck_id AS "deckId"
               FROM match_players mp
               JOIN matches m ON m.id = mp.match_id
              WHERE mp.deck_id IS NOT NULL AND m.playgroup_id = $1
              ORDER BY mp.user_id, m."matchDate" DESC, m.id DESC`,
            [playgroupId],
        )
        : await AppDataSource.query(
            `SELECT DISTINCT ON (mp.user_id) mp.user_id AS "userId", mp.deck_id AS "deckId"
               FROM match_players mp
               JOIN matches m ON m.id = mp.match_id
              WHERE mp.deck_id IS NOT NULL
              ORDER BY mp.user_id, m."matchDate" DESC, m.id DESC`,
        );

    return {
        decks: decks.map(deck => toOption(deck, deck.user)),
        lastDeckByUser: Object.fromEntries(rows.map(row => [String(row.userId), row.deckId])),
    };
}

/**
 * Importação com destino "novo deck": as cartas vêm da resolução em lote, e o
 * commander (quando a lista traz a seção) dá arte e identidade de cor ao deck.
 */
async function createDeckFromImport(
    userId: number,
    payload: {
        deckName?: string | undefined;
        commanderScryfallId?: string | undefined;
        colors?: unknown;
        items: ImportItem[];
    },
): Promise<DeckDto> {
    const ids = [...new Set(payload.items.map(item => item.scryfallId).filter(Boolean))];
    const { data } = await scryfall.cardCollection(ids.map(id => ({ id })));
    const byId = new Map(data.map(card => [card.id, card]));

    const commanderId =
        payload.commanderScryfallId ??
        payload.items.find(item => item.section === 'commander')?.scryfallId;
    // O commander do formulário nem sempre está na lista colada (muita
    // exportação põe o commander fora dela): nesse caso ele vem por id.
    const commander = commanderId
        ? byId.get(commanderId) ?? (await fetchCommander(payload.commanderScryfallId))
        : null;

    const name = (payload.deckName ?? commander?.name ?? 'Deck importado').trim();
    const cards = toDeckCards(payload.items, byId);

    const deck = deckRepository().create({
        user: { id: userId } as User,
        name: name.slice(0, 160),
        commanderName: commander?.name ?? null,
        commanderArtUrl: commander ? artOf(commander) : null,
        colors:
            normalizeColors(payload.colors) ??
            (commander ? commanderColors(commander) : identityOf(cards, byId)),
        cards,
    });

    const saved = await deckRepository().save(deck);
    return getDeck(userId, saved.id);
}

/**
 * O "Adicionar lista" de um deck que já existe (criado sem lista, ou pela
 * partida): as cartas trocam, o resto do deck fica. Commander e cores só são
 * preenchidos pela lista quando o deck não tinha — o que o dono escolheu no
 * formulário vale mais que um cabeçalho de lista.
 */
async function replaceDeckList(userId: number, deckId: string, items: ImportItem[]): Promise<DeckDto> {
    const deck = await deckRepository().findOne({ where: { id: deckId, user: { id: userId } } });
    if (!deck) throw new Error("Deck não encontrado.");

    const ids = [...new Set(items.map(item => item.scryfallId).filter(Boolean))];
    const { data } = await scryfall.cardCollection(ids.map(id => ({ id })));
    const byId = new Map(data.map(card => [card.id, card]));
    const cards = toDeckCards(items, byId);

    if (!deck.commanderName) {
        const commanderId = items.find(item => item.section === 'commander')?.scryfallId;
        const commander = commanderId ? byId.get(commanderId) : undefined;
        if (commander) {
            deck.commanderName = commander.name;
            deck.commanderArtUrl = artOf(commander);
            if (!deck.colors) deck.colors = commanderColors(commander);
        }
    }
    if (!deck.colors) deck.colors = identityOf(cards, byId);

    await AppDataSource.transaction(async manager => {
        await manager.delete(DeckCard, { deck: { id: deck.id } });
        for (const card of cards) card.deck = deck;
        await manager.save(DeckCard, cards);
        // A data de atualização sobe junto: é ela que ordena a lista de decks.
        deck.updatedAt = new Date();
        await manager.save(Deck, deck);
    });

    return getDeck(userId, deck.id);
}

/** Uma linha por carta e seção: a mesma carta em duas linhas da lista soma. */
function toDeckCards(items: ImportItem[], byId: Map<string, ScryfallCard>): DeckCard[] {
    const cards: DeckCard[] = [];
    for (const item of items) {
        const card = byId.get(item.scryfallId);
        if (!card) continue;

        const existing = cards.find(
            entry => entry.oracleId === (card.oracle_id ?? '') && entry.section === (item.section ?? 'main'),
        );

        if (existing) {
            // Lista com a mesma carta em duas linhas soma; o deck tem uma linha
            // por carta, senão o total de 100 vira 101.
            existing.quantity += Math.max(1, Math.trunc(item.quantity) || 1);
            continue;
        }

        cards.push(
            AppDataSource.getRepository(DeckCard).create({
                oracleId: card.oracle_id ?? '',
                scryfallId: card.id,
                name: card.name,
                quantity: Math.max(1, Math.trunc(item.quantity) || 1),
                priceUsd: priceOf(card, item.foil === true),
                artCropUrl: artOf(card),
                section: item.section ?? 'main',
                oracleText: oracleTextOf(card),
                keywords: keywordsOf(card),
            }),
        );
    }

    return cards;
}

/**
 * Sem commander declarado, a identidade do deck é a união das cores das cartas
 * — é o que dá cor à placa na lista.
 */
function identityOf(cards: DeckCard[], byId: Map<string, ScryfallCard>): string {
    const colors = new Set<string>();

    for (const card of cards) {
        const scryfallCard = card.scryfallId ? byId.get(card.scryfallId) : undefined;
        for (const color of scryfallCard?.color_identity ?? []) colors.add(color);
    }

    return ['W', 'U', 'B', 'R', 'G'].filter(color => colors.has(color)).join('');
}

/**
 * Editar pelo mesmo formulário da criação. Cada campo é opcional: o renomear
 * antigo (só `name`) continua valendo. Trocar o commander sem mandar cores
 * leva a identidade do novo; cores mandadas vencem sempre. Partidas antigas
 * não mudam — elas guardam o próprio retrato.
 */
async function updateDeck(userId: number, deckId: string, payload: DeckPayload): Promise<DeckDto> {
    const deck = await deckRepository().findOne({ where: { id: deckId, user: { id: userId } } });
    if (!deck) throw new Error("Deck não encontrado.");

    if (payload.name !== undefined) {
        const trimmed = String(payload.name ?? '').trim();
        if (!trimmed) throw new Error("O deck precisa de um nome.");
        deck.name = trimmed.slice(0, 160);
    }

    const commander = await fetchCommander(payload.commanderScryfallId);
    if (commander) {
        deck.commanderName = commander.name;
        deck.commanderArtUrl = artOf(commander);
        deck.colors = commanderColors(commander);
    }

    const colors = normalizeColors(payload.colors);
    if (colors !== null) deck.colors = colors;

    await deckRepository().save(deck);
    return getDeck(userId, deckId);
}

async function removeDeck(userId: number, deckId: string): Promise<void> {
    const deck = await deckRepository().findOne({ where: { id: deckId, user: { id: userId } } });
    if (!deck) throw new Error("Deck não encontrado.");

    await deckRepository().remove(deck);
}

export default {
    listDecks,
    getDeck,
    createDeck,
    createDeckFromImport,
    replaceDeckList,
    createDeckFor,
    tableDecks,
    updateDeck,
    removeDeck,
};
