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
    /** Ausente ou null = fechar sem vencedor. */
    winnerId?: number | null;
    matchTimeInMinutes: number;
    /** A mesa no momento do encerramento — é a vida final do detalhe. */
    table?: TableState;
}

/** Um assento como a mesa guarda: quem, onde, cor e os números do jogo. */
export interface TableSeat {
    userId: number;
    seatColor: string;
    life: number;
    poison: number;
    counters: Record<string, number>;
    /** Dano de comandante recebido, por jogador de origem (id → total). Ausente em mesa antiga. */
    commanderDamage?: Record<string, number>;
}

/** Os assentos em ordem de mesa (a ordem do array é a ordem dos lugares). */
export interface TableState {
    startingLife: number;
    /** Turno da mesa. Ausente em mesa antiga (vale 1). */
    turn?: number;
    seats: TableSeat[];
}

/** O deck de um assento, na leitura da partida: diz de quem é para marcar o empréstimo. */
export interface MatchDeckDto {
    id: string;
    name: string;
    owner: { id: number; name: string };
}
