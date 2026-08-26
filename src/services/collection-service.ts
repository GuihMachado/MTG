import { AppDataSource } from '../data-source.js';
import { CollectionEntry } from '../models/collection-entry.js';
import { User } from '../models/user.js';
import scryfall from './scryfall-service.js';
import sets, { type SetInfo } from './set-service.js';
import type { ScryfallCard } from '../interfaces/card-interface.js';
import type {
    AddEntryPayload,
    CollectionSetDto,
    SetBinderCardDto,
    SetBinderDto,
    CollectionEntryDto,
    CollectionResponse,
    CollectionSummaryDto,
    ImportItem,
} from '../interfaces/collection-interface.js';

const entryRepository = () => AppDataSource.getRepository(CollectionEntry);

/** Preço da impressão no acabamento escolhido; null quando a Scryfall não tem. */
export function priceOf(card: ScryfallCard, foil: boolean): number | null {
    const raw = foil
        ? card.prices?.usd_foil ?? card.prices?.usd_etched
        : card.prices?.usd;
    const value = Number(raw);
    return raw && Number.isFinite(value) ? value : null;
}

export function artOf(card: ScryfallCard): string | null {
    return card.image_uris?.art_crop ?? card.card_faces?.[0]?.image_uris?.art_crop ?? null;
}

/**
 * A carta inteira. O padrão é a `normal` (488px): num celular com DPR 2–3 a
 * célula da grade pede ~300px físicos, e a `small` (146px) sai embaçada — é a
 * mesma imagem que a aba de proxies usa. O fichário pede `small` de propósito:
 * são centenas de cartas numa página só.
 */
export function imageOf(card: ScryfallCard, size: 'normal' | 'small' = 'normal'): string | null {
    const uris = card.image_uris ?? card.card_faces?.[0]?.image_uris;
    if (!uris) return null;
    return size === 'small'
        ? uris.small ?? uris.normal ?? null
        : uris.normal ?? uris.large ?? uris.small ?? null;
}

/** Nome na língua da impressão — dupla face não traz printed_name na raiz. */
export function printedName(card: ScryfallCard): string {
    if (card.printed_name) return card.printed_name;

    const faces = card.card_faces?.map(face => face.printed_name ?? face.name).filter(Boolean);
    if (faces?.length && card.lang && card.lang !== 'en') return faces.join(' // ');

    return card.name;
}

export function colorIdentityOf(card: ScryfallCard): string {
    return (card.color_identity ?? []).join('');
}

/** Custo da face frontal — dupla face não traz mana_cost na raiz. */
export function manaCostOf(card: ScryfallCard): string | null {
    return card.mana_cost || card.card_faces?.[0]?.mana_cost || null;
}

/**
 * Texto de regras em inglês, sempre — é a única língua que toda impressão da
 * Scryfall carrega, e o `oracle_text` vem junto até nas cartas em português.
 *
 * Dupla face entra com as duas faces separadas por uma linha: quem procura o
 * efeito do verso não sabe (nem deveria) que a carta tem duas metades.
 *
 * Devolve string vazia, nunca null, para carta sem texto de regras (urso 2/2,
 * terreno básico). Assim `null` na coluna significa uma coisa só — "ainda não
 * foi preenchida" — e o retro-preenchimento do deck não vai buscar a mesma
 * carta vazia a cada abertura.
 */
export function oracleTextOf(card: ScryfallCard): string {
    if (card.oracle_text) return card.oracle_text;

    return (card.card_faces ?? [])
        .map(face => face.oracle_text)
        .filter((text): text is string => !!text)
        .join('\n');
}

/**
 * Palavras-chave unidas por "|". A Scryfall só publica o array em inglês — não
 * existe lista de palavras-chave em português na API —, então é em inglês que
 * o chip de habilidade aparece.
 */
export function keywordsOf(card: ScryfallCard): string | null {
    const list = card.keywords ?? [];
    return list.length > 0 ? list.join('|') : null;
}

/** "Connive|Deathtouch" de volta para lista; null e "" viram lista vazia. */
export function splitKeywords(value: string | null): string[] {
    return value ? value.split('|').filter(Boolean) : [];
}

export function typeLineOf(card: ScryfallCard): string {
    return (
        card.printed_type_line ??
        card.type_line ??
        card.card_faces?.[0]?.printed_type_line ??
        card.card_faces?.[0]?.type_line ??
        ''
    );
}

/**
 * A família da edição não está gravada: ela sai do catálogo da Scryfall, em
 * cache no servidor. Guardá-la na linha significaria backfill a cada edição
 * nova — e o dado já está em `setCode`.
 */
