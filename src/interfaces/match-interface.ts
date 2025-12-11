export interface CreateMatch {
    players: {
        userId: number;
        colors: string;
        commander: string;
    }[];
}

export interface FinishMatch {
    winnerId: number;
    matchTimeInMinutes: number;
}