import { Entity, PrimaryGeneratedColumn, Column, BeforeInsert, BeforeUpdate } from "typeorm";

@Entity("clients")
export class Client {

    @PrimaryGeneratedColumn()
    id: number;

    @Column({ type: "varchar", length: 255 }) 
    name: string;

    @Column({ type: "varchar", unique: true })
    email: string;

    @Column({ type: "boolean", default: true }) 
    isActive: boolean;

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