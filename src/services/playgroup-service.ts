import { randomBytes } from "node:crypto";
import type { EntityManager } from "typeorm";
import { AppDataSource } from "../data-source.js";
import { Playgroup } from "../models/playgroup.js";
import { PlaygroupMember, type PlaygroupRole } from "../models/playgroup-member.js";
import { isPlaygroupsEnforced } from "../config/playgroups.js";
import { notAMember, PlaygroupError } from "./playgroup-error.js";

const NAME_MIN = 3;
const NAME_MAX = 40;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const memberRepository = () => AppDataSource.getRepository(PlaygroupMember);

export interface PlaygroupSummary {
    id: string;
    name: string;
    role: PlaygroupRole;
    memberCount: number;
    joinedAt: Date;
}

export interface PlaygroupDetail {
    id: string;
    name: string;
    role: PlaygroupRole;
    inviteToken: string;
    members: { id: number; name: string; avatar: string | null; role: PlaygroupRole; joinedAt: Date }[];
}

/** Token do link de convite: 24 bytes aleatórios em base64url (32 caracteres). */
export function generateInviteToken(): string {
    return randomBytes(24).toString("base64url");
}

/** Com a chave desligada, as rotas de playgroup (fora a lista) não existem. */
export function assertEnforced(): void {
    if (!isPlaygroupsEnforced()) {
        throw new PlaygroupError(404, "disabled", "Playgroups ainda não estão disponíveis.");
    }
}

function validName(input: unknown): string {
    const name = typeof input === "string" ? input.trim() : "";
    if (name.length < NAME_MIN || name.length > NAME_MAX) {
        throw new PlaygroupError(400, "invalid-name", `O nome precisa ter de ${NAME_MIN} a ${NAME_MAX} caracteres.`);
    }
    return name;
}

/**
 * Filiação da conta no playgroup, ou recusa 403 not-a-member — que também
 * cobre id inexistente ou malformado. Ponto único de checagem: partidas,
 * ranking, regras e membros (fases 4 e 5) passam todos por aqui.
 */
export async function membershipOf(userId: number, playgroupId: unknown): Promise<PlaygroupMember> {
    if (typeof playgroupId !== "string" || !UUID_PATTERN.test(playgroupId)) {
        throw notAMember();
    }
    const member = await memberRepository().findOne({
        where: { playgroup: { id: playgroupId }, user: { id: userId } },
        relations: { playgroup: true },
    });
    if (!member) throw notAMember();
    return member;
}

export function requireRole(member: PlaygroupMember, roles: PlaygroupRole[], message: string): void {
    if (!roles.includes(member.role)) {
        throw new PlaygroupError(403, "forbidden-role", message);
    }
}

async function listFor(userId: number): Promise<PlaygroupSummary[]> {
    const rows: { id: string; name: string; role: PlaygroupRole; joinedAt: Date; memberCount: string }[] =
        await AppDataSource.query(
            `SELECT p.id, p.name, m.role, m."joinedAt",
                    (SELECT count(*) FROM playgroup_members c WHERE c.playgroup_id = p.id) AS "memberCount"
               FROM playgroup_members m
               JOIN playgroups p ON p.id = m.playgroup_id
              WHERE m.user_id = $1
              ORDER BY m."joinedAt" ASC, p.id ASC`,
            [userId],
        );
    return rows.map(row => ({
        id: row.id,
        name: row.name,
        role: row.role,
        joinedAt: row.joinedAt,
        memberCount: Number(row.memberCount),
    }));
}

async function create(userId: number, nameInput: unknown): Promise<PlaygroupSummary & { inviteToken: string }> {
    const name = validName(nameInput);

    // Playgroup e vínculo de dono nascem juntos: nunca existe playgroup sem dono.
    return AppDataSource.transaction(async manager => {
        // Trava a conta contra uma remoção concorrente: se ela já foi apagada,
        // recusa; se a remoção vier depois, ela espera e vê o vínculo de dono.
        const account: unknown[] = await manager.query(`SELECT id FROM users WHERE id = $1 FOR SHARE`, [userId]);
        if (account.length === 0) {
            throw new PlaygroupError(404, "user-not-found", "Sua conta não existe mais.");
        }
        const playgroup = await manager.save(manager.create(Playgroup, {
            name,
            inviteToken: generateInviteToken(),
        }));
        const owner = await manager.save(manager.create(PlaygroupMember, {
            playgroup: { id: playgroup.id },
            user: { id: userId },
            role: "owner",
        }));
        return {
            id: playgroup.id,
            name: playgroup.name,
            role: "owner" as const,
            memberCount: 1,
            joinedAt: owner.joinedAt,
            inviteToken: playgroup.inviteToken,
        };
    });
}

