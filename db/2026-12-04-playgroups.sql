-- Playgroups — preparação do schema (só aditiva).
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir o backend que traz as
-- entidades de playgroup (o `synchronize` está desligado lá):
--
--   npm run db:sql -- db/2026-12-04-playgroups.sql
--   npm run db:check
--
-- Só cria: duas tabelas, duas colunas ANULÁVEIS e índices. Nenhuma linha é
-- escrita e a versão atual da API ignora tudo isto — o que liga os playgroups
-- é a virada (scripts/virada-playgroups.mjs) e a chave PLAYGROUPS_ENFORCED.
-- É idempotente: rodar duas vezes não quebra nada.
--
-- Nomes de coluna no padrão do TypeORM deste projeto: colunas próprias em
-- camelCase entre aspas ("inviteToken"), chaves estrangeiras em snake_case
-- (playgroup_id, user_id).

-- As chaves primárias são uuid gerado no banco (já instalada pela coleção).
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS playgroups (
    id              uuid         NOT NULL DEFAULT uuid_generate_v4(),
    name            varchar(40)  NOT NULL,
    -- Link de convite vigente: aleatório e seguro para URL. Renovar troca o
    -- valor, e o link anterior deixa de valer na hora.
    "inviteToken"   varchar(64)  NOT NULL,
    "createdAt"     timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT pk_playgroups PRIMARY KEY (id),
    CONSTRAINT uq_playgroups_invite_token UNIQUE ("inviteToken")
);

CREATE TABLE IF NOT EXISTS playgroup_members (
    id              uuid         NOT NULL DEFAULT uuid_generate_v4(),
    playgroup_id    uuid         NOT NULL,
    user_id         integer      NOT NULL,
    -- 'owner' | 'admin' | 'member'
    role            varchar(16)  NOT NULL DEFAULT 'member',
    "joinedAt"      timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT pk_playgroup_members PRIMARY KEY (id),
    CONSTRAINT fk_playgroup_members_playgroup FOREIGN KEY (playgroup_id)
        REFERENCES playgroups(id) ON DELETE CASCADE,
    CONSTRAINT fk_playgroup_members_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT ck_playgroup_members_role CHECK (role IN ('owner', 'admin', 'member'))
);

-- Uma conta entra uma vez em cada playgroup.
CREATE UNIQUE INDEX IF NOT EXISTS uq_playgroup_members_member
    ON playgroup_members (playgroup_id, user_id);

-- Exatamente um dono por playgroup (RN-003): o banco recusa o segundo.
CREATE UNIQUE INDEX IF NOT EXISTS uq_playgroup_members_owner
    ON playgroup_members (playgroup_id) WHERE role = 'owner';

-- "Meus playgroups" parte da conta.
CREATE INDEX IF NOT EXISTS idx_playgroup_members_user
    ON playgroup_members (user_id);

-- A partida pertence ao playgroup em que foi aberta. Anulável: com a chave
-- desligada (e no rollback) a partida nasce sem playgroup, e a virada preenche
-- as existentes. Apagar o playgroup apaga as partidas (e match_players junto).
ALTER TABLE matches ADD COLUMN IF NOT EXISTS playgroup_id uuid;

-- As Regras da Casa passam a ser uma por playgroup.
ALTER TABLE house_rules ADD COLUMN IF NOT EXISTS playgroup_id uuid;

-- Postgres não tem ADD CONSTRAINT IF NOT EXISTS: confere no catálogo.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_matches_playgroup') THEN
        ALTER TABLE matches ADD CONSTRAINT fk_matches_playgroup
            FOREIGN KEY (playgroup_id) REFERENCES playgroups(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_house_rules_playgroup') THEN
        ALTER TABLE house_rules ADD CONSTRAINT fk_house_rules_playgroup
            FOREIGN KEY (playgroup_id) REFERENCES playgroups(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_house_rules_playgroup') THEN
        ALTER TABLE house_rules ADD CONSTRAINT uq_house_rules_playgroup UNIQUE (playgroup_id);
    END IF;
END
$$;

-- Histórico, ranking e estatísticas filtram partidas por playgroup.
CREATE INDEX IF NOT EXISTS idx_matches_playgroup ON matches (playgroup_id);
