import Express from "express";
import matchController from "../controllers/match-controller.js";

const router = Express.Router();

router.get('/', matchController.getMatches);
router.get('/:id', matchController.getMatchById);
router.post('/start', matchController.startMatch);
router.patch('/finish/:id', matchController.finishMatch);

export default router;