async function detail(userId: number, playgroupId: unknown): Promise<PlaygroupDetail> {
    const member = await membershipOf(userId, playgroupId);
    const members = await memberRepository().find({
        where: { playgroup: { id: member.playgroup.id } },
        relations: { user: true },
        order: { joinedAt: "ASC" },
    });
    return {
        id: member.playgroup.id,
        name: member.playgroup.name,
        role: member.role,
        // Qualquer membro vê e copia o link (CA-004.2).
        inviteToken: member.playgroup.inviteToken,
        members: members.map(m => ({
            id: m.user.id,
            name: m.user.name,
            avatar: m.user.avatar,
            role: m.role,
            // "Desde mar 2026" na tela de gestão.
            joinedAt: m.joinedAt,
        })),
    };
}

/** Renomear passa pelo mesmo lock das ações de membro: admin rebaixado no meio do caminho é recusado (EC-011). */
async function rename(userId: number, playgroupId: unknown, nameInput: unknown): Promise<{ id: string; name: string }> {
    return withLockedPlaygroup(userId, playgroupId, async ({ manager, playgroup, caller }) => {
        requireRole(caller, ["owner", "admin"], "Só o dono ou um administrador renomeia o playgroup.");
        const name = validName(nameInput);
        await manager.update(Playgroup, { id: playgroup.id }, { name });
        return { id: playgroup.id, name };
    });
}

// ---------------------------------------------------------------------------
// Convite e ciclo de vida (fase 5)
// ---------------------------------------------------------------------------

const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** Renovado, apagado e inexistente respondem igual: nada do playgroup vaza. */
function invalidInvite(): PlaygroupError {
    return new PlaygroupError(404, "invalid-invite", "Este convite não vale mais. Peça um link novo a quem te convidou.");
}

async function playgroupByToken(token: unknown, manager: EntityManager = AppDataSource.manager): Promise<Playgroup> {
    if (typeof token !== "string" || !INVITE_TOKEN_PATTERN.test(token)) throw invalidInvite();
    const playgroup = await manager.findOne(Playgroup, { where: { inviteToken: token } });
    if (!playgroup) throw invalidInvite();
    return playgroup;
}

/** Prévia aberta do convite: só o nome. */
async function previewInvite(token: unknown): Promise<{ name: string }> {
    const playgroup = await playgroupByToken(token);
    return { name: playgroup.name };
}

/** Entrar pelo link: imediato, sem aprovação; já membro não duplica (EC-001). */
async function acceptInvite(userId: number, token: unknown) {
    if (typeof token !== "string" || !INVITE_TOKEN_PATTERN.test(token)) throw invalidInvite();
    // Busca e inserção numa transação com a linha do playgroup travada: apagar ou
    // renovar no meio do aceite espera, e o aceite que perde vê "convite inválido".
    return AppDataSource.transaction(async manager => {
        const [playgroup]: { id: string; name: string }[] = await manager.query(
            `SELECT id, name FROM playgroups WHERE "inviteToken" = $1 FOR UPDATE`,
            [token],
        );
        if (!playgroup) throw invalidInvite();
        const inserted: { role: PlaygroupRole }[] = await manager.query(
            `INSERT INTO playgroup_members (playgroup_id, user_id, role) VALUES ($1, $2, 'member')
             ON CONFLICT (playgroup_id, user_id) DO NOTHING
             RETURNING role`,
            [playgroup.id, userId],
        );
        const member = await manager.findOne(PlaygroupMember, {
            where: { playgroup: { id: playgroup.id }, user: { id: userId } },
        });
        if (!member) throw invalidInvite();
        return {
            playgroup: { id: playgroup.id, name: playgroup.name, role: member.role },
            alreadyMember: inserted.length === 0,
        };
    });
}

/**
 * Toda mudança de membros roda aqui: trava a linha do playgroup (as mudanças
 * num mesmo playgroup acontecem uma de cada vez) e relê, DENTRO da transação,
 * o papel de quem chama — admin rebaixado no meio do caminho é recusado
 * (EC-011), e duas remoções simultâneas não brigam (EC-008).
 */
async function withLockedPlaygroup<T>(
    userId: number,
    playgroupId: unknown,
    work: (ctx: { manager: EntityManager; playgroup: Playgroup; caller: PlaygroupMember }) => Promise<T>,
): Promise<T> {
    if (typeof playgroupId !== "string" || !UUID_PATTERN.test(playgroupId)) throw notAMember();
    return AppDataSource.transaction(async manager => {
        const [locked]: { id: string }[] = await manager.query(
            `SELECT id FROM playgroups WHERE id = $1 FOR UPDATE`,
            [playgroupId],
        );
        if (!locked) throw notAMember();
        const caller = await manager.findOne(PlaygroupMember, {
            where: { playgroup: { id: playgroupId }, user: { id: userId } },
            relations: { playgroup: true },
        });
        if (!caller) throw notAMember();
        return work({ manager, playgroup: caller.playgroup, caller });
    });
}

function memberNotFound(): PlaygroupError {
    return new PlaygroupError(404, "member-not-found", "Essa pessoa não está mais no playgroup.");
}

async function targetOf(manager: EntityManager, playgroupId: string, targetId: unknown): Promise<PlaygroupMember | null> {
    const id = Number(targetId);
    if (!Number.isInteger(id) || id <= 0) return null;
    return manager.findOne(PlaygroupMember, {
        where: { playgroup: { id: playgroupId }, user: { id } },
        relations: { user: true },
    });
}

