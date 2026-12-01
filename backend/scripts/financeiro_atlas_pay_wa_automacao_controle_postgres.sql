-- Atlas Pay — automação WhatsApp (switches + tipos de log)
-- Idempotente. Defaults N = gestor precisa marcar para enviar.

BEGIN;

-- Ampliar tipos de FIN_WHATSAPP_LOG (controle: envio + skip auditado)
ALTER TABLE "FIN_WHATSAPP_LOG" DROP CONSTRAINT IF EXISTS "CK_FIN_WA_TIPO";
ALTER TABLE "FIN_WHATSAPP_LOG"
  ADD CONSTRAINT "CK_FIN_WA_TIPO" CHECK (
    "TIPO" IN (
      'PIX',
      'AVISO_ABERTA',
      'PIX_CONFIRMACAO',
      'BAIXA_PAGADOR',
      'BAIXA_TENANT',
      'SKIP_CONFIG'
    )
  );

-- Switches + templates de baixa por tenant
INSERT INTO "CONFIGURACAO" ("TENANT_ID", "CHAVE", "VALOR", "DESCRICAO")
SELECT t."TENANT_ID", v.chave, v.valor, v.descricao
  FROM (SELECT DISTINCT "TENANT_ID" FROM "CONFIGURACAO") t
 CROSS JOIN (VALUES
    ('fin_wa_pix_na_confirmacao', 'N',
     'Atlas Pay — S=enviar PIX WhatsApp na confirmação da carga (conexão)'),
    ('fin_wa_na_baixa_pagador', 'N',
     'Atlas Pay — S=enviar WhatsApp ao pagador (motorista/agenciador) na baixa'),
    ('fin_wa_na_baixa_tenant', 'N',
     'Atlas Pay — S=avisar tenant beneficiário por WhatsApp na baixa'),
    ('fin_wa_tpl_baixa_pagador', '',
     'Atlas Pay — modelo WhatsApp recibo baixa ao pagador (vazio = padrão)'),
    ('fin_wa_tpl_baixa_tenant', '',
     'Atlas Pay — modelo WhatsApp aviso baixa ao tenant (vazio = padrão)')
  ) AS v(chave, valor, descricao)
 WHERE NOT EXISTS (
   SELECT 1 FROM "CONFIGURACAO" c
    WHERE c."TENANT_ID" = t."TENANT_ID" AND c."CHAVE" = v.chave
 );

INSERT INTO "CONFIGURACAO" ("TENANT_ID", "CHAVE", "VALOR", "DESCRICAO")
SELECT 'default', v.chave, v.valor, v.descricao
  FROM (VALUES
    ('fin_wa_pix_na_confirmacao', 'N',
     'Atlas Pay — S=enviar PIX WhatsApp na confirmação da carga (conexão)'),
    ('fin_wa_na_baixa_pagador', 'N',
     'Atlas Pay — S=enviar WhatsApp ao pagador (motorista/agenciador) na baixa'),
    ('fin_wa_na_baixa_tenant', 'N',
     'Atlas Pay — S=avisar tenant beneficiário por WhatsApp na baixa'),
    ('fin_wa_tpl_baixa_pagador', '',
     'Atlas Pay — modelo WhatsApp recibo baixa ao pagador (vazio = padrão)'),
    ('fin_wa_tpl_baixa_tenant', '',
     'Atlas Pay — modelo WhatsApp aviso baixa ao tenant (vazio = padrão)')
  ) AS v(chave, valor, descricao)
 WHERE NOT EXISTS (
   SELECT 1 FROM "CONFIGURACAO" c
    WHERE c."TENANT_ID" = 'default' AND c."CHAVE" = v.chave
 );

COMMIT;
