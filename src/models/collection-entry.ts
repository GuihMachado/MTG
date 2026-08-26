import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    CreateDateColumn,
    Unique,
    Index,
    type Relation,
} from "typeorm";
import { User } from "./user.js";

/**
 * Uma linha por impressão, não por carta: 2 Anel Solar de C21 em português e
 * 1 Sol Ring de LTC em inglês são duas entradas. Agrupar por oracleId
 * esconderia justamente o que o usuário registrou.
 *
 * A chave única é (usuário, impressão, foil) — o id da Scryfall já é por
 * idioma, então idioma não precisa entrar na chave. Adicionar a mesma
 * impressão de novo soma na quantidade.
 */
@Entity("collection_entries")
@Unique("uq_collection_entry_print", ["user", "scryfallId", "foil"])
@Index("idx_collection_entry_oracle", ["user", "oracleId"])
export class CollectionEntry {

    @PrimaryGeneratedColumn("uuid")
    id: string;

    @ManyToOne(() => User, { onDelete: "CASCADE", nullable: false })
    @JoinColumn({ name: "user_id" })
    user: Relation<User>;

    @Column({ type: "varchar", length: 64 })
    scryfallId: string;

    @Column({ type: "varchar", length: 64 })
    oracleId: string;

    // 160: nome de dupla face ("Frente // Verso") passa de 100 em português.
    @Column({ type: "varchar", length: 160 })
    name: string;

    @Column({ type: "varchar", length: 160 })
    nameEn: string;

    @Column({ type: "text", nullable: true })
    artCropUrl: string | null;

    /** Carta inteira (imagem `normal` da Scryfall — a mesma dos proxies);
     *  linhas antigas são preenchidas pelo refreshPrices a cada abertura. */
    @Column({ type: "text", nullable: true })
    imageUrl: string | null;

    @Column({ type: "varchar", length: 16, default: "" })
    setCode: string;

    @Column({ type: "varchar", length: 160, default: "" })
    setName: string;

    @Column({ type: "varchar", length: 16, default: "" })
    collectorNumber: string;

    @Column({ type: "varchar", length: 8, default: "en" })
    language: string;

    @Column({ type: "boolean", default: false })
    foil: boolean;

    @Column({ type: "int", default: 1 })
    quantity: number;

    // numeric preserva os centavos; o transformer devolve número para o JSON
    // não sair com preço entre aspas (o pg entrega numeric como string).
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

    /** Data da consulta do preço: o total é recalculado em segundo plano. */
    @Column({ type: "timestamptz", nullable: true })
    pricedAt: Date | null;

    /** Identidade de cor concatenada ("WU"), para filtrar sem ir à rede. */
    @Column({ type: "varchar", length: 16, default: "" })
    colors: string;

    @Column({ type: "varchar", length: 160, default: "" })
    typeLine: string;

    /** Custo de mana da face frontal ("{1}{W}"); a grade o desenha em símbolo.
     *  Linhas antigas são preenchidas pelo refreshPrices, como o imageUrl. */
    @Column({ type: "varchar", length: 80, nullable: true })
    manaCost: string | null;

    /** common | uncommon | rare | mythic — o selo da grade. */
    @Column({ type: "varchar", length: 16, default: "" })
    rarity: string;

    /**
     * Texto de regras em inglês (`oracle_text`), com as duas faces juntas nas
     * cartas de dupla face. É o que a busca por efeito varre — em inglês porque
     * é a única língua que toda impressão tem, e a que a Scryfall canoniza.
     * Linhas antigas são preenchidas pelo refreshPrices, como o imageUrl.
     */
    @Column({ type: "text", nullable: true })
    oracleText: string | null;

    /**
     * Palavras-chave da Scryfall unidas por "|" ("Connive|Deathtouch"). Ficam
     * numa coluna própria porque o chip de habilidade filtra por elas sem
     * varrer texto: `keywords` é a lista fechada, `oracleText` é a prosa.
     */
    @Column({ type: "text", nullable: true })
    keywords: string | null;

    @CreateDateColumn({ type: "timestamptz" })
    addedAt: Date;
}
