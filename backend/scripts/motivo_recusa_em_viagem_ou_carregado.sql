-- Motivo de recusa: motorista em viagem por outra transportadora ou já carregado.
-- Idempotente: pode rodar de novo.

INSERT INTO "MOTIVORECUSA" ("DSMOTIVO", "FGACTIVE", "SGUSERINCLUSAO", "SERVERORIG")
SELECT 'Em viagem (outra transportadora) ou carregado', 'A', 'SYSTEM', 'AppDVcargas'
WHERE NOT EXISTS (
  SELECT 1 FROM "MOTIVORECUSA"
  WHERE "DSMOTIVO" = 'Em viagem (outra transportadora) ou carregado'
);
