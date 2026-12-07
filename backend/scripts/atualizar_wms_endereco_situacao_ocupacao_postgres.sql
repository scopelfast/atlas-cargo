-- Situação do endereço acompanha a mercadoria acondicionada.
-- Pode rodar de novo. Não mexe em BLOQUEADO nem INVENTARIO.
-- Não altera saldo oficial.

UPDATE "WMS_ENDERECO" e
   SET "SITUACAO" = CASE
         WHEN COALESCE((
           SELECT SUM(o."QTD")
             FROM "WMS_OCUPACAO_ENDERECO" o
            WHERE o."TENANT_ID" = e."TENANT_ID"
              AND o."CD_ENDERECO" = e."CD_ENDERECO"
         ), 0) > 0 THEN 'OCUPADO'
         ELSE 'LIVRE'
       END,
       "COR_SITUACAO" = CASE
         WHEN COALESCE((
           SELECT SUM(o."QTD")
             FROM "WMS_OCUPACAO_ENDERECO" o
            WHERE o."TENANT_ID" = e."TENANT_ID"
              AND o."CD_ENDERECO" = e."CD_ENDERECO"
         ), 0) > 0 THEN 'azul'
         ELSE 'verde'
       END,
       "DH_MAINTENANCE" = CURRENT_TIMESTAMP
 WHERE COALESCE(e."SITUACAO", 'LIVRE') IN ('LIVRE', 'OCUPADO')
   AND e."SITUACAO" IS DISTINCT FROM (
         CASE
           WHEN COALESCE((
             SELECT SUM(o."QTD")
               FROM "WMS_OCUPACAO_ENDERECO" o
              WHERE o."TENANT_ID" = e."TENANT_ID"
                AND o."CD_ENDERECO" = e."CD_ENDERECO"
           ), 0) > 0 THEN 'OCUPADO'
           ELSE 'LIVRE'
         END
       );
