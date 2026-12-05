/**
 * Recusa ligada a playgroup, com status HTTP de verdade e um `code` estável
 * para o front decidir o que mostrar (o handler global responderia 500).
 *
 *   403 not-a-member   — playgroup alheio OU inexistente (respondem igual, para
 *                        não revelar quais ids existem)
 *   409 no-playgroup   — a conta não está em nenhum playgroup
 *   403 forbidden-role — membro sem o papel que a ação exige
 *   400 invalid-name   — nome fora de 3 a 40 caracteres
 *   404 disabled       — chave PLAYGROUPS_ENFORCED desligada
 *
 * Nunca 401: 401 derruba a sessão no front.
 */
export class PlaygroupError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

export function notAMember(): PlaygroupError {
    return new PlaygroupError(403, "not-a-member", "Você não faz parte deste playgroup.");
}
