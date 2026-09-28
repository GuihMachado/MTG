export interface CreateMatch {
    players: {
        userId: number;
        /**
         * O deck escolhido no assento — do próprio jogador ou emprestado. Com
         * ele, commander e colors vêm do deck e o que vier no corpo é ignorado.
         */
        deckId?: string;
        /** Formato antigo (sem deck), aceito enquanto o front novo não sobe. */
        colors?: string;
        commander?: string;
    }[];
    /** Partida casual: conta no histórico, não no ranking. */
    isFun?: boolean;
}

export interface FinishMatch {
    winnerId: number;
    matchTimeInMinutes: number;
}

/** O deck de um assento, na leitura da partida: diz de quem é para marcar o empréstimo. */
export interface MatchDeckDto {
    id: string;
    name: string;
    owner: { id: number; name: string };
}
