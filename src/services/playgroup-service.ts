import { randomBytes } from "node:crypto";
import { AppDataSource } from "../data-source.js";
import { Playgroup } from "../models/playgroup.js";
import { PlaygroupMember, type PlaygroupRole } from "../models/playgroup-member.js";
import { isPlaygroupsEnforced } from "../config/playgroups.js";
import { notAMember, PlaygroupError } from "./playgroup-error.js";

const NAME_MIN = 3;
const NAME_MAX = 40;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const playgroupRepository = () => AppDataSource.getRepository(Playgroup);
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
    members: { id: number; name: string; avatar: string | null; role: PlaygroupRole }[];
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
        })),
    };
}

async function rename(userId: number, playgroupId: unknown, nameInput: unknown): Promise<{ id: string; name: string }> {
    const member = await membershipOf(userId, playgroupId);
    requireRole(member, ["owner", "admin"], "Só o dono ou um administrador renomeia o playgroup.");
    const name = validName(nameInput);
    await playgroupRepository().update(member.playgroup.id, { name });
    return { id: member.playgroup.id, name };
}

export default {
    listFor,
    create,
    detail,
    rename,
};
