/**
 * Coleção pessoal. Os campos por entrada são só estes: quantidade, edição,
 * idioma, foil e preço de mercado. Conservação, preço pago e localização física
 * foram considerados e descartados por não serem preenchidos.
 *
 * O preço é em **dólar**: a Scryfall publica usd/eur/tix e nunca BRL. Guardar o
 * valor com a data da consulta (`pricedAt`) é o que permite recalcular o total
 * em segundo plano — um total que muda sozinho, sem explicação, corrói a
 * confiança no número.
 */
export interface CollectionEntryDto {
    id: string;
    /** Identifica a impressão exata (o id da Scryfall é por idioma). */
    scryfallId: string;
    /** Identifica a carta independente da impressão — chave do casamento com decks. */
    oracleId: string;
    /** Nome na língua da impressão: "Anel Solar". */
    name: string;
    /** Sempre em inglês, para busca e casamento. */
    nameEn: string;
    artCropUrl: string | null;
    setCode: string;
    setName: string;
    collectorNumber: string;
    language: string;
    foil: boolean;
    quantity: number;
    /** null quando a Scryfall não tem preço para a impressão. */
    priceUsd: number | null;
    /** Identidade de cor, para o filtro por cor não precisar de rede. */
    colors: string[];
    typeLine: string;
    addedAt: string;
    pricedAt: string | null;
}

export interface CollectionSummaryDto {
    /** Soma das quantidades. */
    totalCards: number;
    /** Entradas distintas. */
    uniqueCards: number;
    totalValueUsd: number;
    mostValuable: { name: string; priceUsd: number } | null;
    /** Entradas fora do total por falta de preço — a nota do painel. */
    withoutPrice: number;
}

export interface CollectionResponse {
    entries: CollectionEntryDto[];
    summary: CollectionSummaryDto;
}

/** O cliente manda a impressão e a quantidade; o resto vem da Scryfall. */
export interface AddEntryPayload {
    scryfallId: string;
    quantity?: number;
    foil?: boolean;
}

export interface DeckCardDto {
    id: string;
    oracleId: string;
    name: string;
    quantity: number;
    /** Quantas cópias existem na coleção (por oracleId, somando impressões). */
    ownedQuantity: number;
    owned: boolean;
    priceUsd: number | null;
    artCropUrl: string | null;
    /** 'main' | 'commander' | 'sideboard' | … — o parser respeita cabeçalhos. */
    section: string;
}

export interface DeckDto {
    id: string;
    name: string;
    commanderName: string | null;
    commanderArtUrl: string | null;
    colors: string[];
    /** Soma das quantidades do deck (fora do sideboard). */
    totalCards: number;
    /** Quantas dessas você tem — calculado contra a coleção. */
    ownedCards: number;
    /** O que falta comprar, não o valor do deck: é o que leva a uma ação. */
    missingValueUsd: number;
    missingCards: number;
    updatedAt: string;
    /** Só no detalhe; a lista vem sem cartas. */
    cards?: DeckCardDto[];
}

export interface ImportItem {
    scryfallId: string;
    quantity: number;
    foil?: boolean;
    section?: string;
}

export interface ImportPayload {
    destination: 'collection' | 'deck';
    /** Só quando destino é deck. */
    deckName?: string;
    commanderScryfallId?: string;
    items: ImportItem[];
}

/** Uma linha de lista já quebrada pelo front (o parser é puro e mora lá). */
export interface ResolveLine {
    /** Índice da linha no texto original — a tela mostra "linha 3". */
    line: number;
    raw: string;
    quantity: number;
    name: string;
    setCode?: string | null;
    collectorNumber?: string | null;
    foil?: boolean;
    section?: string;
}

export type ResolutionStatus = 'ready' | 'ambiguous' | 'notfound';

export interface ResolvedPrint {
    scryfallId: string;
    oracleId: string;
    name: string;
    nameEn: string;
    setCode: string;
    setName: string;
    collectorNumber: string;
    language: string;
    priceUsd: number | null;
    priceUsdFoil: number | null;
    artCropUrl: string | null;
    typeLine: string;
    colors: string[];
    rarity: string;
    manaCost: string | null;
    releasedAt: string | null;
    /** A impressão existe em foil? Esconde o toggle quando não. */
    hasFoil: boolean;
}

export interface ResolutionDto extends ResolveLine {
    status: ResolutionStatus;
    /** Por que virou pendência: "nome em português", "apelido", "não encontrada". */
    reason: string;
    match: ResolvedPrint | null;
    /** Outras opções quando o palpite é ambíguo. */
    alternatives: ResolvedPrint[];
}
