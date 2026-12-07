import Express, { type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { recordEvents, UxEventError } from "../services/ux-event-service.js";

const router = Express.Router();

// Aberta: a medição é anônima e o front a envia por sendBeacon, que não leva
// cabeçalho de sessão. O limite por IP segura quem tentar encher a tabela;
// o IP só é usado aqui, em memória, e nunca é gravado.
const eventsLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Muitos eventos." },
});

// sendBeacon manda text/plain: é o tipo que não pede preflight de CORS, e um
// beacon não tem como responder a um. O corpo é JSON mesmo assim.
router.post(
    "/",
    eventsLimiter,
    Express.text({ type: "text/plain", limit: "32kb" }),
    async (req: Request, res: Response) => {
        // O helmet põe Cross-Origin-Resource-Policy: same-origin, e o navegador
        // bloqueia a resposta do beacon vindo do front (outra origem). O evento
        // já foi gravado, mas o erro sujaria o console em toda tela.
        res.set("Cross-Origin-Resource-Policy", "cross-origin");
        try {
            const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
            const accepted = await recordEvents(body);
            res.status(202).json({ accepted });
        } catch (error) {
            if (error instanceof UxEventError || error instanceof SyntaxError) {
                res.status(400).json({ message: error.message });
                return;
            }
            throw error;
        }
    },
);

export default router;
