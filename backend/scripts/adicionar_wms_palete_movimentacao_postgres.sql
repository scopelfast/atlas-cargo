-- Palete: mudança de endereço, carga na montagem e sobra para voltar à estrutura.
-- Idempotente. Não apaga palete, não altera saldo oficial e não mexe em expedição.

ALTER TABLE "WMS_UNIDADE_LOGISTICA" ADD COLUMN IF NOT EXISTS "REF_CD_CARGA" INTEGER;
ALTER TABLE "WMS_UNIDADE_LOGISTICA" ADD COLUMN IF NOT EXISTS "CD_UNIDADE_ORIGEM" INTEGER;
ALTER TABLE "WMS_UNIDADE_LOGISTICA" ADD COLUMN IF NOT EXISTS "IDEMPOTENCY_KEY" VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uk_wms_unid_tenant_idem
  ON "WMS_UNIDADE_LOGISTICA" ("TENANT_ID", "IDEMPOTENCY_KEY")
  WHERE "IDEMPOTENCY_KEY" IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wms_unid_tenant_carga
  ON "WMS_UNIDADE_LOGISTICA" ("TENANT_ID", "REF_CD_CARGA");

CREATE INDEX IF NOT EXISTS idx_wms_unid_tenant_status
  ON "WMS_UNIDADE_LOGISTICA" ("TENANT_ID", "ST_UNIDADE");

COMMENT ON COLUMN "WMS_UNIDADE_LOGISTICA"."REF_CD_CARGA" IS
  'Carga em montagem que levou este palete. Não dá baixa no saldo oficial.';
COMMENT ON COLUMN "WMS_UNIDADE_LOGISTICA"."CD_UNIDADE_ORIGEM" IS
  'Palete de origem quando esta etiqueta é a sobra que volta para a estrutura.';
COMMENT ON COLUMN "WMS_UNIDADE_LOGISTICA"."IDEMPOTENCY_KEY" IS
  'Repetir a mesma carga ou a mesma sobra não cria outro palete.';
