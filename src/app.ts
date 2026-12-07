import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import morgan from 'morgan';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import userRouter from './routers/user-router.js';
import authRouter from './routers/auth-router.js';
import cardRouter from './routers/card-router.js';
import matchRouter from './routers/match-router.js';
import houseRulesRouter from './routers/house-rules-router.js';
import collectionRouter from './routers/collection-router.js';
import deckRouter from './routers/deck-router.js';
import playgroupRouter from './routers/playgroup-router.js';
import inviteRouter from './routers/invite-router.js';
import uxEventRouter from './routers/ux-event-router.js';
import { authenticate } from './middlewares/auth-middleware.js';
import { SESSION_TOKEN_HEADER } from './config/jwt.js';

const app = express();

// Atrás do proxy do host (Render etc.) o IP real vem no X-Forwarded-For;
// sem isso o rate limit contaria todo mundo como um único cliente.
app.set('trust proxy', 1);

// Em produção o CORS fica restrito à origem do front (FRONTEND_URL aceita
// uma lista separada por vírgula); sem a variável, segue aberto para o dev local.
const allowedOrigins = (process.env.FRONTEND_URL ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

app.use(morgan("tiny"));
// O token renovado da sessão deslizante volta num cabeçalho próprio; sem o
// exposedHeaders o navegador o esconde do front em chamada de outra origem.
app.use(cors({
    ...(allowedOrigins.length > 0 ? { origin: allowedOrigins } : {}),
    exposedHeaders: [SESSION_TOKEN_HEADER],
}));
app.use(helmet());
// O padrão do express.json é 100kb — o ícone de perfil vai como data URL no
// corpo do PUT /users/:id (o controller ainda impõe o teto real de ~1 MB).
app.use(express.json({ limit: '2mb' }));

// Login, cadastro e recuperação de PIN são as únicas rotas abertas — e as
// que valem força bruta, então ganham limite por IP. O PIN ainda trava a conta
// depois de 5 erros (auth-service), o que segura quem troca de IP.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Muitas tentativas. Aguarde alguns minutos e tente de novo." }
});

// Só /auth fica aberto; o resto exige token de sessão válido.
app.use('/auth', authLimiter, authRouter);

app.use('/users', authenticate, userRouter);
app.use('/mtg', authenticate, cardRouter);
app.use('/match', authenticate, matchRouter);
app.use('/house-rules', authenticate, houseRulesRouter);
app.use('/collection', authenticate, collectionRouter);
app.use('/decks', authenticate, deckRouter);
app.use('/playgroups', authenticate, playgroupRouter);
// A prévia do convite é aberta (com limite próprio); aceitar exige sessão.
app.use('/invites', inviteRouter);
// Medição anônima de uso: aberta, com limite próprio (ux-event-router).
app.use('/events', uxEventRouter);

app.use((req: Request, res: Response, next: NextFunction) => {
    res.status(404).json({ message: "Rota não encontrada." });
})

app.use((error: Error, req: Request, res: Response, next: NextFunction) => {
    res.status(500).json({ message: error.message });
})



export default app;
