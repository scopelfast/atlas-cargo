-- Dispensa de falha de WhatsApp já vista, sem reenviar.
-- Idempotente. A linha some do alerta enquanto esta tentativa continuar sendo a última.
-- Uma falha nova (outro ID de log) volta a aparecer.

CREATE TABLE IF NOT EXISTS "WHATSAPP_FALHA_DISPENSA" (
  "ID" bigserial PRIMARY KEY,
  "TENANT_ID" varchar(64) NOT NULL,
  "ORIGEM" varchar(20) NOT NULL,
  "ID_LOG" bigint NOT NULL,
  "TIPO" varchar(30) NOT NULL,
  "DH_DISPENSA" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "SGUSUARIO" varchar(80) NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "UX_WA_FALHA_DISPENSA"
  ON "WHATSAPP_FALHA_DISPENSA" ("TENANT_ID", "ORIGEM", "ID_LOG");
