import Express from "express";
import deckController from "../controllers/deck-controller.js";

const router = Express.Router();

router.get('/', deckController.listDecks);
router.post('/', deckController.createDeck);
router.get('/:id', deckController.getDeck);
router.patch('/:id', deckController.renameDeck);
router.delete('/:id', deckController.removeDeck);

export default router;
