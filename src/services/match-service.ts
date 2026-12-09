import { In, type Relation } from "typeorm";
import { AppDataSource } from "../data-source.js";
import type { CreateMatch, FinishMatch, MatchDeckDto, TableState } from "../interfaces/match-interface.js";
import { MatchPlayer } from "../models/match-player.js";
import { Match } from "../models/match.js";
import { User } from "../models/user.js";
import { Deck } from "../models/deck.js";
import { PlaygroupMember } from "../models/playgroup-member.js";
import { commanderSnapshot, toMatchColors } from "./deck-service.js";
import { isPlaygroupsEnforced } from "../config/playgroups.js";

/** Recorte do histórico (`GET /match/user/:userId`): página e filtros, todos opcionais. */
export interface HistoryPage {
    limit?: number | undefined;
    offset?: number | undefined;
    result?: HistoryResult | undefined;
    /** Já normalizado por `commanderKey`. */
    commander?: string | undefined;
    /** Uuid do deck no assento de `userId` (já validado). */
    deck?: string | undefined;
}

export type HistoryResult = "wins" | "losses" | "fun" | "open";

/**
 * Chave do comandante: sem espaços nas pontas, minúsculas e sem acento — a
 * mesma do `deckKey` do front, para "Édgar Markov" e "edgar markov " casarem.
 */
