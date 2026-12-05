import Express from "express";
import rateLimit from "express-rate-limit";
import inviteController from "../controllers/invite-controller.js";
import { authenticate } from "../middlewares/auth-middleware.js";

const router = Express.Router();

// A prévia é aberta (quem recebeu o link ainda pode não estar logado), então
// ganha limite por IP: segura quem tenta adivinhar tokens.
const previewLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Muitas tentativas. Aguarde alguns minutos e tente de novo." }
});

router.get('/:token', previewLimiter, inviteController.preview);
router.post('/:token/accept', authenticate, inviteController.accept);

export default router;
