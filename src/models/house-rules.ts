import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    UpdateDateColumn
} from "typeorm";
import type { BanlistItem, RuleSection } from "../interfaces/house-rules-interface.js";

// Documento único da mesa: o grupo é fixo, então uma linha basta e o editor
// sempre salva o documento inteiro — por isso seções e banlist ficam em jsonb
// em vez de tabelas normalizadas.
@Entity("house_rules")
export class HouseRules {

    @PrimaryGeneratedColumn()
    id: number;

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
