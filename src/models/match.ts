import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    OneToMany,
    ManyToOne,
    JoinColumn,
    BeforeInsert,
    Index,
    type Relation
} from "typeorm";
import { MatchPlayer } from "./match-player.js";
import { User } from "./user.js";
import { Playgroup } from "./playgroup.js";
import type { TableState } from "../interfaces/match-interface.js";

@Entity("matches")
@Index("idx_matches_playgroup", ["playgroup"])
export class Match {

    @PrimaryGeneratedColumn()
    id: number;

    // Relation<> evita que o metadata dos decorators referencie a outra classe
    // de forma eager — sem ele o import circular quebra o build ESM compilado.
    @OneToMany(() => MatchPlayer, (matchPlayer) => matchPlayer.match, { cascade: true })
    playersConnection: Relation<MatchPlayer[]>;

    @ManyToOne(() => User, { nullable: true })
    @JoinColumn({ name: "winner_id" })
    winner: Relation<User>;

    /**
     * Playgroup em que a partida foi aberta — para sempre. Anulável: com a
     * chave PLAYGROUPS_ENFORCED desligada a partida nasce sem playgroup, e a
     * virada preenche as existentes. Quem garante o preenchimento com a chave
     * ligada é o match-service.
     */
    @ManyToOne(() => Playgroup, { nullable: true, onDelete: "CASCADE" })
    @JoinColumn({ name: "playgroup_id", foreignKeyConstraintName: "fk_matches_playgroup" })
    playgroup: Relation<Playgroup> | null;

    @Column({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
    matchDate: Date;

    @Column({ type: "int", default: 0 })
    matchTime: number;

    // Partida "4Fun": entra no histórico dos jogadores, mas fica fora do
    // ranking. Default obrigatório para o synchronize poder criar a coluna
    // em tabela que já tem dados.
    @Column({ type: "boolean", default: false })
    isFun: boolean;

    /**
     * Estado da mesa salvo no servidor (vidas, veneno, contadores, ordem e cor
     * dos assentos) — é o que deixa outro celular continuar a partida. Fica
     * gravado também no encerramento, e daí sai a vida final do detalhe.
     */
    @Column({ type: "jsonb", nullable: true })
    tableState: TableState | null;

    @Column({ type: "timestamptz", nullable: true })
    tableSavedAt: Date | null;

    /**
     * Quando a partida foi encerrada, com ou sem vencedor. Nulo = partida
     * aberta. Vencedor nulo com closedAt = fechada sem vencedor: fica no
     * histórico e fora do ranking e das estatísticas.
     */
    @Column({ type: "timestamptz", nullable: true, name: "closed_at" })
    closedAt: Date | null;

    @BeforeInsert()
    validarJogadores() {
        if (!this.playersConnection || this.playersConnection.length < 2) {
            throw new Error("Uma partida deve ter pelo menos dois jogadores.");
        }
        if (this.playersConnection.length > 6) {
            throw new Error("Máximo de 6 jogadores permitido.");
        }
    }
}