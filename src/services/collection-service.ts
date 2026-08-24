import { AppDataSource } from '../data-source.js';
import { CollectionEntry } from '../models/collection-entry.js';
import { User } from '../models/user.js';
import scryfall from './scryfall-service.js';
import type { ScryfallCard } from '../interfaces/card-interface.js';
import type {
    AddEntryPayload,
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

export function typeLineOf(card: ScryfallCard): string {
    return (
        card.printed_type_line ??
        card.type_line ??
        card.card_faces?.[0]?.printed_type_line ??
        card.card_faces?.[0]?.type_line ??
        ''
    );
}

function toDto(entry: CollectionEntry): CollectionEntryDto {
    return {
        id: entry.id,
        scryfallId: entry.scryfallId,
        oracleId: entry.oracleId,
        name: entry.name,
        nameEn: entry.nameEn,
        artCropUrl: entry.artCropUrl,
        setCode: entry.setCode,
        setName: entry.setName,
        collectorNumber: entry.collectorNumber,
        language: entry.language,
        foil: entry.foil,
        quantity: entry.quantity,
        priceUsd: entry.priceUsd,
        colors: entry.colors ? entry.colors.split('') : [],
        typeLine: entry.typeLine,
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

    const dtos = entries.map(toDto);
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

    const existing = await repository.findOne({
        where: { user: { id: userId }, scryfallId: card.id, foil },
    });

    if (existing) {
        existing.quantity += quantity;
        existing.priceUsd = priceOf(card, foil);
        existing.pricedAt = new Date();
        return toDto(await repository.save(existing));
    }

    const entry = repository.create({
        user: { id: userId } as User,
        scryfallId: card.id,
        oracleId: card.oracle_id ?? '',
        name: printedName(card),
        nameEn: card.name,
        artCropUrl: artOf(card),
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
    });

    return toDto(await repository.save(entry));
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
    return toDto(await repository.save(entry));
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

export default {
    getCollection,
    addEntry,
    setQuantity,
    removeEntry,
    importToCollection,
    refreshPrices,
    upsert,
};
