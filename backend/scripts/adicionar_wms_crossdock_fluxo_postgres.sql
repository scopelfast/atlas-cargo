-- Movimento da carreta informado na criação: entrada ou saída.
-- Idempotente. Não apaga nota nem saldo.

ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "TP_FLUXO" VARCHAR(10) DEFAULT 'ENTRADA';

UPDATE "WMS_CROSSDOCK_LOTE" SET "TP_FLUXO" = 'ENTRADA' WHERE "TP_FLUXO" IS NULL OR TRIM("TP_FLUXO") = '';

ALTER TABLE "WMS_CROSSDOCK_LOTE" ALTER COLUMN "TP_FLUXO" SET DEFAULT 'ENTRADA';

-- STATEMENT
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_wms_crossdock_lote_tp_fluxo'
  ) THEN
    ALTER TABLE "WMS_CROSSDOCK_LOTE"
      ADD CONSTRAINT "ck_wms_crossdock_lote_tp_fluxo"
      CHECK ("TP_FLUXO" IN ('ENTRADA', 'SAIDA'));
  END IF;
END $$;

COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."TP_FLUXO" IS
  'ENTRADA: recebe do embarcador para entregar. SAIDA: programa a entrega. Informado ao criar a carreta.';
