import axios from 'axios';
import type { ScryfallCard } from '../interfaces/card-interface.js';
import { translateCardText } from '../utils/translate-card.js';

const SCRYFALL_API = "https://api.scryfall.com/cards";

function formatScryfallCard(card: ScryfallCard) {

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
        priceUSD: card.prices?.usd,
        isPortuguese: !!card.printed_name 
    };
}

async function getCardByName(name: string) {
    try {
        const queryPT = `${name} lang:pt`;
        const encodedQueryPT = encodeURIComponent(queryPT);
        const responsePT = await axios.get(`${SCRYFALL_API}/search?q=${encodedQueryPT}`);
        
        return formatScryfallCard(responsePT.data.data[0]);

    } catch (error: any) {
        if (!error.response || error.response.status !== 404) {
            throw new Error(`Erro de comunicação: ${error.message}`);
        }

        try {
            const encodedQueryEN = encodeURIComponent(name);
            const responseEN = await axios.get(`${SCRYFALL_API}/search?q=${encodedQueryEN}`);
            const formattedCard = formatScryfallCard(responseEN.data.data[0]);

            if (!formattedCard.description) throw new Error("Erro ao formatar carta.");

            return translateCardText(formattedCard.description).then(translation => {
                return {
                    ...formattedCard,
                    descriptionTranslated: translation.translated
                };
            });

        } catch (errorEN: any) {
            if (errorEN.response && errorEN.response.status === 404) {
                throw new Error("Carta não encontrada (nem em Português, nem em Inglês).");
            }
            throw new Error(`Erro ao buscar carta: ${errorEN.message}`);
        }
    }
}

export default {
    getCardByName
};