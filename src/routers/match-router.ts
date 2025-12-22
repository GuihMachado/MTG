import Express from "express";
import matchController from "../controllers/match-controller.js";

const router = Express.Router();

router.get('/', matchController.getMatches);
router.get('/:id', matchController.getMatchById);
router.post('/start', matchController.startMatch);
router.patch('/finish/:id', matchController.finishMatch);
router.get('/user/:userId', matchController.getMatchesByUserId);
router.get('/user/:userId/recent-decks', matchController.getRecentDecks);
router.get('/ranking', matchController.getRanking);

export default router;