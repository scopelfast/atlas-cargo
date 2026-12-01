-- Atlas Pay — dias de vencimento da conexão por tenant + backfill DH_VENCIMENTO
-- Regra: fin_conexao_dias_vencimento (0 = data da criação). America/Sao_Paulo.
-- Idempotente.

BEGIN;

-- Seeds (todos os tenants que já têm CONFIGURACAO + default)
INSERT INTO "CONFIGURACAO" ("TENANT_ID", "CHAVE", "VALOR", "DESCRICAO")
SELECT t."TENANT_ID", 'fin_conexao_dias_vencimento', '0',
       'Atlas Pay — dias após criação para vencimento da cobrança de conexão (0 = mesmo dia)'
  FROM (SELECT DISTINCT "TENANT_ID" FROM "CONFIGURACAO") t
 WHERE NOT EXISTS (
   SELECT 1 FROM "CONFIGURACAO" c
    WHERE c."TENANT_ID" = t."TENANT_ID"
      AND c."CHAVE" = 'fin_conexao_dias_vencimento'
 );

INSERT INTO "CONFIGURACAO" ("TENANT_ID", "CHAVE", "VALOR", "DESCRICAO")
SELECT 'default', 'fin_conexao_dias_vencimento', '0',
       'Atlas Pay — dias após criação para vencimento da cobrança de conexão (0 = mesmo dia)'
 WHERE NOT EXISTS (
   SELECT 1 FROM "CONFIGURACAO" c
    WHERE c."TENANT_ID" = 'default'
      AND c."CHAVE" = 'fin_conexao_dias_vencimento'
 );

-- Backfill: CONEXAO sem vencimento → criação (SP) + dias do tenant (default 0)
UPDATE "FIN_COBRANCA" c
   SET "DH_VENCIMENTO" = (
         ((c."DH_CRIACAO" AT TIME ZONE 'America/Sao_Paulo')::timestamp
          + (COALESCE(
               NULLIF(regexp_replace(TRIM(COALESCE(cfg."VALOR", '0')), '[^0-9]', '', 'g'), ''),
               '0'
             )::int * INTERVAL '1 day'))
       )
  FROM "CONFIGURACAO" cfg
 WHERE c."MODALIDADE" = 'CONEXAO'
   AND c."DH_VENCIMENTO" IS NULL
   AND c."DH_CRIACAO" IS NOT NULL
   AND cfg."TENANT_ID" = c."TENANT_ID"
   AND cfg."CHAVE" = 'fin_conexao_dias_vencimento';

-- Tenants sem a chave ainda: trata como 0 (data da criação)
UPDATE "FIN_COBRANCA" c
   SET "DH_VENCIMENTO" = ((c."DH_CRIACAO" AT TIME ZONE 'America/Sao_Paulo')::timestamp)
 WHERE c."MODALIDADE" = 'CONEXAO'
   AND c."DH_VENCIMENTO" IS NULL
   AND c."DH_CRIACAO" IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM "CONFIGURACAO" cfg
      WHERE cfg."TENANT_ID" = c."TENANT_ID"
        AND cfg."CHAVE" = 'fin_conexao_dias_vencimento'
   );

COMMIT;
