import Express from "express";
import deckController from "../controllers/deck-controller.js";
import { requirePlaygroup } from "../middlewares/playgroup-middleware.js";

const router = Express.Router();

// Rotas literais precisam vir antes de '/:id', senão o Express as captura como id.
router.get('/', deckController.listDecks);
router.post('/', deckController.createDeck);
// Os decks da mesa e o deck rápido do assento ficam no playgroup ativo;
// o resto de /decks é dado de cartas, da pessoa.
router.get('/table', requirePlaygroup, deckController.tableDecks);
router.post('/player/:userId', requirePlaygroup, deckController.createDeckFor);
router.get('/:id', deckController.getDeck);
router.patch('/:id', deckController.updateDeck);
router.delete('/:id', deckController.removeDeck);

export default router;
