import Express from "express";
import matchController from "../controllers/match-controller.js";

const router = Express.Router();

// Rotas literais precisam vir antes de '/:id', senão o Express as captura como id.
router.get('/', matchController.getMatches);
router.get('/ranking', matchController.getRanking);
router.get('/user/:userId', matchController.getMatchesByUserId);
router.get('/user/:userId/recent-decks', matchController.getRecentDecks);
router.get('/user/:userId/stats', matchController.getUserStats);
router.post('/start', matchController.startMatch);
router.patch('/finish/:id', matchController.finishMatch);
router.put('/:id/table', matchController.saveTable);
router.get('/:id', matchController.getMatchById);

export default router;
