-- Separa áreas do mesmo depósito que foram geradas no mesmo ponto do mapa.
-- A primeira área de cada depósito fica onde está.
-- Cada área criada depois, se ainda encostar na anterior, anda no X com 4 m de vão.
-- Rodar de novo não move o que já está separado.

DO $$
DECLARE
  rec record;
  borda numeric;
  dx numeric;
BEGIN
  FOR rec IN
    SELECT e."TENANT_ID", e."CD_DEPOSITO", UPPER(TRIM(COALESCE(e."SETOR", ''))) AS setor,
           MIN(e."CD_ENDERECO") AS primeiro,
           MIN(e."COORD_X") AS minx
      FROM "WMS_ENDERECO" e
     WHERE e."COORD_X" IS NOT NULL
       AND TRIM(COALESCE(e."SETOR", '')) <> ''
     GROUP BY e."TENANT_ID", e."CD_DEPOSITO", UPPER(TRIM(COALESCE(e."SETOR", '')))
     ORDER BY e."TENANT_ID", e."CD_DEPOSITO", MIN(e."CD_ENDERECO")
  LOOP
    SELECT MAX(o."COORD_X" + COALESCE(o."LARGURA_M", 1.2) / 2)
      INTO borda
      FROM "WMS_ENDERECO" o
     WHERE o."TENANT_ID" = rec."TENANT_ID"
       AND o."CD_DEPOSITO" = rec."CD_DEPOSITO"
       AND o."CD_ENDERECO" < rec.primeiro
       AND UPPER(TRIM(COALESCE(o."SETOR", ''))) <> rec.setor
       AND o."COORD_X" IS NOT NULL;

    IF borda IS NULL THEN
      CONTINUE;
    END IF;
    IF rec.minx >= borda + 0.05 THEN
      CONTINUE;
    END IF;

    dx := round((borda + 4 - rec.minx)::numeric, 3);
    UPDATE "WMS_ENDERECO"
       SET "COORD_X" = round(("COORD_X" + dx)::numeric, 3)
     WHERE "TENANT_ID" = rec."TENANT_ID"
       AND "CD_DEPOSITO" = rec."CD_DEPOSITO"
       AND UPPER(TRIM(COALESCE("SETOR", ''))) = rec.setor;
  END LOOP;
END $$;