function toDto(entry: CollectionEntry, catalog: Map<string, SetInfo>): CollectionEntryDto {
    const info = sets.infoOf(entry.setCode, catalog, entry.setName);
    const family = sets.infoOf(info.familyCode, catalog, entry.setName);

    return {
        id: entry.id,
        scryfallId: entry.scryfallId,
        oracleId: entry.oracleId,
        name: entry.name,
        nameEn: entry.nameEn,
        artCropUrl: entry.artCropUrl,
        imageUrl: entry.imageUrl,
        setCode: entry.setCode,
        setName: entry.setName,
        setFamilyCode: family.code,
        setFamilyName: family.name,
        setIconUrl: info.iconUrl ?? family.iconUrl,
        collectorNumber: entry.collectorNumber,
        language: entry.language,
        foil: entry.foil,
        quantity: entry.quantity,
        priceUsd: entry.priceUsd,
        colors: entry.colors ? entry.colors.split('') : [],
        typeLine: entry.typeLine,
        manaCost: entry.manaCost,
        rarity: entry.rarity,
        oracleText: entry.oracleText,
        keywords: splitKeywords(entry.keywords),
        addedAt: entry.addedAt?.toISOString?.() ?? new Date().toISOString(),
        pricedAt: entry.pricedAt?.toISOString?.() ?? null,
    };
}

export function summarize(entries: CollectionEntryDto[]): CollectionSummaryDto {
    let totalCards = 0;
    let totalValueUsd = 0;
    let withoutPrice = 0;
    let mostValuable: { name: string; priceUsd: number } | null = null;

    for (const entry of entries) {
        totalCards += entry.quantity;

        if (entry.priceUsd === null) {
            withoutPrice++;
            continue;
        }

        totalValueUsd += entry.priceUsd * entry.quantity;

        if (!mostValuable || entry.priceUsd > mostValuable.priceUsd) {
            mostValuable = { name: entry.name, priceUsd: entry.priceUsd };
        }
    }

    return {
        totalCards,
        uniqueCards: entries.length,
        // Duas casas: somar numeric em float acumula lixo de ponto flutuante.
        totalValueUsd: Math.round(totalValueUsd * 100) / 100,
        mostValuable,
        withoutPrice,
    };
}

async function getCollection(userId: number): Promise<CollectionResponse> {
    const entries = await entryRepository().find({
        where: { user: { id: userId } },
        order: { name: 'ASC' },
    });

    const catalog = await sets.catalogOf();
    const dtos = entries.map(entry => toDto(entry, catalog));
    return { entries: dtos, summary: summarize(dtos) };
}

/**
 * Soma na entrada existente ou cria uma nova. O preço é sempre o da consulta
 * que acabou de acontecer — jogar o valor fora obrigaria outra chamada.
 */
async function upsert(
    userId: number,
    card: ScryfallCard,
    quantity: number,
    foil: boolean,
): Promise<CollectionEntryDto> {
    const repository = entryRepository();
    const catalog = await sets.catalogOf();

    const existing = await repository.findOne({
        where: { user: { id: userId }, scryfallId: card.id, foil },
    });

    if (existing) {
        existing.quantity += quantity;
        existing.priceUsd = priceOf(card, foil);
        existing.pricedAt = new Date();
        existing.imageUrl = imageOf(card);
        existing.manaCost = manaCostOf(card);
        existing.rarity = card.rarity ?? '';
        existing.oracleText = oracleTextOf(card);
        existing.keywords = keywordsOf(card);
        return toDto(await repository.save(existing), catalog);
    }

    const entry = repository.create({
        user: { id: userId } as User,
        scryfallId: card.id,
        oracleId: card.oracle_id ?? '',
        name: printedName(card),
        nameEn: card.name,
        artCropUrl: artOf(card),
        imageUrl: imageOf(card),
        setCode: (card.set ?? '').toUpperCase(),
        setName: card.set_name ?? '',
        collectorNumber: card.collector_number ?? '',
        language: card.lang ?? 'en',
        foil,
        quantity,
        priceUsd: priceOf(card, foil),
        pricedAt: new Date(),
        colors: colorIdentityOf(card),
        typeLine: typeLineOf(card),
        manaCost: manaCostOf(card),
        rarity: card.rarity ?? '',
        oracleText: oracleTextOf(card),
        keywords: keywordsOf(card),
    });

    return toDto(await repository.save(entry), catalog);
}

/**
 * Adiciona uma impressão. O cliente manda só o id e a quantidade: nome, preço,
 * cor e tipo vêm da Scryfall no servidor, para a entrada não depender do que o
 * navegador achava que tinha em mãos.
 */
