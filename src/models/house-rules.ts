import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    UpdateDateColumn,
    ManyToOne,
    JoinColumn,
    Unique,
    type Relation
} from "typeorm";
import { Playgroup } from "./playgroup.js";
import type { BanlistItem, RuleSection } from "../interfaces/house-rules-interface.js";

// Documento único da mesa: uma linha por playgroup (com a chave desligada, a
// linha global de sempre) e o editor sempre salva o documento inteiro — por
// isso seções e banlist ficam em jsonb em vez de tabelas normalizadas.
@Entity("house_rules")
@Unique("uq_house_rules_playgroup", ["playgroup"])
export class HouseRules {

    @PrimaryGeneratedColumn()
    id: number;

    /** Anulável pelo mesmo motivo de `matches.playgroup_id`. */
    @ManyToOne(() => Playgroup, { nullable: true, onDelete: "CASCADE" })
    @JoinColumn({ name: "playgroup_id", foreignKeyConstraintName: "fk_house_rules_playgroup" })
    playgroup: Relation<Playgroup> | null;

    @Column({ type: "varchar", length: 255, default: "Regras da Casa" })
    title: string;

    @Column({ type: "varchar", length: 255, default: "" })
    subtitle: string;

    @Column({ type: "jsonb", default: () => "'[]'" })
    sections: RuleSection[];

    @Column({ type: "jsonb", default: () => "'[]'" })
    banlist: BanlistItem[];

    @UpdateDateColumn({ type: "timestamptz" })
    lastUpdated: Date;
}
