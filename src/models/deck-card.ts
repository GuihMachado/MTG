import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    Index,
    type Relation,
} from "typeorm";
import { Deck } from "./deck.js";

/**
 * Carta de um deck. Guarda `oracleId` porque o casamento com a coleção é por
 * carta, nunca por impressão: uma Sol Ring de qualquer edição, idioma ou
 * acabamento serve para qualquer deck.
 */
@Entity("deck_cards")
@Index("idx_deck_card_oracle", ["oracleId"])
export class DeckCard {

    @PrimaryGeneratedColumn("uuid")
    id: string;

    @ManyToOne(() => Deck, (deck) => deck.cards, { onDelete: "CASCADE", nullable: false })
    @JoinColumn({ name: "deck_id" })
    deck: Relation<Deck>;

    @Column({ type: "varchar", length: 64 })
    oracleId: string;

    @Column({ type: "varchar", length: 64, nullable: true })
    scryfallId: string | null;

    @Column({ type: "varchar", length: 160 })
    name: string;

    @Column({ type: "int", default: 1 })
    quantity: number;

    @Column({
        type: "numeric",
        precision: 10,
        scale: 2,
        nullable: true,
        transformer: {
            to: (value: number | null) => value,
            from: (value: string | null) => (value === null ? null : Number(value)),
        },
    })
    priceUsd: number | null;

    @Column({ type: "text", nullable: true })
    artCropUrl: string | null;

    /** Cabeçalho de seção da lista importada; só 'main' e 'commander' contam. */
    @Column({ type: "varchar", length: 32, default: "main" })
    section: string;

    /**
     * Mesmo par de colunas da entrada de coleção, e pelo mesmo motivo: a busca
     * por efeito no detalhe do deck tem de achar também a carta que **falta**,
     * e essa não tem linha na coleção de onde puxar o texto.
     */
    @Column({ type: "text", nullable: true })
    oracleText: string | null;

    @Column({ type: "text", nullable: true })
    keywords: string | null;
}
