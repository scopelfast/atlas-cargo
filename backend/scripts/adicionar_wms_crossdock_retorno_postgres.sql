-- Volta da rua no crossdock: a nota que saiu pode entrar de novo em outra carreta.
-- Não apaga a saída SAIU, não reabre a expedição e não cria segunda NF.
-- Idempotente. Rodar depois de adicionar_wms_crossdock_carga_fase3_postgres.sql.

ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE" ADD COLUMN IF NOT EXISTS "TP_ENTRADA" VARCHAR(12) DEFAULT 'NORMAL';

COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE_NFE"."TP_ENTRADA" IS
  'NORMAL na entrada da carreta. RETORNO quando a nota saiu para a rua e voltou ao depósito em outra carga. A linha SAIU anterior permanece.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_wms_crossdock_lote_nfe_tp_entrada'
  ) THEN
    ALTER TABLE "WMS_CROSSDOCK_LOTE_NFE"
      ADD CONSTRAINT "ck_wms_crossdock_lote_nfe_tp_entrada"
      CHECK ("TP_ENTRADA" IS NULL OR "TP_ENTRADA" IN ('NORMAL', 'RETORNO'));
  END IF;
END $$;
