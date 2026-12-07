-- Autorização para colocar um segundo produto na mesma posição.
-- PostgreSQL, idempotente. Não aparece no menu: o programa só libera a ação.
-- Concede ao login admin.

INSERT INTO "TIPOATIVIDADE" (
  "CDTIPOATIVIDADE",
  "DSTIPOATIVIDADE",
  "DSPROGRAMA",
  "FGACTIVE",
  "FGGRUPO",
  "DHMAINTENANCE",
  "SGUSER",
  "SERVERORIG",
  "TENANT_ID"
)
SELECT
  COALESCE(MAX(t."CDTIPOATIVIDADE"), 0) + 1,
  'Liberar outro produto na posição',
  'wms-acondicionamento-liberar-mistura',
  'S',
  'WMS',
  CURRENT_TIMESTAMP,
  'SYSTEM',
  'AppDVcargas',
  'default'
FROM "TIPOATIVIDADE" t
WHERE NOT EXISTS (
  SELECT 1
    FROM "TIPOATIVIDADE" x
   WHERE TRIM(COALESCE(x."DSPROGRAMA", '')) = 'wms-acondicionamento-liberar-mistura'
     AND COALESCE(x."TENANT_ID", 'default') = 'default'
);

INSERT INTO "USUARIOATIVIDADE" ("SGUSUARIO", "CDTIPOATIVIDADE", "DHMAINTENANCE", "SGUSER", "SERVERORIG")
SELECT
  u."SGUSUARIO",
  t."CDTIPOATIVIDADE",
  CURRENT_TIMESTAMP,
  'SYSTEM',
  'AppDVcargas'
FROM "USUARIO" u
CROSS JOIN "TIPOATIVIDADE" t
WHERE lower(trim(u."SGUSUARIO")) = 'admin'
  AND u."FGACTIVE" = 'S'
  AND TRIM(COALESCE(t."DSPROGRAMA", '')) = 'wms-acondicionamento-liberar-mistura'
  AND COALESCE(t."TENANT_ID", 'default') = 'default'
  AND t."FGACTIVE" = 'S'
  AND NOT EXISTS (
    SELECT 1
      FROM "USUARIOATIVIDADE" ua
     WHERE ua."SGUSUARIO" = u."SGUSUARIO"
       AND ua."CDTIPOATIVIDADE" = t."CDTIPOATIVIDADE"
  );
