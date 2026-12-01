-- Sistema — Novidades + controle de scripts já aplicados em produção
-- Idempotente. Rodar em atlas_cargo_prd (e demais ambientes).

BEGIN;

CREATE TABLE IF NOT EXISTS "SISTEMA_DEPLOY_SCRIPT" (
  "ARQUIVO" varchar(200) PRIMARY KEY,
  "DH_APLICADO" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "COMMIT_HASH" varchar(40) NULL,
  "OBS" varchar(400) NULL
);

CREATE TABLE IF NOT EXISTS "SISTEMA_NOVIDADE" (
  "ID" bigserial PRIMARY KEY,
  "DH" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "TIPO" varchar(20) NOT NULL DEFAULT 'NOVIDADE',
  "TITULO" varchar(200) NOT NULL,
  "CORPO" text NOT NULL,
  "COMMIT_HASH" varchar(40) NULL,
  "FG_PUBLICADO" char(1) NOT NULL DEFAULT 'S',
  "SGUSUARIO" varchar(80) NULL
);

ALTER TABLE "SISTEMA_NOVIDADE" DROP CONSTRAINT IF EXISTS "CK_SISTEMA_NOVIDADE_TIPO";
ALTER TABLE "SISTEMA_NOVIDADE"
  ADD CONSTRAINT "CK_SISTEMA_NOVIDADE_TIPO"
  CHECK ("TIPO" IN ('NOVIDADE', 'CORRECAO', 'INFRA'));

ALTER TABLE "SISTEMA_NOVIDADE" DROP CONSTRAINT IF EXISTS "CK_SISTEMA_NOVIDADE_PUB";
ALTER TABLE "SISTEMA_NOVIDADE"
  ADD CONSTRAINT "CK_SISTEMA_NOVIDADE_PUB"
  CHECK ("FG_PUBLICADO" IN ('S', 'N'));

CREATE INDEX IF NOT EXISTS "IX_SISTEMA_NOVIDADE_DH"
  ON "SISTEMA_NOVIDADE" ("DH" DESC);

CREATE INDEX IF NOT EXISTS "IX_SISTEMA_NOVIDADE_PUB"
  ON "SISTEMA_NOVIDADE" ("FG_PUBLICADO", "DH" DESC);

-- Seed da release Atlas Pay (só se ainda não houver novidades)
INSERT INTO "SISTEMA_NOVIDADE" ("TIPO", "TITULO", "CORPO", "SGUSUARIO")
SELECT
  'NOVIDADE',
  'Atlas Pay — pacote de produção',
  E'• Automação WhatsApp (PIX na confirmação, PIX no gerar uso, recibo/aviso na baixa)\n• Carência de bloqueio por inadimplência no contrato\n• Baixa opcional pelo chat da viagem\n• Grids e modais do Atlas Pay sem barra horizontal\n• Histórico de versões com bolinhas (vigente / regra)\n• Robô de atualização (script + agendamento 12:00 e 23:59)',
  'deploy'
WHERE NOT EXISTS (SELECT 1 FROM "SISTEMA_NOVIDADE" LIMIT 1);

COMMIT;
