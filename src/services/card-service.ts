import axios from 'axios';
import type { ScryfallCard } from '../interfaces/card-interface.js';

const SCRYFALL_API = "https://api.scryfall.com/cards";

async function getCardByName(name: string) {
    try {
        const query = `${name} lang:pt`;
        const encodedQuery = encodeURIComponent(query);
        
        const response = await axios.get(`${SCRYFALL_API}/search?q=${encodedQuery}`);
        const cardsList = response.data.data;

        if (!cardsList || cardsList.length === 0) {
             throw new Error("Nenhuma carta encontrada.");
        }

        const card: ScryfallCard = cardsList[0];

        let finalImage = "Imagem não disponível";
        if (card.image_uris?.normal) finalImage = card.image_uris.normal;
        else if (card.card_faces?.[0]?.image_uris?.normal) finalImage = card.card_faces[0].image_uris.normal;

        const finalName = card.printed_name || card.name;
        const finalType = card.printed_type_line || card.type_line;
        const finalDescription = card.printed_text || card.oracle_text;

        return {
            id: card.id,
            name: finalName,
            mana: card.mana_cost,
            type: finalType,
            description: finalDescription, 
            imageUrl: finalImage,
            priceUSD: card.prices?.usd
        };

    } catch (error: any) {
        throw new Error(`Erro: ${error.message}`);
    }
}

export default {
    getCardByName
};