-- Cidade e UF do destinatário na NF-e de entrada (XML enderDest ou entrega).
-- PostgreSQL, idempotente.
-- Executar no pgAdmin, banco atlas_cargo_prd.
-- A grade de Crossdocking (Notas que chegaram) mostra o nome concatenado com esta cidade.

ALTER TABLE "WMS_NFE_ENTRADA"
  ADD COLUMN IF NOT EXISTS "XMUN_DEST" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "UF_DEST" VARCHAR(2);

COMMENT ON COLUMN "WMS_NFE_ENTRADA"."XMUN_DEST" IS
  'Município do destinatário (ou do local de entrega, se o XML tiver a tag entrega).';
COMMENT ON COLUMN "WMS_NFE_ENTRADA"."UF_DEST" IS
  'UF do destinatário (ou do local de entrega).';
