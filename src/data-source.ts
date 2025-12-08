import "reflect-metadata";
import { DataSource } from "typeorm";
import { Client } from "./models/client.js"
import dotenv from 'dotenv';

dotenv.config();

export const AppDataSource = new DataSource({
    type: "mysql",
    host: "localhost",
    port: 3306,
    username: process.env.DB_USER || "root", 
    password: process.env.DB_PASSWORD || "root",
    database: "mtg_db",
    synchronize: true,
    logging: false,
    entities: [Client],
    subscribers: [],
    migrations: [],
});