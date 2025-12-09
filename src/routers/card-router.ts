import Express from "express";
import authController from "../controllers/auth-controller.js";
import cardController from "../controllers/card-controller.js";

const router = Express.Router();

router.get('/search', cardController.getCardByName);


export default router;