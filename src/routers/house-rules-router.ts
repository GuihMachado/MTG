import Express from "express";
import houseRulesController from "../controllers/house-rules-controller.js";

const router = Express.Router();

router.get('/', houseRulesController.getRules);
router.put('/', houseRulesController.updateRules);
router.post('/reset', houseRulesController.resetRules);

export default router;
