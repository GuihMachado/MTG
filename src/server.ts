import "reflect-metadata";
import dotenv from 'dotenv';
import { AppDataSource } from "./data-source.js";
import app from './app.js';
import mysql from 'mysql2/promise'; 

dotenv.config();

const PORT: number = parseInt(`${process.env.PORT || 3000}`);

async function startServer() {
    try {
        const connection = await mysql.createConnection({
            host: process.env.DB_HOST || "localhost",
            user: process.env.DB_USER || "root",
            password: process.env.DB_PASSWORD || "root",
        });

        await connection.query(`CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME || 'mtg_db'}\`;`);
        
        await connection.end();

        console.log("✅ Banco de dados verificado/criado com sucesso.");

        await AppDataSource.initialize();
        console.log("📦 TypeORM conectado e tabelas sincronizadas!");

        app.listen(PORT, () => {
            console.log(`🚀 Server is running at port ${PORT}`);
        });

    } catch (error) {
        console.error("❌ Erro fatal ao iniciar o servidor:", error);
    }
}

startServer();