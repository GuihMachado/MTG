import type { Request, Response, NextFunction } from 'express';
import deckService from '../services/deck-service.js';
import type { DeckPayload } from '../interfaces/collection-interface.js';

function currentUser(req: Request): number {
    const id = req.user?.id;
    if (!id) throw new Error("Faça login para continuar.");
    return id;
}

/** Só os três campos do formulário passam; o dono nunca vem do corpo. */
function deckPayload(body: unknown): DeckPayload {
    const source = (body ?? {}) as Record<string, unknown>;
    return {
        name: typeof source.name === 'string' ? source.name : undefined,
        commanderScryfallId:
            typeof source.commanderScryfallId === 'string' && source.commanderScryfallId
                ? source.commanderScryfallId
                : undefined,
        colors:
            Array.isArray(source.colors) || typeof source.colors === 'string'
                ? (source.colors as string[] | string)
                : undefined,
    };
}

async function listDecks(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await deckService.listDecks(currentUser(req)));
    } catch (error) {
        next(error);
    }
}

/** Os decks que podem ir à mesa, de todas as contas ativas (deck emprestado incluso). */
async function tableDecks(req: Request, res: Response, next: NextFunction) {
    try {
        currentUser(req);
        res.json(await deckService.tableDecks(req.playgroup?.id));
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
        const deck = await deckService.createDeck(currentUser(req), deckPayload(req.body));
        res.status(201).json(deck);
    } catch (error) {
        next(error);
    }
}

/** O deck rápido do assento: nasce na conta do jogador da URL. */
async function createDeckFor(req: Request, res: Response, next: NextFunction) {
    try {
        currentUser(req);
        const ownerId = Number(req.params.userId);

        if (!Number.isInteger(ownerId) || ownerId <= 0) {
            res.status(400).json({ message: "Jogador inválido." });
            return;
        }

        res.status(201).json(await deckService.createDeckFor(ownerId, deckPayload(req.body), req.playgroup?.id));
    } catch (error) {
        next(error);
    }
}

async function updateDeck(req: Request, res: Response, next: NextFunction) {
    try {
        const deck = await deckService.updateDeck(
            currentUser(req),
            String(req.params.id),
            deckPayload(req.body),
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

export default { listDecks, tableDecks, getDeck, createDeck, createDeckFor, updateDeck, removeDeck };
