import { Entity, PrimaryGeneratedColumn, Column, BeforeInsert, BeforeUpdate, OneToMany, type Relation } from "typeorm";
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

    // select: false mantém o hash fora de qualquer consulta que não o peça
    // explicitamente — inclusive das relações carregadas em outras entidades.
    @Column({ type: "varchar", unique: true, select: false })
    password: string;

    // Ícone de perfil como data URL. Fica na própria linha do usuário (text,
    // nullable) porque o app não tem storage de arquivo: o front reduz a imagem
    // para 256px antes de enviar, o que dá algumas dezenas de KB.
    @Column({ type: "text", nullable: true })
    avatar: string | null;

    @Column({ type: "boolean", default: true })
    isActive: boolean;

    @OneToMany(() => MatchPlayer, (matchPlayer) => matchPlayer.user)
    matchesConnection: Relation<MatchPlayer[]>;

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