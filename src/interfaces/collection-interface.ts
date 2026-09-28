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
    /** Carta inteira (imagem `normal`): a lista e a grade mostram a carta, não a arte. */
    imageUrl: string | null;
    setCode: string;
    setName: string;
    /** Raiz da família de edições: hoc (The Hobbit Eternal) devolve hob. */
    setFamilyCode: string;
    /** Nome da família — é o que o usuário chama de coleção. */
    setFamilyName: string;
    /** Símbolo da edição, publicado pela Scryfall em SVG. */
    setIconUrl: string | null;
    collectorNumber: string;
    language: string;
    foil: boolean;
    quantity: number;
    /** null quando a Scryfall não tem preço para a impressão. */
    priceUsd: number | null;
    /** Identidade de cor, para o filtro por cor não precisar de rede. */
    colors: string[];
    typeLine: string;
    /** Custo de mana da face frontal; null em terreno e em linha antiga. */
    manaCost: string | null;
    /** common | uncommon | rare | mythic; "" em linha antiga até o refresh. */
    rarity: string;
    /**
     * Texto de regras em inglês, faces juntas — o que a busca por efeito varre.
     * null em linha antiga até o refresh: sem ele a carta não casa, e a
     * sugestão de busca simplesmente não a conta.
     */
    oracleText: string | null;
    /** Palavras-chave em inglês ("Connive", "Deathtouch") — os chips de habilidade. */
    keywords: string[];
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
    /** Texto de regras em inglês — a busca por efeito também vale aqui. */
    oracleText: string | null;
    /** Palavras-chave em inglês da carta. */
    keywords: string[];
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
    /** Cores escolhidas no formulário; vencem a identidade do commander. */
    colors?: string[] | string;
    /**
     * Deck que já existe e recebe a lista (o "Adicionar lista"). Sem ele, a
     * importação cria um deck novo.
     */
    deckId?: string;
    items: ImportItem[];
}

/** Criar e editar deck pelo formulário. Todos opcionais na edição. */
export interface DeckPayload {
    name?: string | undefined;
    commanderScryfallId?: string | undefined;
    colors?: string[] | string | undefined;
}

/**
 * Um deck como opção de assento: o bastante para desenhar a linha do select,
 * sem cartas e sem o casamento com a coleção (que é do dono, não da mesa).
 */
export interface DeckOptionDto {
    id: string;
    name: string;
    commanderName: string | null;
    commanderArtUrl: string | null;
    colors: string[];
    owner: { id: number; name: string };
}

/** O que a tela de nova partida precisa numa chamada só. */
export interface TableDecksDto {
    /** Decks de todas as contas ativas: os próprios e os que podem ser emprestados. */
    decks: DeckOptionDto[];
    /** Último deck que cada jogador levou à mesa (id do usuário → id do deck). */
    lastDeckByUser: Record<string, string>;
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
    /** Carta inteira (imagem `normal`) — a folha de adicionar mostra a carta. */
    imageUrl: string | null;
    /** Símbolo da edição; só o seletor de impressões o recebe (exige o catálogo). */
    setIconUrl: string | null;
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

/**
 * Uma coleção como o usuário a enxerga: a família inteira de edições. "The
 * Hobbit" é `hob` + `hoc`; "Marvel Super Heroes" é `msh` + `msc`.
 *
 * `ownedUnique` conta cartas distintas (por oracleId), e não impressões: ter a
 * mesma carta em duas edições não aproxima ninguém de fechar a coleção. É esse
 * número que a barra compara com `totalUnique`.
 */
export interface CollectionSetDto {
    /** Código da família (o da edição-mãe). */
    code: string;
    name: string;
    iconUrl: string | null;
    releasedAt: string | null;
    /** As edições que a família reúne, para a tela poder explicar a conta. */
    members: { code: string; name: string; setType: string }[];
    ownedUnique: number;
    /** Soma das quantidades — cópias repetidas incluídas. */
    ownedCards: number;
    /** Entradas suas dessa família (uma por impressão). */
    ownedEntries: number;
    /** Cartas distintas que a família tem; null quando a Scryfall não respondeu. */
    totalUnique: number | null;
    valueUsd: number;
}

/** Uma carta da edição no fichário — tendo você ou não. */
export interface SetBinderCardDto {
    scryfallId: string;
    oracleId: string;
    name: string;
    setCode: string;
    collectorNumber: string;
    rarity: string;
    colors: string[];
    priceUsd: number | null;
    imageUrl: string | null;
    /** Quantas cópias existem na sua coleção, somando impressões e idiomas. */
    ownedQuantity: number;
}

/** A edição aberta: o resumo da família e todas as cartas dela. */
export interface SetBinderDto extends CollectionSetDto {
    cards: SetBinderCardDto[];
}
