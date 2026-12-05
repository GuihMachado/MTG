import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    OneToMany,
    Unique,
    type Relation
} from "typeorm";
import { PlaygroupMember } from "./playgroup-member.js";

/**
 * O grupo de amigos que joga junto. Todo dado de jogo (partida, ranking,
 * Regras da Casa) pertence a um playgroup; dado de cartas (decks, coleção)
 * pertence à pessoa.
 *
 * Os nomes de chave, índice e restrição espelham `db/2026-12-04-playgroups.sql`
 * para o `synchronize` do desenvolvimento não ter nada a mudar num banco
 * preparado pelo SQL de produção.
 */
@Entity("playgroups")
@Unique("uq_playgroups_invite_token", ["inviteToken"])
export class Playgroup {

    @PrimaryGeneratedColumn("uuid", { primaryKeyConstraintName: "pk_playgroups" })
    id: string;

    // Nome repetido é permitido: o playgroup é identificado pelo id.
    @Column({ type: "varchar", length: 40 })
    name: string;

    /** Link de convite vigente. Renovar troca o valor e o anterior morre na hora. */
    @Column({ type: "varchar", length: 64 })
    inviteToken: string;

    @CreateDateColumn({ type: "timestamptz" })
    createdAt: Date;

    @OneToMany(() => PlaygroupMember, (member) => member.playgroup)
    members: Relation<PlaygroupMember[]>;
}
