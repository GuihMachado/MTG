import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, type Relation } from "typeorm";
import { Match } from "./match.js";
import { User } from "./user.js";

@Entity("match_players")
export class MatchPlayer {

    @PrimaryGeneratedColumn()
    id: number;

    @ManyToOne(() => Match, (match) => match.playersConnection, { 
        onDelete: "CASCADE"
    })
    @JoinColumn({ name: "match_id" })
    match: Relation<Match>;

    @ManyToOne(() => User, (user) => user.matchesConnection)
    @JoinColumn({ name: "user_id" })
    user: Relation<User>;

    @Column({ type: "varchar", length: 50 })
    colors: string;

    // 120: nomes de dupla face vêm da Scryfall como "Frente // Verso" e
    // estouram 50 caracteres.
    @Column({ type: "varchar", length: 120 })
    commander: string;
}