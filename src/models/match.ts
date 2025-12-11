import { 
    Entity, 
    PrimaryGeneratedColumn, 
    Column, 
    OneToMany, 
    ManyToOne, 
    JoinColumn,
    BeforeInsert 
} from "typeorm";
import { MatchPlayer } from "./match-player.js";
import { User } from "./user.js";
;

@Entity("matches")
export class Match {

    @PrimaryGeneratedColumn()
    id: number;

    @OneToMany(() => MatchPlayer, (matchPlayer) => matchPlayer.match, { cascade: true })
    playersConnection: MatchPlayer[];

    @ManyToOne(() => User, { nullable: true })
    @JoinColumn({ name: "winner_id" })
    winner: User;

    @Column({ type: "timestamp", default: () => "CURRENT_TIMESTAMP" })
    matchDate: Date;

    @Column({ type: "int", default: 0 })
    matchTime: number;

    @BeforeInsert()
    validarJogadores() {
        if (!this.playersConnection || this.playersConnection.length < 2) {
            throw new Error("Uma partida deve ter pelo menos dois jogadores.");
        }
        if (this.playersConnection.length > 5) {
            throw new Error("Máximo de 5 jogadores permitido.");
        }
    }
}