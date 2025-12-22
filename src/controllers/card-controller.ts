import type { Request, Response, NextFunction } from 'express';
import cardService from '../services/card-service.js';

async function getCardByName(req: Request, res: Response, next: NextFunction) {
    try {
        const cardName = req.query.name as string;

        if (!cardName) {
            res.status(400).json({ message: "Nome da carta é obrigatório" });
            return;
        }

        const card = await cardService.getCardByName(cardName);
        res.json(card);
    } catch (error: any) {
        if (error.message === "Carta não encontrada no Scryfall.") {
            res.status(404).json({ message: error.message });
        } else {
            next(error);
        }
    }
}

async function getImageCard(req: Request, res: Response, next: NextFunction) {
    try {
        const cardName = req.query.name as string;
        if (!cardName) {
            res.status(400).json({ message: "Nome da carta é obrigatório" });
            return;
        }
        const imageUrl = await cardService.getImageCard(cardName);
        res.json({ imageUrl });
    }
    catch (error: any) {
        next(error);
    }
}

export default {
    getCardByName,
    getImageCard
};