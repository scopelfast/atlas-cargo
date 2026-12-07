-- Menu WMS — Acondicionamento (programa estoque-acondicionamento).
-- PostgreSQL, idempotente. Executar no pgAdmin, banco atlas_cargo_prd.
-- Cria a atividade se ainda não existir e libera só para o usuário admin.
-- Não apaga atividade, usuário nem dado operacional.
-- Depois: sair e entrar de novo para o menu recarregar.

INSERT INTO "TIPOATIVIDADE" (
  "CDTIPOATIVIDADE", "DSTIPOATIVIDADE", "DSPROGRAMA", "FGACTIVE", "FGGRUPO", "CD_MODULO_PRODUTO"
)
SELECT
  (SELECT COALESCE(MAX("CDTIPOATIVIDADE"), 0) + 1 FROM "TIPOATIVIDADE"),
  '5.3.Acondicionamento',
  'estoque-acondicionamento',
  'S',
  'WMS',
  (SELECT m."CD_MODULO" FROM "MODULO_PRODUTO" m WHERE m."CODIGO" = 'estoque' LIMIT 1)
WHERE NOT EXISTS (
  SELECT 1 FROM "TIPOATIVIDADE" t WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-acondicionamento'
);

UPDATE "TIPOATIVIDADE" t
SET "DSTIPOATIVIDADE" = '5.3.Acondicionamento',
    "FGACTIVE" = 'S',
    "FGGRUPO" = 'WMS',
    "CD_MODULO_PRODUTO" = COALESCE(
      t."CD_MODULO_PRODUTO",
      (SELECT m."CD_MODULO" FROM "MODULO_PRODUTO" m WHERE m."CODIGO" = 'estoque' LIMIT 1)
    )
WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-acondicionamento';

INSERT INTO "USUARIOATIVIDADE" ("SGUSUARIO", "CDTIPOATIVIDADE", "DHMAINTENANCE", "SGUSER", "SERVERORIG")
SELECT 'admin', t."CDTIPOATIVIDADE", CURRENT_TIMESTAMP, 'SYSTEM', 'menu-acondicionamento'
FROM "TIPOATIVIDADE" t
WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-acondicionamento'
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
WHERE TRIM(COALESCE(t."DSPROGRAMA", '')) = 'estoque-acondicionamento';
