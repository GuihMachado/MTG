export interface CreateMatch {
    players: {
        userId: number;
        colors: string;
        commander: string;
    }[];
    /** Partida casual: conta no histórico, não no ranking. */
    isFun?: boolean;
}

export interface FinishMatch {
    winnerId: number;
    matchTimeInMinutes: number;
}