async function renewInvite(userId: number, playgroupId: unknown): Promise<{ inviteToken: string }> {
    return withLockedPlaygroup(userId, playgroupId, async ({ manager, playgroup, caller }) => {
        requireRole(caller, ["owner", "admin"], "Só o dono ou um administrador renova o link de convite.");
        const inviteToken = generateInviteToken();
        await manager.update(Playgroup, playgroup.id, { inviteToken });
        return { inviteToken };
    });
}

async function setRole(userId: number, playgroupId: unknown, targetId: unknown, roleInput: unknown): Promise<PlaygroupDetail> {
    await withLockedPlaygroup(userId, playgroupId, async ({ manager, playgroup, caller }) => {
        requireRole(caller, ["owner"], "Só o dono promove ou rebaixa administradores.");
        if (roleInput !== "admin" && roleInput !== "member") {
            throw new PlaygroupError(400, "invalid-role", "Papel inválido: use admin ou member.");
        }
        const target = await targetOf(manager, playgroup.id, targetId);
        if (!target) throw memberNotFound();
        if (target.role === "owner") {
            throw new PlaygroupError(403, "owner-protected", "O papel do dono só muda transferindo a posse.");
        }
        await manager.update(PlaygroupMember, target.id, { role: roleInput });
    });
    return detail(userId, playgroupId);
}

async function removeMember(userId: number, playgroupId: unknown, targetId: unknown, renew: boolean): Promise<PlaygroupDetail> {
    await withLockedPlaygroup(userId, playgroupId, async ({ manager, playgroup, caller }) => {
        requireRole(caller, ["owner", "admin"], "Só o dono ou um administrador remove membros.");
        const target = await targetOf(manager, playgroup.id, targetId);
        // Já saiu (ou outro admin removeu antes): vale o primeiro, e quem chegou
        // depois recebe a lista atual sem erro (EC-008).
        if (target) {
            if (target.role === "owner") {
                throw new PlaygroupError(403, "owner-protected", "O dono não pode ser removido.");
            }
            if (caller.role === "admin" && target.role !== "member") {
                throw new PlaygroupError(403, "forbidden-role", "Administrador remove apenas membros comuns.");
            }
            await manager.delete(PlaygroupMember, target.id);
        }
        if (renew) {
            await manager.update(Playgroup, playgroup.id, { inviteToken: generateInviteToken() });
        }
    });
    return detail(userId, playgroupId);
}

async function leave(userId: number, playgroupId: unknown): Promise<void> {
    await withLockedPlaygroup(userId, playgroupId, async ({ manager, caller }) => {
        if (caller.role === "owner") {
            throw new PlaygroupError(
                409,
                "owner-must-transfer",
                "Transfira a posse antes de sair. Se você é o único membro, a saída é apagar o playgroup.",
            );
        }
        await manager.delete(PlaygroupMember, caller.id);
    });
}

async function transferOwnership(userId: number, playgroupId: unknown, targetId: unknown): Promise<PlaygroupDetail> {
    await withLockedPlaygroup(userId, playgroupId, async ({ manager, playgroup, caller }) => {
        requireRole(caller, ["owner"], "Só o dono transfere a posse.");
        const target = await targetOf(manager, playgroup.id, targetId);
        if (!target) throw memberNotFound();
        if (target.id === caller.id) {
            throw new PlaygroupError(400, "invalid-target", "Escolha outro membro para receber a posse.");
        }
        // Ordem que respeita o índice único parcial (um dono só): primeiro o
        // dono vira admin, depois o alvo vira dono.
        await manager.update(PlaygroupMember, caller.id, { role: "admin" });
        // Se a conta do alvo sumiu no meio do caminho (remoção concorrente), o
        // UPDATE não acha a linha: a transação inteira volta (RV2.1).
        const promoted = await manager.update(PlaygroupMember, target.id, { role: "owner" });
        if (promoted.affected !== 1) throw memberNotFound();
    });
    return detail(userId, playgroupId);
}

async function remove(userId: number, playgroupId: unknown, confirmName: unknown): Promise<void> {
    await withLockedPlaygroup(userId, playgroupId, async ({ manager, playgroup, caller }) => {
        requireRole(caller, ["owner"], "Só o dono apaga o playgroup.");
        if (typeof confirmName !== "string" || confirmName.trim() !== playgroup.name) {
            throw new PlaygroupError(400, "name-mismatch", "Digite o nome do playgroup exatamente como ele é para confirmar.");
        }
        // O cascade leva vínculos, partidas (e match_players) e Regras da Casa.
        // Decks e coleção são da pessoa e não são tocados.
        await manager.delete(Playgroup, playgroup.id);
    });
}

export default {
    listFor,
    create,
    detail,
    rename,
    previewInvite,
    acceptInvite,
    renewInvite,
    setRole,
    removeMember,
    leave,
    transferOwnership,
    remove,
};
