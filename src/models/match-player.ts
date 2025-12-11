import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from "typeorm";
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
    match: Match;

    @ManyToOne(() => User, (user) => user.matchesConnection)
    @JoinColumn({ name: "user_id" })
    user: User;

    @Column({ type: "varchar", length: 50 })
    colors: string;

    @Column({ type: "varchar", length: 50 })
    commander: string;
}