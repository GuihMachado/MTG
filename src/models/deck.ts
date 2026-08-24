import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    OneToMany,
    JoinColumn,
    CreateDateColumn,
    UpdateDateColumn,
    type Relation,
} from "typeorm";
import { User } from "./user.js";
import { DeckCard } from "./deck-card.js";

/**
 * Deck da coleção — a lista de 100 cartas, não a "deck da vez" do dashboard
 * (essa é derivada das partidas). O que o deck responde é: isso cabe no que eu
 * tenho, e quanto custa fechar.
 */
@Entity("decks")
export class Deck {

    @PrimaryGeneratedColumn("uuid")
    id: string;

    @ManyToOne(() => User, { onDelete: "CASCADE", nullable: false })
    @JoinColumn({ name: "user_id" })
    user: Relation<User>;

    @Column({ type: "varchar", length: 160 })
    name: string;

    @Column({ type: "varchar", length: 160, nullable: true })
    commanderName: string | null;

    @Column({ type: "text", nullable: true })
    commanderArtUrl: string | null;

    /** Identidade de cor do deck ("WB"). Com duas ou mais, a placa usa a primeira. */
    @Column({ type: "varchar", length: 16, default: "" })
    colors: string;

    @OneToMany(() => DeckCard, (card) => card.deck, { cascade: true })
    cards: Relation<DeckCard[]>;

    @CreateDateColumn({ type: "timestamptz" })
    createdAt: Date;

    @UpdateDateColumn({ type: "timestamptz" })
    updatedAt: Date;
}
