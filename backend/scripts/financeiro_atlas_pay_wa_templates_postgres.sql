-- Atlas Pay — templates WhatsApp (aviso / PIX) por tenant
-- Idempotente. Vazio = texto padrão do sistema (código).

BEGIN;

INSERT INTO "CONFIGURACAO" ("TENANT_ID", "CHAVE", "VALOR", "DESCRICAO")
SELECT t."TENANT_ID", v.chave, '', v.descricao
  FROM (SELECT DISTINCT "TENANT_ID" FROM "CONFIGURACAO") t
 CROSS JOIN (VALUES
    ('fin_wa_tpl_aviso', 'Atlas Pay — modelo WhatsApp aviso fatura aberta (vazio = padrão)'),
    ('fin_wa_tpl_pix', 'Atlas Pay — modelo WhatsApp envio chave PIX (vazio = padrão)')
  ) AS v(chave, descricao)
 WHERE NOT EXISTS (
   SELECT 1 FROM "CONFIGURACAO" c
    WHERE c."TENANT_ID" = t."TENANT_ID" AND c."CHAVE" = v.chave
 );

-- Garante default mesmo sem outras configs
INSERT INTO "CONFIGURACAO" ("TENANT_ID", "CHAVE", "VALOR", "DESCRICAO")
SELECT 'default', v.chave, '', v.descricao
  FROM (VALUES
    ('fin_wa_tpl_aviso', 'Atlas Pay — modelo WhatsApp aviso fatura aberta (vazio = padrão)'),
    ('fin_wa_tpl_pix', 'Atlas Pay — modelo WhatsApp envio chave PIX (vazio = padrão)')
  ) AS v(chave, descricao)
 WHERE NOT EXISTS (
   SELECT 1 FROM "CONFIGURACAO" c
    WHERE c."TENANT_ID" = 'default' AND c."CHAVE" = v.chave
 );

COMMIT;
