import Express from "express";
import deckController from "../controllers/deck-controller.js";

const router = Express.Router();

// Rotas literais precisam vir antes de '/:id', senão o Express as captura como id.
router.get('/', deckController.listDecks);
router.post('/', deckController.createDeck);
router.get('/table', deckController.tableDecks);
router.post('/player/:userId', deckController.createDeckFor);
router.get('/:id', deckController.getDeck);
router.patch('/:id', deckController.updateDeck);
router.delete('/:id', deckController.removeDeck);

export default router;
