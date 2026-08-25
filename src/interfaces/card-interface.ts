export interface ScryfallCardFace {
    name: string;
    printed_name?: string;
    mana_cost?: string;
    type_line?: string;
    printed_type_line?: string;
    oracle_text?: string;
    printed_text?: string;
    power?: string;
    toughness?: string;
    colors?: string[];
    artist?: string;
    image_uris?: ScryfallImageUris;
}

export interface ScryfallImageUris {
    small?: string;
    normal?: string;
    large?: string;
    art_crop?: string;
    border_crop?: string;
}

export interface ScryfallCard {
    id: string;
    /** Identifica a carta independente da impressão — é a chave do casamento
     *  deck × coleção: uma Sol Ring de qualquer edição serve para qualquer deck. */
    oracle_id?: string;
    name: string;
    printed_name?: string; // nome da impressão traduzida

    lang?: string;
    mana_cost?: string;

    type_line?: string;
    printed_type_line?: string; // tipo traduzido

    oracle_text?: string;
    printed_text?: string; // texto traduzido

    power?: string;
    toughness?: string;

    set?: string;
    set_name?: string;
    collector_number?: string;
    released_at?: string;
    /** ['nonfoil','foil','etched'] — diz se a impressão existe em foil. */
    finishes?: string[];
    rarity?: string;
    artist?: string;
    colors?: string[];
    color_identity?: string[];

    image_uris?: ScryfallImageUris;
    card_faces?: ScryfallCardFace[];

    /** A Scryfall não publica preço em BRL: só usd/eur/tix, e qualquer um
     *  deles pode vir null. */
    prices?: {
        usd?: string | null;
        usd_foil?: string | null;
        usd_etched?: string | null;
        eur?: string | null;
        eur_foil?: string | null;
        tix?: string | null;
    }

    keywords?: string[];
}

/**
 * Uma face da carta, já em um idioma. O texto de oráculo vem quebrado em
 * linhas de regra porque é assim que a carta é lida — um parágrafo corrido
 * perde a separação entre habilidades.
 */
export interface CardFaceDto {
    name: string;
    typeLine: string;
    /** null na face transformada, que não tem custo próprio. */
    manaCost: string | null;
    oracleLines: string[];
    power: string | null;
    toughness: string | null;
    /** Identidade de cor da face, para a camada de luz da tela. */
    colors: string[];
    /** Arte e carta impressa da face; ausentes caem no nível da carta. */
    artCropUrl: string | null;
    imageUrl: string | null;
}

export interface CardDto {
    /** Nome no idioma de `faces` (impressão PT-BR quando existe). */
    name: string;
    englishName: string;
    imageUrl: string;
    artCropUrl: string;
    setCode: string;
    collectorNumber: string;
    rarity: string;
    artist: string;
    /**
     * Faces no idioma preferido (português impresso ou traduzido). Quando não
     * há impressão PT-BR nem tradução disponível, é igual a `facesEn` — e
     * `language` diz 'en', para a tela não prometer português que não tem.
     */
    faces: CardFaceDto[];
    /** Faces no original em inglês; a aba de idioma alterna entre as duas. */
    facesEn: CardFaceDto[];
    /** true = tradução automática, não impressão em português. */
    translated: boolean;
    language: 'pt' | 'en';
}

/**
 * Uma edição, como a Scryfall publica em `/sets`. O que interessa aqui é o
 * parentesco: "The Hobbit" não é uma edição, são três (`hob` + `hoc` + tokens),
 * e o usuário chama o conjunto inteiro de coleção.
 */
export interface ScryfallSet {
    code: string;
    name: string;
    /** Código da edição-mãe; ausente na cabeça da família. Pode ter dois níveis. */
    parent_set_code?: string;
    set_type: string;
    /** Impressões, não cartas distintas — inclui borderless, showcase, promo. */
    card_count?: number;
    released_at?: string;
    icon_svg_uri?: string;
    digital?: boolean;
}