export function commanderKey(commander: string): string {
    return commander.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Encerramento diferente do que já está gravado. Leva o resultado gravado para
 * a resposta 400: o celular mostra "Outro celular já encerrou esta partida".
 */
export class MatchClosedConflict extends Error {
    constructor(public readonly winnerId: number | null, public readonly closedAt: Date) {
        super("Esta partida já foi encerrada.");
    }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Relações de toda leitura de partida. O dono do deck entra depois, em describeDecks. */
const MATCH_RELATIONS = ["playersConnection", "playersConnection.user", "playersConnection.deck", "winner"];

const SCRYFALL_IMAGE_API = "https://api.scryfall.com/cards/named";

function buildCommanderImageUrl(commander?: string | null) {
    if (!commander) return null;
    return `${SCRYFALL_IMAGE_API}?format=image&version=art_crop&fuzzy=${encodeURIComponent(commander)}`;
}

/**
 * Playgroups: os métodos de lista recebem `playgroupId` (o playgroup ativo,
 * posto pelo requirePlaygroup). Ausente — chave desligada — o caminho é
 * exatamente o de antes da feature. As rotas por id recebem quem chama e,
 * com a chave ligada, conferem a filiação no playgroup da própria partida:
 * fora dele, a resposta é a de partida inexistente.
 */
/**
 * Partida fechada sem vencedor é descartada: não aparece em lista nenhuma
 * (decisão de Guilherme na inspeção da mesa-assento). A linha fica no banco
 * para o encerramento repetido e o conflito entre celulares seguirem valendo,
 * e o GET /match/:id dela ainda responde (a mesa precisa saber que fechou).
 */
function isListed(match: Match): boolean {
    return !(match.closedAt && !match.winner);
}

export class MatchService {
    private matchRepository = AppDataSource.getRepository(Match);

    async getAllMatches(playgroupId?: string) {
        const matches = await this.matchRepository.find({
            ...(playgroupId ? { where: { playgroup: { id: playgroupId } } } : {}),
            relations: MATCH_RELATIONS
        });
        return this.describeDecks(matches.filter(isListed));
    }

    /**
     * Com a chave ligada, a partida só existe para membros atuais do playgroup
     * dela. Partida sem playgroup (só antes da virada) não é de ninguém.
     */
    private async canSee(matchId: number, viewerId?: number): Promise<boolean> {
        if (!isPlaygroupsEnforced()) return true;
        if (viewerId === undefined || !Number.isInteger(matchId)) return false;
        const [row]: { ok: number }[] = await AppDataSource.query(
            `SELECT 1 AS ok FROM matches m
               JOIN playgroup_members pm ON pm.playgroup_id = m.playgroup_id AND pm.user_id = $2
              WHERE m.id = $1`,
            [matchId, viewerId],
        );
        return !!row;
    }

    /** A conta é a própria ou membro atual do playgroup — senão, é como se não existisse. */
    private async isVisibleUser(userId: number, playgroupId: string, viewerId?: number): Promise<boolean> {
        if (userId === viewerId) return true;
        const count = await AppDataSource.getRepository(PlaygroupMember).count({
            where: { playgroup: { id: playgroupId }, user: { id: userId } },
        });
        return count > 0;
    }

    async getMatch(matchId: number, viewerId?: number) {
        if (!(await this.canSee(matchId, viewerId))) return null;
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: MATCH_RELATIONS
        });
        if (!match) return match;
        const [described] = await this.describeDecks([match]);
        return described;
    }

    /**
     * Histórico de `userId`, da partida mais nova para trás (por id). `page`
     * recorta: `result` filtra do ponto de vista de `userId`, `commander`
     * compara com o comandante do assento dele (mesma normalização do
     * `deckKey` do front), `deck` exige esse deck no assento dele, e
     * `offset`/`limit` vêm depois dos filtros. Sem
     * `page`, a lista inteira, como sempre.
     */
    async getMatchesByUser(userId: number, playgroupId?: string, viewerId?: number, page: HistoryPage = {}) {
        if (playgroupId && !(await this.isVisibleUser(userId, playgroupId, viewerId))) return [];
        const { limit, offset = 0, result, commander, deck } = page;

        // Filtrar direto por playersConnection.user.id também filtraria a relação
        // carregada (cada partida viria só com o próprio usuário). Por isso a busca
        // é em duas etapas: primeiro os ids, depois as partidas completas.
        const query = this.matchRepository.createQueryBuilder("match")
            .innerJoin("match.playersConnection", "mp")
            .where("mp.user_id = :userId", { userId });
        if (playgroupId) query.andWhere("match.playgroup_id = :playgroupId", { playgroupId });
        query.andWhere("(match.closed_at IS NULL OR match.winner_id IS NOT NULL)");
        if (result === "wins") query.andWhere("match.winner_id = :userId");
        if (result === "losses") query.andWhere("match.winner_id IS NOT NULL AND match.winner_id <> :userId");
        if (result === "fun") query.andWhere('match."isFun" = true');
        if (result === "open") query.andWhere("match.closed_at IS NULL");
        if (deck) query.andWhere("mp.deck_id = :deck", { deck });
        query.select("match.id", "id").orderBy("match.id", "DESC");

        let ids: number[];
        if (commander) {
            // Sem acento no Postgres pediria a extensão unaccent (SQL à mão em
            // produção); a etapa dos ids é leve, então o filtro fica aqui.
            query.addSelect("mp.commander", "commander");
            const rows = await query.getRawMany<{ id: number; commander: string }>();
            const matching = rows.filter(row => commanderKey(row.commander ?? "") === commander).map(row => Number(row.id));
            ids = matching.slice(offset, limit ? offset + limit : undefined);
        } else {
            if (offset) query.offset(offset);
            if (limit) query.limit(limit);
            ids = (await query.getRawMany<{ id: number }>()).map(row => Number(row.id));
        }

        if (ids.length === 0) return [];

        const matches = await this.matchRepository.find({
            where: { id: In(ids) },
            relations: MATCH_RELATIONS,
            order: { id: "DESC" }
        });
        return this.describeDecks(matches);
    }

    /**
     * Troca o deck carregado de cada assento por `{ id, name, owner }`: é o
     * que a tela precisa para marcar "de Guilherme" quando o deck é emprestado.
     * O dono vem numa consulta só com id e nome — carregar `deck.user` pela
     * relação traria o avatar (data URL) de cada dono junto.
     */
    private async describeDecks(matches: Match[]): Promise<Match[]> {
        const ids = [...new Set(
            matches.flatMap(match => match.playersConnection.map(player => player.deck?.id).filter(Boolean))
        )] as string[];

        const owners = new Map<string, { id: number; name: string }>();
        if (ids.length > 0) {
            const rows = await AppDataSource.getRepository(Deck).createQueryBuilder("deck")
                .innerJoin("deck.user", "owner")
                .select("deck.id", "deckId")
                .addSelect("owner.id", "ownerId")
                .addSelect("owner.name", "ownerName")
                .where("deck.id IN (:...ids)", { ids })
                .getRawMany<{ deckId: string; ownerId: number; ownerName: string }>();
            for (const row of rows) owners.set(row.deckId, { id: Number(row.ownerId), name: row.ownerName });
        }

        for (const match of matches) {
            for (const player of match.playersConnection) {
                const deck = player.deck;
                const owner = deck ? owners.get(deck.id) : undefined;
                const described: MatchDeckDto | null = deck && owner ? { id: deck.id, name: deck.name, owner } : null;
                (player as unknown as { deck: MatchDeckDto | null }).deck = described;
            }
        }

        return matches;
    }

    async getUserRecentDecks(userId: number, limit: number = 5, playgroupId?: string, viewerId?: number) {
        const matches = await this.getMatchesByUser(userId, playgroupId, viewerId);

        const decks: { commander: string; imageCard: string | null; colors: string; deckId: string | null }[] = [];
        const seen = new Set<string>();

        for (const match of matches) {
            const myPlayerInfo = match.playersConnection.find(p => p.user.id === userId);
            if (!myPlayerInfo) continue;

            const commander = myPlayerInfo.commander || "";
            const key = commander.trim().toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);

            decks.push({
                commander,
                imageCard: buildCommanderImageUrl(commander),
                colors: myPlayerInfo.colors || "",
                // O deck da partida mais recente com esse comandante; null em
                // partida sem vínculo (antes do "Deck na mesa" ou deck apagado).
                deckId: myPlayerInfo.deck?.id ?? null
            });

            if (decks.length >= limit) break;
        }

        return decks;
    }

    async getRanking(limit: number = 10, playgroupId?: string) {
        const query = AppDataSource.getRepository(User).createQueryBuilder("user");
        // Com playgroup, o ranking parte dos membros ATUAIS: quem saiu some
        // dele, mas as partidas dele seguem contando para os outros.
        if (playgroupId) {
            query.innerJoin(PlaygroupMember, "pm", "pm.user_id = user.id AND pm.playgroup_id = :playgroupId", { playgroupId });
        }
        const rows = await query
            .leftJoin("user.matchesConnection", "mp")
            // O filtro fica no ON, não no WHERE: no WHERE, jogador sem nenhuma
            // partida sairia do ranking em vez de aparecer com zero. Vale para
            // wins e totalMatches ao mesmo tempo, senão o winRate distorce.
            .leftJoin("mp.match", "match", playgroupId
                ? "match.winner_id IS NOT NULL AND match.\"isFun\" = false AND match.playgroup_id = :playgroupId"
                : "match.winner_id IS NOT NULL AND match.\"isFun\" = false")
            .select("user.id", "userId")
            .addSelect("user.name", "userName")
            .addSelect("COUNT(DISTINCT match.id) FILTER (WHERE match.winner_id = user.id)", "wins")
            .addSelect("COUNT(DISTINCT match.id)", "totalMatches")
            .where("user.isActive = true")
            .groupBy("user.id")
            .addGroupBy("user.name")
            .orderBy("wins", "DESC")
            .addOrderBy("user.name", "ASC")
            .limit(limit)
            .getRawMany();

        return rows.map(r => {
            const wins = Number(r.wins);
            const totalMatches = Number(r.totalMatches);
            return {
                userId: Number(r.userId),
                userName: r.userName,
                wins,
                totalMatches,
                winRate: totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0
            };
        });
    }

    async getUserStats(userId: number, playgroupId?: string, viewerId?: number) {
        if (playgroupId && !(await this.isVisibleUser(userId, playgroupId, viewerId))) {
            return { wins: 0, losses: 0, total: 0, winRate: 0 };
        }
        // Só partidas finalizadas contam: uma partida em andamento não é derrota.
        const query = this.matchRepository.createQueryBuilder("match")
            .innerJoin("match.playersConnection", "mp")
            .where("mp.user_id = :userId", { userId })
            .andWhere("match.winner_id IS NOT NULL");
        if (playgroupId) query.andWhere("match.playgroup_id = :playgroupId", { playgroupId });
        const raw = await query
            .select("COUNT(DISTINCT match.id)", "total")
            .addSelect("COUNT(DISTINCT match.id) FILTER (WHERE match.winner_id = :userId)", "wins")
            .getRawOne();

        const total = Number(raw?.total ?? 0);
        const wins = Number(raw?.wins ?? 0);
        return {
            wins,
            losses: total - wins,
            total,
            winRate: total > 0 ? Math.round((wins / total) * 100) : 0
        };
    }

    /**
     * Total geral do perfil (RF-010): a única soma entre playgroups. Regras do
     * ranking — finalizada e não-4Fun — sobre os playgroups de que a conta é
     * membro HOJE. Só três números: nada de adversário, partida ou playgroup.
     */
    async getTotal(userId: number) {
        const enforced = isPlaygroupsEnforced();
        const [raw]: { total: string; wins: string }[] = await AppDataSource.query(
            `SELECT COUNT(DISTINCT m.id) AS total,
                    COUNT(DISTINCT m.id) FILTER (WHERE m.winner_id = $1) AS wins
               FROM matches m
               JOIN match_players mp ON mp.match_id = m.id AND mp.user_id = $1
              WHERE m.winner_id IS NOT NULL AND m."isFun" = false
                ${enforced ? 'AND m.playgroup_id IN (SELECT playgroup_id FROM playgroup_members WHERE user_id = $1)' : ''}`,
            [userId],
        );
        const total = Number(raw?.total ?? 0);
        const wins = Number(raw?.wins ?? 0);
        return { wins, total, winRate: total > 0 ? Math.round((wins / total) * 100) : 0 };
    }

    async startMatch(input: CreateMatch, playgroupId?: string) {
        const match = new Match();

        // Comparação estrita: o controller não valida o body, e a string "false"
        // seria verdadeira num teste de truthiness.
        match.isFun = input.isFun === true;

        const players = Array.isArray(input?.players) ? input.players : [];

        // A partida pertence para sempre ao playgroup ativo na abertura, e só
        // membros atuais sentam à mesa.
        if (playgroupId) {
            match.playgroup = { id: playgroupId } as Match["playgroup"];
            await this.assertMembers(players.map(p => Number(p.userId)), playgroupId);
        }

        const decks = await this.decksFor(players.map(p => p.deckId), playgroupId);

        match.playersConnection = players.map(p => {
            const mp = new MatchPlayer();
            mp.user = { id: p.userId } as User;

            if (p.deckId) {
                // O deck pode ser de outra conta (emprestado): quem joga é o
                // assento, o deck só empresta commander e cores ao retrato.
                const deck = decks.get(p.deckId)!;
                mp.deck = { id: deck.id } as Deck;
                mp.commander = commanderSnapshot(deck);
                mp.colors = toMatchColors(deck.colors);
                return mp;
            }

            // Formato antigo (sem deck): o front anterior ainda manda assim
            // durante o deploy.
            const commander = String(p.commander ?? "").trim();
            if (!commander) throw new Error("Escolha o deck de cada assento.");
            mp.commander = commander.slice(0, 120);
            mp.colors = String(p.colors ?? "").slice(0, 50);
            return mp;
        });

        return await this.matchRepository.save(match);
    }

    /**
     * Os decks pedidos pelos assentos, conferidos antes de gravar: existem, o
     * dono está ativo, e nenhum aparece duas vezes — um deck físico não joga
     * em dois lugares da mesma mesa.
     */
    private async assertMembers(userIds: number[], playgroupId: string) {
        const ids = [...new Set(userIds)];
        if (ids.length === 0) return;
        if (ids.some(id => !Number.isInteger(id))) {
            throw new Error("Todos os jogadores precisam ser membros do playgroup.");
        }
        const count = await AppDataSource.getRepository(PlaygroupMember).count({
            where: { playgroup: { id: playgroupId }, user: { id: In(ids) } },
        });
        if (count !== ids.length) {
            throw new Error("Todos os jogadores precisam ser membros do playgroup.");
        }
    }

    private async decksFor(requested: (string | undefined)[], playgroupId?: string): Promise<Map<string, Deck>> {
        const ids = requested.filter((id): id is string => typeof id === "string" && id.length > 0);
        if (ids.length === 0) return new Map();

        if (ids.some(id => !UUID.test(id))) throw new Error("Um dos decks escolhidos é inválido.");
        if (new Set(ids).size !== ids.length) {
            throw new Error("O mesmo deck não pode estar em dois assentos.");
        }

        const decks = await AppDataSource.getRepository(Deck).createQueryBuilder("deck")
            .innerJoin("deck.user", "owner")
            .select(["deck.id", "deck.name", "deck.commanderName", "deck.colors"])
            .addSelect(["owner.id", "owner.isActive"])
            .where("deck.id IN (:...ids)", { ids })
            .getMany();

        const byId = new Map(decks.map(deck => [deck.id, deck]));
        for (const id of ids) {
            const deck = byId.get(id);
            if (!deck) throw new Error("Um dos decks escolhidos não existe mais. Escolha de novo.");
            if (!deck.user.isActive) throw new Error(`O deck ${deck.name} é de uma conta desativada.`);
        }

        // O deck pode ser emprestado, mas só de quem está no playgroup.
        if (playgroupId) {
            const owners = [...new Set(decks.map(deck => deck.user.id))];
            const count = await AppDataSource.getRepository(PlaygroupMember).count({
                where: { playgroup: { id: playgroupId }, user: { id: In(owners) } },
            });
            if (count !== owners.length) {
                throw new Error("Um dos decks escolhidos é de quem não está no playgroup.");
            }
        }

        return byId;
    }

    /**
     * Encerra a partida, com ou sem vencedor. Repetível: o mesmo resultado de
     * novo responde como sucesso sem mexer no banco (o celular sem rede reenvia
     * até chegar); um resultado diferente do gravado é conflito e devolve o
     * gravado, para o celular explicar o que aconteceu (outro celular encerrou).
     */
    async finishMatch(matchId: number, input: FinishMatch, viewerId?: number) {
        // Fora do playgroup da partida, a resposta é a de partida inexistente.
        if (!(await this.canSee(matchId, viewerId))) throw new Error("Partida não encontrada.");
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });

        if (!match) {
            throw new Error("Partida não encontrada.");
        }

        const winnerId = input?.winnerId === undefined || input?.winnerId === null ? null : Number(input.winnerId);

        // Partida antiga com vencedor e sem closed_at (antes do SQL) também
        // conta como encerrada.
        if (match.closedAt || match.winner) {
            const recorded = match.winner?.id ?? null;
            if (recorded === winnerId) return match;
            throw new MatchClosedConflict(recorded, match.closedAt ?? match.matchDate);
        }

        if (winnerId !== null && !match.playersConnection.some(p => p.user.id === winnerId)) {
            throw new Error("O vencedor deve ser um dos jogadores da partida.");
        }

        const closedAt = new Date();
        const matchTime = Math.max(0, Math.round(Number(input?.matchTimeInMinutes) || 0));

        // A mesa do encerramento é opcional: o front antigo não manda, e uma
        // mesa inválida não pode impedir ninguém de fechar a partida.
        let table: { tableState: Match["tableState"]; tableSavedAt: Date } | null = null;
        if (input?.table) {
            try {
                table = { tableState: this.sanitizeTable(input.table, match), tableSavedAt: closedAt };
            } catch {
                // Sem vida final no detalhe, e a partida fecha igual.
            }
        }

        // Update condicional: dois celulares encerrando ao mesmo tempo não
        // gravam os dois. Só fecha quem achar a partida ainda aberta; o outro
        // relê e cai na regra de cima (mesmo resultado = sucesso, outro = conflito).
        const result = await this.matchRepository
            .createQueryBuilder()
            .update(Match)
            .set({
                winner: (winnerId === null ? null : { id: winnerId }) as Relation<User>,
                closedAt,
                matchTime,
                ...(table ?? {}),
            })
            .where("id = :id AND closed_at IS NULL AND winner_id IS NULL", { id: matchId })
            .execute();

        const saved = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });
        if (!saved) throw new Error("Partida não encontrada.");
        if (!result.affected) {
            const recorded = saved.winner?.id ?? null;
            if (recorded !== winnerId) throw new MatchClosedConflict(recorded, saved.closedAt ?? saved.matchDate);
        }
        return saved;
    }

    /**
     * Salva a mesa no servidor para outro celular continuar dela. Só partida
     * aberta: depois de encerrada, a mesa gravada é a do encerramento.
     */
    async saveTable(matchId: number, input: TableState, viewerId?: number): Promise<{ savedAt: string }> {
        if (!(await this.canSee(matchId, viewerId))) throw new Error("Partida não encontrada.");
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });

        if (!match) throw new Error("Partida não encontrada.");
        if (match.winner || match.closedAt) throw new Error("Esta partida já foi encerrada.");

        const savedAt = new Date();
        await this.matchRepository.update(match.id, {
            tableState: this.sanitizeTable(input, match),
            tableSavedAt: savedAt,
        });

        return { savedAt: savedAt.toISOString() };
    }

    /**
     * O corpo vem do celular, então é conferido campo a campo: só assentos de
     * jogadores desta partida, cada um uma vez, números inteiros e cor de mana
     * conhecida. O que sobra é descartado — o jsonb não vira depósito.
     */
    private sanitizeTable(input: TableState, match: Match): TableState {
        const players = new Set(match.playersConnection.map(p => p.user.id));
        const seats = Array.isArray(input?.seats) ? input.seats : [];
        const seen = new Set<number>();
        const int = (value: unknown, min: number) => Math.max(min, Math.trunc(Number(value) || 0));

        const clean = seats.flatMap(seat => {
            const userId = Number(seat?.userId);
            if (!players.has(userId) || seen.has(userId)) return [];
            seen.add(userId);

            const counters: Record<string, number> = {};
            for (const kind of COUNTER_KINDS) counters[kind] = int(seat.counters?.[kind], 0);

            // Dano de comandante por fonte: a chave é o jogador cujo comandante
            // bateu. Só outro jogador desta partida, e zero não ocupa espaço.
            const commanderDamage: Record<string, number> = {};
            for (const [source, value] of Object.entries(seat.commanderDamage ?? {})) {
                const sourceId = Number(source);
                const amount = Math.min(999, int(value, 0));
                if (players.has(sourceId) && sourceId !== userId && amount > 0) {
                    commanderDamage[String(sourceId)] = amount;
                }
            }

            return [{
                userId,
                seatColor: SEAT_COLORS.has(seat.seatColor) ? seat.seatColor : 'C',
                // Vida pode ficar negativa na mesa (dano além do que sobrou).
                life: Math.max(-999, Math.min(9999, Math.trunc(Number(seat.life) || 0))),
                poison: int(seat.poison, 0),
                counters,
                commanderDamage,
            }];
        });

        if (clean.length !== players.size) {
            throw new Error("A mesa enviada não bate com os jogadores da partida.");
        }

        const startingLife = int(input?.startingLife, 1);
        return {
            startingLife: startingLife > 0 ? startingLife : 40,
            // Turno da mesa (toque duplo na moeda); mesa antiga sem o campo é o 1º.
            turn: Math.min(9999, int(input?.turn ?? 1, 1)),
            seats: clean,
        };
    }
}

/** As cores de assento da mesa (as cinco de mana e o incolor). */
const SEAT_COLORS = new Set(['W', 'U', 'B', 'R', 'G', 'C']);
/** Os contadores fixos da mesa; veneno tem campo próprio. */
const COUNTER_KINDS = ['energy', 'experience', 'treasure', 'rad'] as const;

export default new MatchService();
