import { In } from "typeorm";
import { AppDataSource } from "../data-source.js";
import type { CreateMatch, FinishMatch, MatchDeckDto, TableState } from "../interfaces/match-interface.js";
import { MatchPlayer } from "../models/match-player.js";
import { Match } from "../models/match.js";
import { User } from "../models/user.js";
import { Deck } from "../models/deck.js";
import { commanderSnapshot, toMatchColors } from "./deck-service.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Relações de toda leitura de partida. O dono do deck entra depois, em describeDecks. */
const MATCH_RELATIONS = ["playersConnection", "playersConnection.user", "playersConnection.deck", "winner"];

const SCRYFALL_IMAGE_API = "https://api.scryfall.com/cards/named";

function buildCommanderImageUrl(commander?: string | null) {
    if (!commander) return null;
    return `${SCRYFALL_IMAGE_API}?format=image&version=art_crop&fuzzy=${encodeURIComponent(commander)}`;
}

export class MatchService {
    private matchRepository = AppDataSource.getRepository(Match);

    async getAllMatches() {
        const matches = await this.matchRepository.find({
            relations: MATCH_RELATIONS
        });
        return this.describeDecks(matches);
    }

    async getMatch(matchId: number) {
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: MATCH_RELATIONS
        });
        if (!match) return match;
        const [described] = await this.describeDecks([match]);
        return described;
    }

    async getMatchesByUser(userId: number) {
        // Filtrar direto por playersConnection.user.id também filtraria a relação
        // carregada (cada partida viria só com o próprio usuário). Por isso a busca
        // é em duas etapas: primeiro os ids, depois as partidas completas.
        const rows = await this.matchRepository.createQueryBuilder("match")
            .innerJoin("match.playersConnection", "mp")
            .where("mp.user_id = :userId", { userId })
            .select("match.id", "id")
            .getRawMany();

        if (rows.length === 0) return [];

        const matches = await this.matchRepository.find({
            where: { id: In(rows.map(r => Number(r.id))) },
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

    async getUserRecentDecks(userId: number, limit: number = 5) {
        const matches = await this.getMatchesByUser(userId);

        const decks: { commander: string; imageCard: string | null; colors: string }[] = [];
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
                colors: myPlayerInfo.colors || ""
            });

            if (decks.length >= limit) break;
        }

        return decks;
    }

    async getRanking(limit: number = 10) {
        const rows = await AppDataSource.getRepository(User).createQueryBuilder("user")
            .leftJoin("user.matchesConnection", "mp")
            // O filtro fica no ON, não no WHERE: no WHERE, jogador sem nenhuma
            // partida sairia do ranking em vez de aparecer com zero. Vale para
            // wins e totalMatches ao mesmo tempo, senão o winRate distorce.
            .leftJoin("mp.match", "match", "match.winner_id IS NOT NULL AND match.\"isFun\" = false")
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

    async getUserStats(userId: number) {
        // Só partidas finalizadas contam: uma partida em andamento não é derrota.
        const raw = await this.matchRepository.createQueryBuilder("match")
            .innerJoin("match.playersConnection", "mp")
            .where("mp.user_id = :userId", { userId })
            .andWhere("match.winner_id IS NOT NULL")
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

    async startMatch(input: CreateMatch) {
        const match = new Match();

        // Comparação estrita: o controller não valida o body, e a string "false"
        // seria verdadeira num teste de truthiness.
        match.isFun = input.isFun === true;

        const players = Array.isArray(input?.players) ? input.players : [];
        const decks = await this.decksFor(players.map(p => p.deckId));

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
    private async decksFor(requested: (string | undefined)[]): Promise<Map<string, Deck>> {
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

        return byId;
    }

    async finishMatch(matchId: number, input: FinishMatch) {
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });

        if (!match) {
            throw new Error("Partida não encontrada.");
        }

        if (match.winner) {
            throw new Error("Esta partida já foi encerrada.");
        }

        if (!match.playersConnection.some(p => p.user.id === input.winnerId)) {
            throw new Error("O vencedor deve ser um dos jogadores da partida.");
        }

        match.winner = { id: input.winnerId } as User;
        match.matchTime = Math.max(0, Math.round(Number(input.matchTimeInMinutes) || 0));

        // A mesa do encerramento é opcional: o front antigo não manda, e uma
        // mesa inválida não pode impedir ninguém de fechar a partida.
        if (input.table) {
            try {
                match.tableState = this.sanitizeTable(input.table, match);
                match.tableSavedAt = new Date();
            } catch {
                // Sem vida final no detalhe, e a partida fecha igual.
            }
        }

        return await this.matchRepository.save(match);
    }

    /**
     * Salva a mesa no servidor para outro celular continuar dela. Só partida
     * aberta: depois de encerrada, a mesa gravada é a do encerramento.
     */
    async saveTable(matchId: number, input: TableState): Promise<{ savedAt: string }> {
        const match = await this.matchRepository.findOne({
            where: { id: matchId },
            relations: ["playersConnection", "playersConnection.user", "winner"]
        });

        if (!match) throw new Error("Partida não encontrada.");
        if (match.winner) throw new Error("Esta partida já foi encerrada.");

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
