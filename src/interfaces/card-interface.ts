export interface ScryfallCard {
    id: string;
    name: string;
    printed_name?: string; // <--- O CAMPO MÁGICO
    
    mana_cost?: string;
    
    type_line: string;
    printed_type_line?: string; // Tipo traduzido

    oracle_text?: string;
    printed_text?: string; // Texto traduzido

    image_uris?: {
        small: string;
        normal: string;
        large: string;
        art_crop: string;
        border_crop: string;
    };
    
    card_faces?: {
        name: string;
        printed_name?: string; // Face traduzida
        image_uris?: {
            normal: string;
        };
        oracle_text: string;
        mana_cost?: string;
        type_line: string;
    }[]; 
    
    prices?: {
        usd: string;
        eur: string;
    }

    keywords?: string[];
}