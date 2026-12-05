import Express from "express";
import matchController from "../controllers/match-controller.js";
import { requirePlaygroup } from "../middlewares/playgroup-middleware.js";

const router = Express.Router();

// Rotas literais precisam vir antes de '/:id', senão o Express as captura como id.
// requirePlaygroup: rotas que leem ou gravam no playgroup ativo. As rotas por
// id conferem a filiação no playgroup da própria partida (no service), e o
// total geral é da conta, somando os playgroups atuais.
router.get('/', requirePlaygroup, matchController.getMatches);
router.get('/ranking', requirePlaygroup, matchController.getRanking);
router.get('/total', matchController.getTotal);
router.get('/user/:userId', requirePlaygroup, matchController.getMatchesByUserId);
router.get('/user/:userId/recent-decks', requirePlaygroup, matchController.getRecentDecks);
router.get('/user/:userId/stats', requirePlaygroup, matchController.getUserStats);
router.post('/start', requirePlaygroup, matchController.startMatch);
router.patch('/finish/:id', matchController.finishMatch);
router.put('/:id/table', matchController.saveTable);
router.get('/:id', matchController.getMatchById);

export default router;
