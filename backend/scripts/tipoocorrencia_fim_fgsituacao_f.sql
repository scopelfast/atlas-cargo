-- Viagem - Fim usa a marca F (fim de rota), a mesma da sequência do app do motorista.
-- Com marca T ela era tratada como Viagem - Início e a etapa seguinte saía errada.
-- Idempotente: pode rodar de novo.

UPDATE "TIPOOCORRENCIA"
   SET "FGSITUACAO" = 'F',
       "SEQ" = 1
 WHERE lower(trim("DSTIPOOCORRENCIA")) = 'viagem - fim'
   AND (
     TRIM(COALESCE("FGSITUACAO", '')) IS DISTINCT FROM 'F'
     OR "SEQ" IS DISTINCT FROM 1
   );
