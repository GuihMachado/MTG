import Express from "express";
import houseRulesController from "../controllers/house-rules-controller.js";
import { requirePlaygroup } from "../middlewares/playgroup-middleware.js";

const router = Express.Router();

// As Regras da Casa são uma por playgroup (a do playgroup ativo).
router.get('/', requirePlaygroup, houseRulesController.getRules);
router.put('/', requirePlaygroup, houseRulesController.updateRules);
router.post('/reset', requirePlaygroup, houseRulesController.resetRules);

export default router;
