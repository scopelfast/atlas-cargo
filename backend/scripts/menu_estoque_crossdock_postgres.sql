-- Menu WMS — Crossdocking (programa estoque-crossdock).
-- PostgreSQL, idempotente. Executar no pgAdmin, banco atlas_cargo_prd.
-- Cria a atividade se ainda não existir e libera só para o usuário admin.
-- Não apaga atividade, usuário nem dado operacional.
-- Depois: sair e entrar de novo para o menu recarregar.

INSERT INTO "TIPOATIVIDADE" (
  "CDTIPOATIVIDADE", "DSTIPOATIVIDADE", "DSPROGRAMA", "FGACTIVE", "FGGRUPO", "CD_MODULO_PRODUTO"
)
SELECT
  (SELECT COALESCE(MAX("CDTIPOATIVIDADE"), 0) + 1 FROM "TIPOATIVIDADE"),
  '6.3.Crossdocking',
  'estoque-crossdock',
  'S',
  'WMS',
  (SELECT m."CD_MODULO" FROM "MODULO_PRODUTO" m WHERE m."CODIGO" = 'estoque' LIMIT 1)
WHERE NOT EXISTS (
  SELECT 1 FROM "TIPOATIVIDADE" t WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-crossdock'
);

UPDATE "TIPOATIVIDADE" t
SET "DSTIPOATIVIDADE" = '6.3.Crossdocking',
    "FGACTIVE" = 'S',
    "FGGRUPO" = 'WMS',
    "CD_MODULO_PRODUTO" = COALESCE(
      t."CD_MODULO_PRODUTO",
      (SELECT m."CD_MODULO" FROM "MODULO_PRODUTO" m WHERE m."CODIGO" = 'estoque' LIMIT 1)
    )
WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-crossdock';

-- 5.1.Cadastros estava duas vezes, no mesmo programa. Fica a atividade mais antiga.
UPDATE "TIPOATIVIDADE" t
SET "FGACTIVE" = 'N'
WHERE t."FGACTIVE" = 'S'
  AND TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-cadastros-wms'
  AND t."CDTIPOATIVIDADE" <> (
    SELECT MIN(o."CDTIPOATIVIDADE")
    FROM "TIPOATIVIDADE" o
    WHERE o."FGACTIVE" = 'S'
      AND TRIM(COALESCE(o."DSPROGRAMA", '')) = 'estoque-cadastros-wms'
  );

INSERT INTO "USUARIOATIVIDADE" ("SGUSUARIO", "CDTIPOATIVIDADE", "DHMAINTENANCE", "SGUSER", "SERVERORIG")
SELECT 'admin', t."CDTIPOATIVIDADE", CURRENT_TIMESTAMP, 'SYSTEM', 'menu-crossdock'
FROM "TIPOATIVIDADE" t
WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-crossdock'
  AND EXISTS (SELECT 1 FROM "USUARIO" u WHERE u."SGUSUARIO" = 'admin')
  AND NOT EXISTS (
    SELECT 1 FROM "USUARIOATIVIDADE" ua
    WHERE ua."SGUSUARIO" = 'admin' AND ua."CDTIPOATIVIDADE" = t."CDTIPOATIVIDADE"
  );

SELECT t."CDTIPOATIVIDADE", t."DSTIPOATIVIDADE", t."DSPROGRAMA",
       EXISTS (
         SELECT 1 FROM "USUARIOATIVIDADE" ua
         WHERE ua."SGUSUARIO" = 'admin' AND ua."CDTIPOATIVIDADE" = t."CDTIPOATIVIDADE"
       ) AS liberado_admin
FROM "TIPOATIVIDADE" t
WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-crossdock';
