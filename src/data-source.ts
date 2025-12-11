import "reflect-metadata";
import { DataSource } from "typeorm";
import { User } from "./models/user.js"
import dotenv from 'dotenv';
import { Match } from "./models/match.js";
import { MatchPlayer } from "./models/match-player.js";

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
    entities: [
        User,
        Match,
        MatchPlayer
    ],
    subscribers: [],
    migrations: [],
});