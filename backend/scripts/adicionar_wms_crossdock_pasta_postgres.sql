-- Pasta da carreta de crossdock: aberta recebe nota; fechada não.
-- Fechar não embarca o que ficou no galpão. Idempotente.

ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "FG_PASTA" CHAR(1) DEFAULT 'A';

UPDATE "WMS_CROSSDOCK_LOTE" SET "FG_PASTA" = 'A' WHERE "FG_PASTA" IS NULL;

ALTER TABLE "WMS_CROSSDOCK_LOTE" ALTER COLUMN "FG_PASTA" SET DEFAULT 'A';

-- STATEMENT
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_wms_crossdock_lote_fg_pasta'
  ) THEN
    ALTER TABLE "WMS_CROSSDOCK_LOTE"
      ADD CONSTRAINT "ck_wms_crossdock_lote_fg_pasta"
      CHECK ("FG_PASTA" IN ('A', 'F'));
  END IF;
END $$;

COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."FG_PASTA" IS
  'A aberta: pode entrar nota. F fechada na mão: não entra nota nova e as que já estão seguem. A carreta também fica encerrada quando a última nota sai, sem usar esta coluna.';
