import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import morgan from 'morgan';
import helmet from 'helmet';
import userRouter from './routers/user-router.js';
import authRouter from './routers/auth-router.js';

const app = express();

app.use(morgan("tiny")); // Modo de log
app.use(cors()); // Habilita CORS
app.use(helmet()); // Segurança
app.use(express.json()); // Parse JSON bodies

app.use('/users', userRouter);
app.use('/auth', authRouter);

app.use((req: Request, res: Response, next: NextFunction) => {
    res.send('Hello World!');
})

app.use((error: Error, req: Request, res: Response, next: NextFunction) => {
    res.status(500).json({ message: error.message });
})



export default app;