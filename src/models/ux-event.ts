import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

/**
 * Evento anônimo de uso, para medir a experiência (docs/ux/metrics-mtg-track.md
 * no MTG-ui). Não tem relação com usuário, partida ou playgroup de propósito:
 * nenhuma coluna identifica quem fez. `session` é um id aleatório da aba do
 * navegador, que morre quando a aba fecha; `route` é o padrão da rota
 * (`/matchs/:id`), nunca a URL com ids ou tokens.
 */
@Entity("ux_events")
@Index("idx_ux_events_name_received", ["name", "receivedAt"])
export class UxEvent {

    @PrimaryGeneratedColumn({ type: "bigint" })
    id: string;

    @Column({ type: "varchar", length: 40 })
    name: string;

    @Column({ type: "varchar", length: 80, nullable: true })
    route: string | null;

    @Column({ type: "varchar", length: 36 })
    session: string;

    /** Propriedades planas e curtas (número, texto curto ou booleano). */
    @Column({ type: "jsonb", default: () => "'{}'" })
    props: Record<string, string | number | boolean>;

    /** Hora do evento no aparelho, limitada a um intervalo plausível. */
    @Column({ type: "timestamptz" })
    occurredAt: Date;

    @CreateDateColumn({ type: "timestamptz" })
    receivedAt: Date;
}
