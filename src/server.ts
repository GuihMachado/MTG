import "reflect-metadata";
import dotenv from 'dotenv';
import { AppDataSource } from "./data-source.js";
import app from './app.js';
import { assertMailConfig } from './services/mail-service.js';

dotenv.config();

const PORT: number = parseInt(`${process.env.PORT || 3000}`);

async function startServer() {
    try {
        // Melhor recusar o boot do que subir aceitando tokens forjáveis.
        if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET não definido. Configure a variável de ambiente antes de subir em produção.");
        }

        // Sem Brevo ninguém recebe PIN — nem conta nova, nem quem esqueceu.
        assertMailConfig();

        // Postgres não tem "CREATE DATABASE IF NOT EXISTS": o banco precisa
        // existir antes. Localmente é `createdb mtg_db`; nos provedores
        // gerenciados ele já vem criado junto com a instância.
        await AppDataSource.initialize();
        console.log("📦 TypeORM conectado e tabelas sincronizadas!");

        app.listen(PORT, () => {
            console.log(`🚀 Server is running at port ${PORT}`);
        });

    } catch (error) {
        console.error("❌ Erro fatal ao iniciar o servidor:", error);
        // Sair com código de erro deixa o host (Render etc.) reiniciar e
        // acusar o deploy quebrado, em vez de manter um processo zumbi no ar.
        process.exit(1);
    }
}

startServer();
