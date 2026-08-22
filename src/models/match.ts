import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    OneToMany,
    ManyToOne,
    JoinColumn,
    BeforeInsert,
    type Relation
} from "typeorm";
import { MatchPlayer } from "./match-player.js";
import { User } from "./user.js";

@Entity("matches")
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

    @Column({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
    matchDate: Date;

    @Column({ type: "int", default: 0 })
    matchTime: number;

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