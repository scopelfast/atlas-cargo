-- Recalcula as coordenadas do galpão já gerado.
-- Prédios da mesma rua ficam quase colados: passo = 1,20 m + 0,15 m.
-- Corredor central = 2,80 m entre as faces. Idempotente.

UPDATE "WMS_ENDERECO" e
   SET "LARGURA_M" = 1.2,
       "PROFUNDIDADE_M" = 1,
       "ALTURA_M" = 1.5,
       "ALTURA_NIVEL_M" = 1.5,
       "LARGURA_CORREDOR_M" = 2.8,
       "DISTANCIA_PREDIOS_M" = 0.15,
       "DISTANCIA_RUAS_M" = 2,
       "COORD_X" = round((floor((NULLIF(regexp_replace(e."MODULO", '[^0-9]', '', 'g'), '')::numeric - 1) / 2) * 1.35)::numeric, 3),
       "COORD_Y" = round(((GREATEST(NULLIF(regexp_replace(e."NIVEL", '[^0-9]', '', 'g'), '')::numeric, 1) - 1) * 1.5)::numeric, 3),
       "COORD_Z" = round((
         (GREATEST(NULLIF(regexp_replace(e."RUA", '[^0-9]', '', 'g'), '')::numeric, 1) - 1) * 6.8
         + CASE WHEN e."LADO" = 'Direito' THEN 1.9 ELSE -1.9 END
       )::numeric, 3)
 WHERE e."LADO" IN ('Direito', 'Esquerdo')
   AND e."CODIGO" LIKE 'ATIV-A%'
   AND NULLIF(regexp_replace(COALESCE(e."MODULO", ''), '[^0-9]', '', 'g'), '') IS NOT NULL
   AND NULLIF(regexp_replace(COALESCE(e."RUA", ''), '[^0-9]', '', 'g'), '') IS NOT NULL
   AND NULLIF(regexp_replace(COALESCE(e."NIVEL", ''), '[^0-9]', '', 'g'), '') IS NOT NULL;
