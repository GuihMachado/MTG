import type { Request, Response, NextFunction } from 'express';
import collectionService from '../services/collection-service.js';
import deckService from '../services/deck-service.js';
import type { ImportItem, ImportPayload } from '../interfaces/collection-interface.js';

/** A coleção é sempre do dono do token: id de usuário não vem do corpo. */
function currentUser(req: Request): number {
    const id = req.user?.id;
    if (!id) throw new Error("Faça login para continuar.");
    return id;
}

async function getCollection(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await collectionService.getCollection(currentUser(req)));
    } catch (error) {
        next(error);
    }
}

/** As coleções (famílias de edição) que existem na estante do usuário. */
async function getSets(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await collectionService.listSets(currentUser(req)));
    } catch (error) {
        next(error);
    }
}

/** Uma coleção aberta como fichário — aceita o código da família ou de um filho. */
async function getSetBinder(req: Request, res: Response, next: NextFunction) {
    try {
        const code = String(req.params.code ?? '').trim();

        if (!code) {
            res.status(400).json({ message: "Diga qual coleção abrir." });
            return;
        }

        res.json(await collectionService.getSetBinder(currentUser(req), code));
    } catch (error) {
        next(error);
    }
}

async function addEntry(req: Request, res: Response, next: NextFunction) {
    try {
        const entry = await collectionService.addEntry(currentUser(req), req.body ?? {});
        res.status(201).json(entry);
    } catch (error) {
        next(error);
    }
}

async function updateEntry(req: Request, res: Response, next: NextFunction) {
    try {
        const quantity = Number(req.body?.quantity);

        if (!Number.isFinite(quantity)) {
            res.status(400).json({ message: "Quantidade inválida." });
            return;
        }

        const entry = await collectionService.setQuantity(
            currentUser(req),
            String(req.params.id),
            quantity,
        );

        // Quantidade zero apagou a entrada — 204 diz isso sem inventar corpo.
        if (!entry) {
            res.status(204).send();
            return;
        }

        res.json(entry);
    } catch (error) {
        next(error);
    }
}

async function removeEntry(req: Request, res: Response, next: NextFunction) {
    try {
        await collectionService.removeEntry(currentUser(req), String(req.params.id));
        res.status(204).send();
    } catch (error) {
        next(error);
    }
}

/**
 * Importar é a operação mais destrutiva desta feature: cem cartas somadas à
 * coleção por engano não têm desfazer óbvio. Por isso o destino vem explícito
 * no corpo — nunca por padrão.
 */
async function importList(req: Request, res: Response, next: NextFunction) {
    try {
        const payload = (req.body ?? {}) as ImportPayload;
        const items = sanitizeItems(payload.items);

        if (items.length === 0) {
            res.status(400).json({ message: "Nada para importar." });
            return;
        }

        if (payload.destination === 'collection') {
            res.json({
                destination: 'collection',
                collection: await collectionService.importToCollection(currentUser(req), items),
            });
            return;
        }

        if (payload.destination === 'deck' && typeof payload.deckId === 'string' && payload.deckId) {
            const deck = await deckService.replaceDeckList(currentUser(req), payload.deckId, items);
            res.json({ destination: 'deck', deck });
            return;
        }

        if (payload.destination === 'deck') {
            const deck = await deckService.createDeckFromImport(currentUser(req), {
                colors: payload.colors,
                deckName: payload.deckName,
                commanderScryfallId: payload.commanderScryfallId,
                items,
            });
            res.status(201).json({ destination: 'deck', deck });
            return;
        }

        res.status(400).json({ message: "Diga se a lista vira deck ou vai para a coleção." });
    } catch (error) {
        next(error);
    }
}

function sanitizeItems(items: ImportItem[] | undefined): ImportItem[] {
    return (items ?? [])
        .filter(item => typeof item?.scryfallId === 'string' && item.scryfallId.length > 0)
        .map(item => ({
            scryfallId: item.scryfallId,
            quantity: Math.max(1, Math.trunc(Number(item.quantity) || 1)),
            foil: item.foil === true,
            section: typeof item.section === 'string' ? item.section : 'main',
        }));
}

async function refreshPrices(req: Request, res: Response, next: NextFunction) {
    try {
        res.json(await collectionService.refreshPrices(currentUser(req)));
    } catch (error) {
        next(error);
    }
}

export default {
    getCollection,
    getSets,
    getSetBinder,
    addEntry,
    updateEntry,
    removeEntry,
    importList,
    refreshPrices,
};
