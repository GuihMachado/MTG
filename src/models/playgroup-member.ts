import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    ManyToOne,
    JoinColumn,
    Index,
    Check,
    type Relation
} from "typeorm";
import { Playgroup } from "./playgroup.js";
import { User } from "./user.js";

export type PlaygroupRole = "owner" | "admin" | "member";

/**
 * Filiação de uma conta a um playgroup, com o papel dela ali. Sair ou ser
 * removido apaga a linha; as partidas antigas continuam no histórico porque
 * apontam para o usuário, não para a filiação.
 */
@Entity("playgroup_members")
@Index("uq_playgroup_members_member", ["playgroup", "user"], { unique: true })
// Exatamente um dono por playgroup: o banco recusa o segundo.
@Index("uq_playgroup_members_owner", ["playgroup"], { unique: true, where: `role = 'owner'` })
@Index("idx_playgroup_members_user", ["user"])
@Check("ck_playgroup_members_role", `role IN ('owner', 'admin', 'member')`)
export class PlaygroupMember {

    @PrimaryGeneratedColumn("uuid", { primaryKeyConstraintName: "pk_playgroup_members" })
    id: string;

    @ManyToOne(() => Playgroup, (playgroup) => playgroup.members, { onDelete: "CASCADE", nullable: false })
    @JoinColumn({ name: "playgroup_id", foreignKeyConstraintName: "fk_playgroup_members_playgroup" })
    playgroup: Relation<Playgroup>;

    @ManyToOne(() => User, { onDelete: "CASCADE", nullable: false })
    @JoinColumn({ name: "user_id", foreignKeyConstraintName: "fk_playgroup_members_user" })
    user: Relation<User>;

    @Column({ type: "varchar", length: 16, default: "member" })
    role: PlaygroupRole;

    @CreateDateColumn({ type: "timestamptz" })
    joinedAt: Date;
}
