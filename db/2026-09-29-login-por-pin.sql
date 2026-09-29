-- Login por PIN: a senha sai, entra um PIN de 6 dígitos. Conta nova recebe um
-- PIN temporário por email (vale 24h) e cria o próprio no primeiro login;
-- conta existente passa por "Esqueci meu PIN" para receber um temporário.
--
-- Rode este arquivo no banco de PRODUÇÃO antes de subir o backend (o
-- `synchronize` está desligado lá). É idempotente: rodar duas vezes não quebra.
--
-- A partir daqui NINGUÉM tem senha: o UPDATE abaixo apaga todos os hashes.
-- A coluna "password" fica (nula) até um SQL de limpeza posterior — assim o
-- rollback do backend não precisa recriar a coluna, só pedir PIN de novo.

ALTER TABLE users ADD COLUMN IF NOT EXISTS "pinHash" varchar;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "tempPinHash" varchar;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "tempPinExpiresAt" timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "tempPinSentAt" timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "failedAttempts" integer NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "lockedUntil" timestamptz;

-- A coluna password tinha unique por engano (dois usuários com a mesma senha
-- não conseguiam se cadastrar). O nome da constraint foi gerado pelo TypeORM,
-- então ela é achada pelo catálogo em vez de pelo nome.
DO $$
DECLARE
    constraint_name text;
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_name = 'users' AND column_name = 'password'
    ) THEN
        FOR constraint_name IN
            SELECT c.conname
              FROM pg_constraint c
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
             WHERE c.conrelid = 'users'::regclass
               AND c.contype = 'u'
               AND a.attname = 'password'
        LOOP
            EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', constraint_name);
        END LOOP;

        ALTER TABLE users ALTER COLUMN password DROP NOT NULL;
        UPDATE users SET password = NULL WHERE password IS NOT NULL;
    END IF;
END $$;
