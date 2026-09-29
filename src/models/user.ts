import { Entity, PrimaryGeneratedColumn, Column, BeforeInsert, BeforeUpdate, OneToMany, type Relation } from "typeorm";
import { MatchPlayer } from "./match-player.js";

@Entity("users")
export class User {

    @PrimaryGeneratedColumn()
    id: number;

    @Column({ type: "varchar", length: 255 })
    name: string;

    @Column({ type: "varchar", unique: true })
    email: string;

    // O login é por PIN de 6 dígitos (a senha saiu em 2026-09-29). Tudo dele
    // fica com select: false: nenhuma consulta traz sem pedir — inclusive o
    // GET /users/:id e as relações de outras entidades. O hash é gerado no
    // auth-service, não em hook: o PIN muda por update, e hook de insert não
    // o pegaria.
    @Column({ type: "varchar", nullable: true, select: false })
    pinHash: string | null;

    /** PIN temporário do email (conta nova ou "Esqueci meu PIN"). */
    @Column({ type: "varchar", nullable: true, select: false })
    tempPinHash: string | null;

    @Column({ type: "timestamptz", nullable: true, select: false })
    tempPinExpiresAt: Date | null;

    /** Último envio de PIN por email — segura o reenvio em sequência. */
    @Column({ type: "timestamptz", nullable: true, select: false })
    tempPinSentAt: Date | null;

    /** Erros de PIN seguidos; no limite a conta trava por alguns minutos. */
    @Column({ type: "integer", default: 0, select: false })
    failedAttempts: number;

    @Column({ type: "timestamptz", nullable: true, select: false })
    lockedUntil: Date | null;

    // Ícone de perfil como data URL. Fica na própria linha do usuário (text,
    // nullable) porque o app não tem storage de arquivo: o front reduz a imagem
    // para 256px antes de enviar, o que dá algumas dezenas de KB.
    @Column({ type: "text", nullable: true })
    avatar: string | null;

    @Column({ type: "boolean", default: true })
    isActive: boolean;

    @OneToMany(() => MatchPlayer, (matchPlayer) => matchPlayer.user)
    matchesConnection: Relation<MatchPlayer[]>;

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
