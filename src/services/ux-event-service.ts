import { AppDataSource } from "../data-source.js";
import { UxEvent } from "../models/ux-event.js";

/**
 * Os únicos eventos aceitos. Cada um responde a uma métrica de
 * docs/ux/metrics-mtg-track.md (MTG-ui); nome fora da lista é descartado, para
 * a tabela não virar depósito de qualquer coisa que o front mande.
 */
export const UX_EVENT_NAMES = new Set([
    "tela_vista",
    "vida_ajustada",
    "jogador_eliminado",
    "jogador_revivido",
    "montagem_iniciada",
    "partida_iniciada",
    "partida_encerrada",
    "mesa_restaurada",
    "mesa_salva",
    "cadastro_concluido",
    "pin_criado",
    "pin_temporario_pedido",
    "playgroup_criado",
    "convite_compartilhado",
    "busca_carta",
    "erro_mostrado",
    "web_vital",
]);

export const MAX_EVENTS_PER_BATCH = 50;
const MAX_PROPS = 8;
const MAX_TEXT = 40;
const SESSION_PATTERN = /^[0-9a-f-]{8,36}$/i;
const ROUTE_PATTERN = /^\/[a-z0-9\-/:]{0,79}$/i;
const PROP_KEY_PATTERN = /^[a-z_]{1,24}$/;
/** Relógio do aparelho errado não pode jogar o evento para outro mês. */
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

export class UxEventError extends Error {}

interface IncomingEvent {
    name?: unknown;
    route?: unknown;
    at?: unknown;
    props?: unknown;
}

/** Só valores planos e curtos: texto livre poderia carregar nome ou e-mail. */
function cleanProps(raw: unknown): Record<string, string | number | boolean> {
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== "object" || Array.isArray(raw)) throw new UxEventError("props inválidas.");

    const entries = Object.entries(raw as Record<string, unknown>);
    if (entries.length > MAX_PROPS) throw new UxEventError("props demais.");

    const clean: Record<string, string | number | boolean> = {};
    for (const [key, value] of entries) {
        if (!PROP_KEY_PATTERN.test(key)) throw new UxEventError(`prop inválida: ${key}.`);
        if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
        else if (typeof value === "boolean") clean[key] = value;
        else if (typeof value === "string" && value.length <= MAX_TEXT && !value.includes("@")) clean[key] = value;
        else throw new UxEventError(`valor inválido em ${key}.`);
    }
    return clean;
}

function clampTime(raw: unknown, now: number): Date {
    const at = typeof raw === "number" ? raw : NaN;
    if (!Number.isFinite(at) || Math.abs(at - now) > MAX_CLOCK_SKEW_MS) return new Date(now);
    return new Date(at);
}

/**
 * Valida o lote inteiro e grava só os eventos conhecidos. Um lote malformado é
 * recusado por completo (400); um nome desconhecido é só ignorado, para um
 * front mais novo não perder o lote contra uma API mais velha.
 */
export async function recordEvents(body: unknown): Promise<number> {
    if (!body || typeof body !== "object") throw new UxEventError("Corpo inválido.");
    const { session, events } = body as { session?: unknown; events?: unknown };

    if (typeof session !== "string" || !SESSION_PATTERN.test(session)) throw new UxEventError("session inválida.");
    if (!Array.isArray(events) || events.length === 0) throw new UxEventError("events vazio.");
    if (events.length > MAX_EVENTS_PER_BATCH) throw new UxEventError("events demais.");

    const now = Date.now();
    const rows: Partial<UxEvent>[] = [];
    for (const raw of events as IncomingEvent[]) {
        if (!raw || typeof raw !== "object") throw new UxEventError("Evento inválido.");
        if (typeof raw.name !== "string") throw new UxEventError("Evento sem nome.");
        const route = raw.route === undefined || raw.route === null ? null : raw.route;
        if (route !== null && (typeof route !== "string" || !ROUTE_PATTERN.test(route))) {
            throw new UxEventError("route inválida.");
        }
        const props = cleanProps(raw.props);
        if (!UX_EVENT_NAMES.has(raw.name)) continue;
        rows.push({ name: raw.name, route, session, props, occurredAt: clampTime(raw.at, now) });
    }

    if (rows.length > 0) await AppDataSource.getRepository(UxEvent).insert(rows);
    return rows.length;
}
