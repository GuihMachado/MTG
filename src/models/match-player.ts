import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, type Relation } from "typeorm";
import { Match } from "./match.js";
import { User } from "./user.js";
import { Deck } from "./deck.js";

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

    /**
     * O deck que foi à mesa — pode ser de outra conta (emprestado). Apagar o
     * deck não apaga a partida: o vínculo cai e o retrato abaixo fica.
     */
    @ManyToOne(() => Deck, { nullable: true, onDelete: "SET NULL" })
    @JoinColumn({ name: "deck_id" })
    deck: Relation<Deck> | null;

    // Retrato do deck no dia da partida. Estatísticas, histórico e a arte da
    // mesa leem daqui, então editar ou apagar o deck não reescreve o passado.
    @Column({ type: "varchar", length: 50 })
    colors: string;

    // 120: nomes de dupla face vêm da Scryfall como "Frente // Verso" e
    // estouram 50 caracteres.
    @Column({ type: "varchar", length: 120 })
    commander: string;
}
