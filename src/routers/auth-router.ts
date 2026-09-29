import Express from "express";
import authController from "../controllers/auth-controller.js";
import { authenticate, authenticateSetPin } from "../middlewares/auth-middleware.js";

const router = Express.Router();

router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/forgot-pin', authController.forgotPin);
// Depois do login com o PIN temporário: só aceita o token curto de criar PIN.
router.post('/set-pin', authenticateSetPin, authController.setPin);
// Troca com a sessão aberta: exige o PIN atual.
router.post('/change-pin', authenticate, authController.changePin);

export default router;
