-- Script: adicionar_wms_crossdock_fase1_postgres.sql
-- Objetivo: tornar o crossdock utilizável sem mudar saldo, conferência, carga ou expedição.
--   Colunas novas são nullable. Não apaga tabela, não renomeia coluna e não corrige dado antigo.
--   A mesma NF não pode ocupar dois lotes ativos não encerrados. Se já existir duplicidade,
--   o índice único não é criado e os dados permanecem; a aplicação continua recusando vínculo novo.
-- Executar no pgAdmin, banco atlas_cargo_prd, depois de backend/scripts/wms_crossdocking_lotes_postgres.sql.
-- Idempotente: pode rodar de novo.

ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "CD_CARGA" INTEGER;
ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "FG_EXIGIR_SEQUENCIA" CHAR(1);

COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."CD_CARGA" IS
  'Carga programada opcional, do mesmo tenant. Sem FK: excluir a carga não depende deste lote e associar não confirma expedição.';
COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."FG_EXIGIR_SEQUENCIA" IS
  'S exige a sequência RECEBIMENTO, SEPARACAO, PRE_EMBARQUE, EMBARCADO, ENCERRADO. NULL ou N mantém a troca livre.';

ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE" ADD COLUMN IF NOT EXISTS "DH_DESVINCULO" TIMESTAMPTZ;
ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE" ADD COLUMN IF NOT EXISTS "SG_USER_DESVINCULO" VARCHAR(64);
ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE" ADD COLUMN IF NOT EXISTS "FG_OCUPA" CHAR(1);

COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE_NFE"."DH_DESVINCULO" IS
  'Preenchido no desvínculo. A NF de entrada não é apagada.';
COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE_NFE"."FG_OCUPA" IS
  'S enquanto o vínculo impede a mesma NF em outro lote ativo não encerrado. N no desvínculo ou com o lote encerrado.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_wms_crossdock_lote_exigir_seq'
  ) THEN
    ALTER TABLE "WMS_CROSSDOCK_LOTE"
      ADD CONSTRAINT "ck_wms_crossdock_lote_exigir_seq"
      CHECK ("FG_EXIGIR_SEQUENCIA" IS NULL OR "FG_EXIGIR_SEQUENCIA" IN ('S', 'N'));
  END IF;
END $$;

DO $$
DECLARE
  dups integer;
  idx_exists boolean;
BEGIN
  SELECT COUNT(*)::int INTO dups
    FROM (
      SELECT n."TENANT_ID", n."CD_NFE"
        FROM "WMS_CROSSDOCK_LOTE_NFE" n
        JOIN "WMS_CROSSDOCK_LOTE" l
          ON l."CD_LOTE" = n."CD_LOTE"
         AND l."TENANT_ID" = n."TENANT_ID"
       WHERE l."FGACTIVE" = 'S'
         AND l."FASE" <> 'ENCERRADO'
         AND n."DH_DESVINCULO" IS NULL
       GROUP BY n."TENANT_ID", n."CD_NFE"
      HAVING COUNT(*) > 1
    ) q;

  IF dups > 0 THEN
    RAISE NOTICE 'WMS crossdock fase 1: % grupo(s) de NF em mais de um lote ativo não encerrado. Índice único não criado. Dados preservados.', dups;
    RETURN;
  END IF;

  UPDATE "WMS_CROSSDOCK_LOTE_NFE" n
     SET "FG_OCUPA" = 'N'
    FROM "WMS_CROSSDOCK_LOTE" l
   WHERE l."CD_LOTE" = n."CD_LOTE"
     AND l."TENANT_ID" = n."TENANT_ID"
     AND n."FG_OCUPA" IS NULL
     AND (
       l."FGACTIVE" <> 'S'
       OR l."FASE" = 'ENCERRADO'
       OR n."DH_DESVINCULO" IS NOT NULL
     );

  UPDATE "WMS_CROSSDOCK_LOTE_NFE" n
     SET "FG_OCUPA" = 'S'
    FROM "WMS_CROSSDOCK_LOTE" l
   WHERE l."CD_LOTE" = n."CD_LOTE"
     AND l."TENANT_ID" = n."TENANT_ID"
     AND n."FG_OCUPA" IS NULL
     AND l."FGACTIVE" = 'S'
     AND l."FASE" <> 'ENCERRADO'
     AND n."DH_DESVINCULO" IS NULL;

  SELECT EXISTS (
    SELECT 1
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND indexname = 'uk_wms_crossdock_nfe_lote_aberto'
  ) INTO idx_exists;

  IF NOT idx_exists THEN
    CREATE UNIQUE INDEX "uk_wms_crossdock_nfe_lote_aberto"
      ON "WMS_CROSSDOCK_LOTE_NFE" ("TENANT_ID", "CD_NFE")
      WHERE "FG_OCUPA" = 'S';
  END IF;
END $$;

SELECT
  EXISTS (
    SELECT 1
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND indexname = 'uk_wms_crossdock_nfe_lote_aberto'
  ) AS indice_unico_criado,
  (
    SELECT COUNT(*)::int
      FROM (
        SELECT n."TENANT_ID", n."CD_NFE"
          FROM "WMS_CROSSDOCK_LOTE_NFE" n
          JOIN "WMS_CROSSDOCK_LOTE" l
            ON l."CD_LOTE" = n."CD_LOTE"
           AND l."TENANT_ID" = n."TENANT_ID"
         WHERE l."FGACTIVE" = 'S'
           AND l."FASE" <> 'ENCERRADO'
           AND n."DH_DESVINCULO" IS NULL
         GROUP BY n."TENANT_ID", n."CD_NFE"
        HAVING COUNT(*) > 1
      ) d
  ) AS grupos_nf_duplicada_em_lote_aberto;
