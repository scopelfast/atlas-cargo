-- Saída com todas as notas conferidas no carregamento fica Conferida.
-- Em conferência só vale enquanto ainda falta nota. Pode rodar de novo.
UPDATE "WMS_CROSSDOCK_LOTE" l
   SET "STATUS_CARGA" = 'CONFERIDA',
       "DH_MAINTENANCE" = CURRENT_TIMESTAMP
 WHERE l."TP_FLUXO" = 'SAIDA'
   AND l."FGACTIVE" = 'S'
   AND l."STATUS_CARGA" IN ('RECEBIDA', 'EM_CONFERENCIA')
   AND EXISTS (
         SELECT 1
           FROM "WMS_CROSSDOCK_LOTE_NFE" n
          WHERE n."CD_LOTE" = l."CD_LOTE"
            AND n."TENANT_ID" = l."TENANT_ID"
            AND n."DH_DESVINCULO" IS NULL
       )
   AND NOT EXISTS (
         SELECT 1
           FROM "WMS_CROSSDOCK_LOTE_NFE" n
          WHERE n."CD_LOTE" = l."CD_LOTE"
            AND n."TENANT_ID" = l."TENANT_ID"
            AND n."DH_DESVINCULO" IS NULL
            AND COALESCE(n."FG_FISICA", 'N') <> 'S'
       );
