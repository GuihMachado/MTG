import { Entity, PrimaryGeneratedColumn, Column, BeforeInsert, BeforeUpdate, OneToMany } from "typeorm";
import bcrypt from "bcryptjs";
import { MatchPlayer } from "./match-player.js";

@Entity("users")
export class User {

    @PrimaryGeneratedColumn()
    id: number;

    @Column({ type: "varchar", length: 255 }) 
    name: string;

    @Column({ type: "varchar", unique: true })
    email: string;

    @Column({ type: "varchar", unique: true })
    password: string;

    @Column({ type: "boolean", default: true }) 
    isActive: boolean;

    @Column({ type: "int", default: 0 }) 
    Wins: number;

    @OneToMany(() => MatchPlayer, (matchPlayer) => matchPlayer.user)
    matchesConnection: MatchPlayer[];

    @BeforeInsert()
    async hashPassword() {
        if (this.password) {
            this.password = await bcrypt.hash(this.password, 10);
        }
    }

    alterarNome(novoNome: string) {
        if (novoNome.length < 3) {
            throw new Error("O nome deve ter pelo menos 3 letras.");
        }
        this.name = novoNome;
    }

    @BeforeInsert()
    @BeforeUpdate()
    validarEmail() {
        if (this.email.endsWith("@teste.com")) {
            throw new Error("Domínio @teste.com não é permitido.");
        }
    }
}