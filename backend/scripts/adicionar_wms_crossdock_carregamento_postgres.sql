-- Início e fim do carregamento da saída, no mesmo lote da descarga.
-- Idempotente. Não apaga nota nem saldo.

ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "DH_INICIO_CARREGAMENTO" TIMESTAMPTZ;
ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "DH_FIM_CARREGAMENTO" TIMESTAMPTZ;
ALTER TABLE "WMS_CROSSDOCK_LOTE" ADD COLUMN IF NOT EXISTS "DH_SAIDA" TIMESTAMPTZ;

COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."DH_INICIO_CARREGAMENTO" IS
  'Início do carregamento da saída desta carreta.';
COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."DH_FIM_CARREGAMENTO" IS
  'Fim do carregamento da saída desta carreta.';
COMMENT ON COLUMN "WMS_CROSSDOCK_LOTE"."DH_SAIDA" IS
  'Data e hora em que o veículo saiu. Vale para carga de entrada e de saída.';
