-- Descarga da carreta de crossdock: horários, como a carga veio e a equipe.
-- A equipe aponta para o Cadastro Geral com a marca Operador. Não cria pessoa solta.
-- Idempotente. Rodar depois de adicionar_wms_crossdock_carga_fase3_postgres.sql.

-- STATEMENT
ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "DH_INICIO_DESCARGA" TIMESTAMPTZ;
-- STATEMENT
ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "DH_FIM_DESCARGA" TIMESTAMPTZ;
-- STATEMENT
ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "TP_ACONDICIONAMENTO" VARCHAR(12);

-- STATEMENT
COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."DH_INICIO_DESCARGA" IS
  'Quando a equipe começou a tirar a carga. É distinto da chegada do caminhão.';
-- STATEMENT
COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."DH_FIM_DESCARGA" IS
  'Quando a descarga terminou.';
-- STATEMENT
COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."TP_ACONDICIONAMENTO" IS
  'BATIDA: carga batida ou estivada. PALETIZADA: veio paletizada. Não gera palete PLT; isso continua no Acondicionamento.';

-- STATEMENT
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_wms_crossdock_lote_tp_acond'
  ) THEN
    ALTER TABLE "WMS_CROSSDOCK_LOTE"
      ADD CONSTRAINT "ck_wms_crossdock_lote_tp_acond"
      CHECK ("TP_ACONDICIONAMENTO" IS NULL OR "TP_ACONDICIONAMENTO" IN ('BATIDA', 'PALETIZADA'));
  END IF;
END $$;

-- STATEMENT
CREATE TABLE IF NOT EXISTS "WMS_CROSSDOCK_LOTE_EQUIPE" (
  "CD_LOTE" INTEGER NOT NULL REFERENCES "WMS_CROSSDOCK_LOTE" ("CD_LOTE") ON DELETE CASCADE,
  "CDCADASTRO" NUMERIC NOT NULL,
  "TENANT_ID" VARCHAR(64) NOT NULL DEFAULT 'default',
  "DH_INCLUSAO" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("CD_LOTE", "CDCADASTRO")
);

-- STATEMENT
COMMENT ON TABLE "WMS_CROSSDOCK_LOTE_EQUIPE" IS
  'Pessoas da descarga desta carreta. CDCADASTRO é operador no Cadastro Geral. A equipe é do lote, não de cada nota.';
