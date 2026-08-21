import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import morgan from 'morgan';
import helmet from 'helmet';
import userRouter from './routers/user-router.js';
import authRouter from './routers/auth-router.js';
import cardRouter from './routers/card-router.js';
import matchRouter from './routers/match-router.js';
import { authenticate } from './middlewares/auth-middleware.js';

const app = express();

app.use(morgan("tiny"));
app.use(cors());
app.use(helmet());
app.use(express.json());

// Só o login e o cadastro ficam abertos; o resto exige token válido.
app.use('/auth', authRouter);

app.use('/users', authenticate, userRouter);
app.use('/mtg', authenticate, cardRouter);
app.use('/match', authenticate, matchRouter);

app.use((req: Request, res: Response, next: NextFunction) => {
    res.status(404).json({ message: "Rota não encontrada." });
})

app.use((error: Error, req: Request, res: Response, next: NextFunction) => {
    res.status(500).json({ message: error.message });
})



export default app;