async function addEntry(userId: number, payload: AddEntryPayload): Promise<CollectionEntryDto> {
    const scryfallId = (payload.scryfallId ?? '').trim();
    if (!scryfallId) throw new Error("Impressão inválida.");

    const quantity = Math.max(1, Math.trunc(Number(payload.quantity) || 1));
    const foil = payload.foil === true;

    const card = await scryfall.cardById(scryfallId).catch(() => null);
    if (!card) throw new Error("Não encontrei essa impressão na Scryfall.");

    return upsert(userId, card, quantity, foil);
}

/** Quantidade zero apaga a entrada: "tenho zero" não é informação de coleção. */
async function setQuantity(
    userId: number,
    entryId: string,
    quantity: number,
): Promise<CollectionEntryDto | null> {
    const repository = entryRepository();
    const entry = await repository.findOne({ where: { id: entryId, user: { id: userId } } });

    if (!entry) throw new Error("Entrada não encontrada na sua coleção.");

    if (quantity <= 0) {
        await repository.remove(entry);
        return null;
    }

    entry.quantity = Math.trunc(quantity);
    return toDto(await repository.save(entry), await sets.catalogOf());
}

async function removeEntry(userId: number, entryId: string): Promise<void> {
    const repository = entryRepository();
    const entry = await repository.findOne({ where: { id: entryId, user: { id: userId } } });

    if (!entry) throw new Error("Entrada não encontrada na sua coleção.");

    await repository.remove(entry);
}

/** Importação com destino "somar à coleção": uma passada de Scryfall em lote. */
async function importToCollection(userId: number, items: ImportItem[]): Promise<CollectionResponse> {
    const ids = [...new Set(items.map(item => item.scryfallId).filter(Boolean))];
    const { data } = await scryfall.cardCollection(ids.map(id => ({ id })));
    const byId = new Map(data.map(card => [card.id, card]));

    for (const item of items) {
        const card = byId.get(item.scryfallId);
        if (!card) continue;

        await upsert(userId, card, Math.max(1, Math.trunc(item.quantity) || 1), item.foil === true);
    }

    return getCollection(userId);
}

/**
 * Recalcula os preços. O front chama e segue desenhando a tela com o que tem —
 * o valor guardado é do dia da consulta, e é isso que a tela mostra até aqui
 * responder.
 */
async function refreshPrices(userId: number): Promise<{ updated: number }> {
    const repository = entryRepository();
    const entries = await repository.find({ where: { user: { id: userId } } });
    if (entries.length === 0) return { updated: 0 };

    const ids = [...new Set(entries.map(entry => entry.scryfallId))];
    const { data } = await scryfall.cardCollection(ids.map(id => ({ id })));
    const byId = new Map(data.map(card => [card.id, card]));

    const now = new Date();
    let updated = 0;

    for (const entry of entries) {
        const card = byId.get(entry.scryfallId);
        if (!card) continue;

        entry.priceUsd = priceOf(card, entry.foil);
        entry.pricedAt = now;
        // Retro-preenche as linhas de antes das colunas novas: este refresh
        // roda a cada abertura da coleção, então imagem, custo e raridade
        // chegam sem migração de dados.
        entry.imageUrl = imageOf(card);
        entry.manaCost = manaCostOf(card);
        entry.rarity = card.rarity ?? '';
        entry.oracleText = oracleTextOf(card);
        entry.keywords = keywordsOf(card);
        updated++;
    }

    await repository.save(entries);
    return { updated };
}

/** Quantas cópias de cada carta (por oracleId) existem na coleção. */
export async function ownedByOracle(userId: number): Promise<Map<string, number>> {
    const rows = await entryRepository()
        .createQueryBuilder('entry')
        .select('entry.oracleId', 'oracleId')
        .addSelect('SUM(entry.quantity)', 'total')
        .where('entry.user_id = :userId', { userId })
        .groupBy('entry.oracleId')
        .getRawMany<{ oracleId: string; total: string }>();

    return new Map(rows.map(row => [row.oracleId, Number(row.total)]));
}


/**
 * As coleções que existem na sua estante — família de edições, não código de
 * três letras: "The Hobbit" reúne `hob` e `hoc`, porque é assim que se fala
 * dela na mesa.
 *
 * O que você tem é contado em **cartas distintas dessa família**, e não por
 * oracleId solto na coleção inteira: ter Anel Solar de Commander 2021 não
 * aproxima ninguém de fechar The Hobbit. É o oposto da regra dos decks, e de
 * propósito — deck é sobre jogar, coleção é sobre a impressão.
 */
