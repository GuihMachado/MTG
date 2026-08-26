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

    /** Carta inteira (imagem `small` da Scryfall); linhas antigas são
     *  preenchidas pelo refreshPrices, que já roda a cada abertura da coleção. */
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

    @CreateDateColumn({ type: "timestamptz" })
    addedAt: Date;
}
