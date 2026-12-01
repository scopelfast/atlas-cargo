-- Atlas Pay — carência de bloqueio por inadimplência (controle $$$)
-- Idempotente.

BEGIN;

ALTER TABLE "FIN_CONTRATO"
  ADD COLUMN IF NOT EXISTS "DIAS_BLOQUEIO_APOS_VENCIMENTO" integer NOT NULL DEFAULT 3;

COMMENT ON COLUMN "FIN_CONTRATO"."DIAS_BLOQUEIO_APOS_VENCIMENTO" IS
  'Dias de atraso após DH_VENCIMENTO antes do BLOQUEIO (0 = bloqueia ao vencer). Só com POLITICA=BLOQUEIO.';

-- Garante default em linhas antigas (ADD COLUMN já aplica DEFAULT no PG)
UPDATE "FIN_CONTRATO"
   SET "DIAS_BLOQUEIO_APOS_VENCIMENTO" = 3
 WHERE "DIAS_BLOQUEIO_APOS_VENCIMENTO" IS NULL;

-- Tipos de log (lista completa — este script é o último da sequência)
ALTER TABLE "FIN_WHATSAPP_LOG" DROP CONSTRAINT IF EXISTS "CK_FIN_WA_TIPO";
ALTER TABLE "FIN_WHATSAPP_LOG"
  ADD CONSTRAINT "CK_FIN_WA_TIPO" CHECK (
    "TIPO" IN (
      'PIX',
      'AVISO_ABERTA',
      'PIX_CONFIRMACAO',
      'PIX_GERAR_USO',
      'BAIXA_PAGADOR',
      'BAIXA_TENANT',
      'SKIP_CONFIG',
      'INAD_PRE',
      'INAD_BLOQ',
      'INAD_SUPORTE'
    )
  );

COMMIT;