async function listSets(userId: number): Promise<CollectionSetDto[]> {
    const [entries, catalog] = await Promise.all([
        entryRepository().find({ where: { user: { id: userId } } }),
        sets.catalogOf(),
    ]);

    const groups = new Map<string, {
        info: SetInfo;
        oracles: Set<string>;
        ownedCards: number;
        ownedEntries: number;
        valueUsd: number;
    }>();

    for (const entry of entries) {
        const info = sets.infoOf(entry.setCode, catalog, entry.setName);
        const family = sets.infoOf(info.familyCode, catalog, entry.setName);

        const group = groups.get(family.code) ?? {
            info: family,
            oracles: new Set<string>(),
            ownedCards: 0,
            ownedEntries: 0,
            valueUsd: 0,
        };

        if (entry.oracleId) group.oracles.add(entry.oracleId);
        group.ownedCards += entry.quantity;
        group.ownedEntries += 1;
        if (entry.priceUsd !== null) group.valueUsd += entry.priceUsd * entry.quantity;

        groups.set(family.code, group);
    }

    // Em paralelo, e não em fila: o freio da Scryfall separa o **início** das
    // requisições em 110ms, então esperar cada resposta antes de pedir a
    // seguinte multiplicaria a espera pelo número de coleções. Dezessete
    // coleções em fila custam treze segundos; em paralelo, menos de três.
    const list: CollectionSetDto[] = await Promise.all(
        [...groups].map(async ([code, group]) => {
            const totalUnique = await sets.uniqueCountOf(code, catalog).catch(() => null);

            return {
                code,
                name: group.info.name,
                iconUrl: group.info.iconUrl,
                releasedAt: group.info.releasedAt,
                members: sets.membersOf(code, catalog).map(member => ({
                    code: member.code,
                    name: member.name,
                    setType: member.setType,
                })),
                ownedUnique: group.oracles.size,
                ownedCards: group.ownedCards,
                ownedEntries: group.ownedEntries,
                totalUnique,
                valueUsd: Math.round(group.valueUsd * 100) / 100,
            };
        }),
    );

    // Mais cartas primeiro: a coleção em que você está investindo é a que você
    // quer ver. Empate desempata por nome, para a ordem não dançar.
    return list.sort((a, b) => b.ownedUnique - a.ownedUnique || a.name.localeCompare(b.name, 'pt'));
}

/**
 * A edição aberta como fichário: todas as cartas da família na ordem do
 * número de coleção, com quantas cópias você tem de cada uma. O que falta é o
 * espaço vazio — não uma lista de compras, como no deck.
 */
async function getSetBinder(userId: number, code: string): Promise<SetBinderDto> {
    const catalog = await sets.catalogOf();
    const familyCode = sets.infoOf(code, catalog).familyCode;

    const [summaries, cards] = await Promise.all([
        listSets(userId),
        sets.cardsOf(familyCode, catalog),
    ]);

    const summary = summaries.find(item => item.code === familyCode);
    const family = sets.infoOf(familyCode, catalog);
    const memberCodes = new Set(sets.membersOf(familyCode, catalog).map(member => member.code));

    // Só as entradas desta família contam para o slot: o fichário é da edição.
    const entries = await entryRepository().find({ where: { user: { id: userId } } });
    const owned = new Map<string, number>();

    for (const entry of entries) {
        const info = sets.infoOf(entry.setCode, catalog, entry.setName);
        if (info.familyCode !== familyCode && !memberCodes.has(info.code)) continue;
        owned.set(entry.oracleId, (owned.get(entry.oracleId) ?? 0) + entry.quantity);
    }

    const binderCards: SetBinderCardDto[] = cards.map(card => ({
        scryfallId: card.id,
        oracleId: card.oracle_id ?? '',
        name: card.name,
        setCode: (card.set ?? '').toUpperCase(),
        collectorNumber: card.collector_number ?? '',
        rarity: card.rarity ?? '',
        colors: card.color_identity ?? [],
        priceUsd: priceOf(card, false),
        imageUrl: imageOf(card, 'small'),
        ownedQuantity: owned.get(card.oracle_id ?? '') ?? 0,
    }));

    return {
        code: familyCode,
        name: summary?.name ?? family.name,
        iconUrl: summary?.iconUrl ?? family.iconUrl,
        releasedAt: summary?.releasedAt ?? family.releasedAt,
        members:
            summary?.members ??
            sets.membersOf(familyCode, catalog).map(member => ({
                code: member.code,
                name: member.name,
                setType: member.setType,
            })),
        ownedUnique: summary?.ownedUnique ?? 0,
        ownedCards: summary?.ownedCards ?? 0,
        ownedEntries: summary?.ownedEntries ?? 0,
        // O total vem da lista de cartas quando ela veio inteira: contar o que
        // está na mão é mais verdadeiro que uma segunda busca.
        totalUnique: binderCards.length > 0 ? binderCards.length : summary?.totalUnique ?? null,
        valueUsd: summary?.valueUsd ?? 0,
        cards: binderCards,
    };
}

export default {
    getCollection,
    listSets,
    getSetBinder,
    addEntry,
    setQuantity,
    removeEntry,
    importToCollection,
    refreshPrices,
    upsert,
};
