-- Atlas Pay — PIX WhatsApp ao gerar cobrança de uso/mensalidade (tenant default)
-- Idempotente.

BEGIN;

-- Lista completa (não reduzir tipos em scripts posteriores)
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

INSERT INTO "CONFIGURACAO" ("TENANT_ID", "CHAVE", "VALOR", "DESCRICAO")
SELECT 'default', v.chave, v.valor, v.descricao
  FROM (VALUES
    ('fin_wa_pix_no_gerar_uso', 'N',
     'Atlas Pay — S=enviar PIX WhatsApp ao agenciador ao gerar cobrança de uso/mensalidade (só default)')
  ) AS v(chave, valor, descricao)
 WHERE NOT EXISTS (
   SELECT 1 FROM "CONFIGURACAO" c
    WHERE c."TENANT_ID" = 'default' AND c."CHAVE" = v.chave
 );

COMMIT;
