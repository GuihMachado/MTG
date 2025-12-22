import axios from 'axios';
import type { ScryfallCard } from '../interfaces/card-interface.js';
import { translateCardText } from '../utils/translate-card.js';

const SCRYFALL_API = "https://api.scryfall.com/cards";

function formatScryfallCard(card: ScryfallCard) {
    const encodedName = encodeURIComponent(card.name);
    const finalImage = `https://api.scryfall.com/cards/named?format=image&exact=${encodedName}`;

    const finalName = card.printed_name || card.name;
    const finalType = card.printed_type_line || card.type_line;

    let finalDescription = card.printed_text || card.oracle_text;

    if (!finalDescription && card.card_faces) {
        finalDescription = card.card_faces
            .map(face => {
                return `${face.name}\n${face.oracle_text}`;
            })
            .join('\n\n--------------------\n\n');
    }

    return {
        id: card.id,
        name: finalName,
        mana: card.mana_cost,
        type: finalType,
        description: finalDescription,
        imageUrl: finalImage,
        priceUSD: card.prices?.usd
    };
}

async function getCardByName(name: string) {
    try {
        const responsePT = await axios.get(`${SCRYFALL_API}/search`, {
            params: {
                q: `!"${name}" lang:pt`,
                unique: 'prints'
            }
        });
        
        return formatScryfallCard(responsePT.data.data[0]);

    } catch (error: any) {
        try {
            const responseEN = await axios.get(`${SCRYFALL_API}/named`, {
                params: {
                    fuzzy: name
                }
            });

            const formattedCard = formatScryfallCard(responseEN.data);

            if (!formattedCard.description) return formattedCard;

            const translation = await translateCardText(formattedCard.description);
            return {
                ...formattedCard,
                descriptionTranslated: translation.translated
            };
        } catch (errorEN: any) {
            if (errorEN.response && errorEN.response.status === 404) {
                throw new Error("Carta não encontrada (nem em Português, nem em Inglês).");
            }
            throw new Error(`Erro ao buscar carta: ${errorEN.message}`);
        }
    }
}

async function getImageCard(name: string) {
    try {
        const response = await axios.get(`${SCRYFALL_API}/named`, {
            params: {
                fuzzy: name
            }
        });

        const card: ScryfallCard = response.data;
        return card.image_uris?.art_crop;
        
    } catch (error: any) {
        throw new Error(`Erro ao buscar imagem da carta: ${error.message}`);
    }
}

export default {
    getCardByName,
    getImageCard
};