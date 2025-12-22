import Express from "express";
import cardController from "../controllers/card-controller.js";

const router = Express.Router();

router.get('/search', cardController.getCardByName);
router.get('/image', cardController.getImageCard);


export default router;