import "reflect-metadata";
import { DataSource } from "typeorm";
import { User } from "./models/user.js"
import dotenv from 'dotenv';
import { Match } from "./models/match.js";
import { MatchPlayer } from "./models/match-player.js";
import { HouseRules } from "./models/house-rules.js";
import { CollectionEntry } from "./models/collection-entry.js";
import { Deck } from "./models/deck.js";
import { DeckCard } from "./models/deck-card.js";
import { Playgroup } from "./models/playgroup.js";
import { PlaygroupMember } from "./models/playgroup-member.js";
import { UxEvent } from "./models/ux-event.js";

dotenv.config();

// Provedores gerenciados (Neon, Supabase, Railway) entregam a conexão como uma
// única URL. Localmente continua valendo host/porta/usuário separados.
const databaseUrl = process.env.DATABASE_URL;

// Postgres gerenciado só aceita conexão sobre TLS, e o certificado é da CA do
// provedor — daí o rejectUnauthorized: false. Em localhost não há TLS nenhum.
const useSsl = databaseUrl ? process.env.DB_SSL !== "false" : process.env.DB_SSL === "true";

export const AppDataSource = new DataSource({
    type: "postgres",
    ...(databaseUrl
        ? { url: databaseUrl }
        : {
            host: process.env.DB_HOST || "localhost",
            port: parseInt(`${process.env.DB_PORT || 5432}`),
            username: process.env.DB_USER || "postgres",
            password: process.env.DB_PASSWORD || "postgres",
            database: process.env.DB_NAME || "mtg_db",
        }),
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    // O free tier costuma limitar conexões simultâneas; um pool enxuto evita
    // estourar a cota com o servidor reiniciando.
    extra: { max: parseInt(`${process.env.DB_POOL_MAX || 5}`) },
    // Ligado por padrão só no desenvolvimento. Em produção fica desligado a
    // menos que DB_SYNCHRONIZE=true seja passado de propósito (ex.: o primeiro
    // boot contra um banco vazio, para criar o schema).
    synchronize: process.env.DB_SYNCHRONIZE !== undefined
        ? process.env.DB_SYNCHRONIZE === "true"
        : process.env.NODE_ENV !== "production",
    logging: false,
    entities: [
        User,
        Match,
        MatchPlayer,
        HouseRules,
        CollectionEntry,
        Deck,
        DeckCard,
        Playgroup,
        PlaygroupMember,
        UxEvent
    ],
    subscribers: [],
    migrations: [],
});
