import type { Request, Response, NextFunction } from 'express';
import deckService from '../services/deck-service.js';

function currentUser(req: Request): number {
    const id = req.user?.id;
    if (!id) throw new Error("Faça login para continuar.");
    return id;
}

async function listDecks(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await deckService.listDecks(currentUser(req)));
    } catch (error) {
        next(error);
    }
}

async function getDeck(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await deckService.getDeck(currentUser(req), String(req.params.id)));
    } catch (error: any) {
        // Deck de outro usuário e deck inexistente respondem igual: quem não é
        // dono não descobre nem que o id existe.
        if (error?.message === "Deck não encontrado.") {
            res.status(404).json({ message: error.message });
            return;
        }
        next(error);
    }
}

async function createDeck(req: Request, res: Response, next: NextFunction) {
    try {
        const deck = await deckService.createDeck(currentUser(req), req.body ?? {});
        res.status(201).json(deck);
    } catch (error) {
        next(error);
    }
}

async function renameDeck(req: Request, res: Response, next: NextFunction) {
    try {
        const deck = await deckService.renameDeck(
            currentUser(req),
            String(req.params.id),
            String(req.body?.name ?? ''),
        );
        res.json(deck);
    } catch (error) {
        next(error);
    }
}

async function removeDeck(req: Request, res: Response, next: NextFunction) {
    try {
        await deckService.removeDeck(currentUser(req), String(req.params.id));
        res.status(204).send();
    } catch (error) {
        next(error);
    }
}

export default { listDecks, getDeck, createDeck, renameDeck, removeDeck };
