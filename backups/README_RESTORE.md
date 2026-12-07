# Restore do banco Atlas Cargo

**Guia completo (Cursor / outro servidor / espelho scopelfast):**  
veja na raiz do repo → [`INSTALACAO_OUTRO_SERVIDOR.md`](../INSTALACAO_OUTRO_SERVIDOR.md)

Dump atual gerado em **03/12/2026** a partir de `atlas_cargo_prd` (PostgreSQL, formato custom `-Fc`), já com o endereçamento (depósito, endereço, vínculo, ocupação, movimento de endereço e menu `6.5.Endereços`).
Arquivo: `backups/atlas_cargo_prd_20261204.dump`.
O snapshot imediatamente anterior à ativação é `backups/atlas_cargo_prd_pre_wms_endereco_pacote1_20261203_180832.dump`. O `atlas_cargo_prd_20261203.dump` continua o restore do cross-dock da Fase 1, sem estas tabelas.

Banco que **já existe** não restaura este dump por cima. Rode, nesta ordem:

1. `backend/scripts/adicionar_viagem_lote_saldo_postgres.sql`
2. `backend/scripts/adicionar_viagem_filha_auditoria_postgres.sql`
3. `backend/scripts/menu_do_banco_local_postgres.sql`
4. `backend/scripts/cadastro_tenant_vinculo_postgres.sql`
5. `backend/scripts/recuperacao_senha_log_postgres.sql`
6. `backend/scripts/saas_pedido_acesso_postgres.sql`
7. `backend/scripts/financeiro_atlas_pay_postgres.sql`
8. `backend/scripts/financeiro_atlas_pay_p0_constraints_postgres.sql`
9. `backend/scripts/financeiro_atlas_pay_p1_permissoes_postgres.sql`
10. `backend/scripts/apoio_whatsapp_log_postgres.sql` (Suporte / Pedido de apoio)
11. `backend/scripts/financeiro_atlas_pay_fase3_fechamento_uso_postgres.sql` (Atlas Pay Fase 3)
12. `backend/scripts/financeiro_atlas_pay_uk_comp_grupo_tipo_postgres.sql` (1 linha por tipo em Conexão/Uso)
13. `backend/scripts/financeiro_atlas_pay_pre_pix_operacao_postgres.sql` (baixa com ajuste + WhatsApp PIX/aviso)
14. `backend/scripts/financeiro_atlas_pay_conexao_dias_vencimento_postgres.sql`
15. `backend/scripts/financeiro_atlas_pay_decisao_cobranca_postgres.sql`
16. `backend/scripts/financeiro_atlas_pay_decisao_backfill_postgres.sql`
17. `backend/scripts/financeiro_atlas_pay_wa_templates_postgres.sql`
18. `backend/scripts/financeiro_atlas_pay_wa_automacao_controle_postgres.sql`
19. `backend/scripts/financeiro_atlas_pay_wa_tpl_padroes_seed_postgres.sql`
20. `backend/scripts/financeiro_atlas_pay_wa_pix_gerar_uso_postgres.sql`
21. `backend/scripts/financeiro_atlas_pay_inad_carencia_postgres.sql`
22. `backend/scripts/adicionar_wms_crossdock_fase1_postgres.sql` (cross-dock: carga, sequência, desvínculo e índice)
23. `backend/scripts/menu_estoque_crossdock_postgres.sql` (menu 6.3.Crossdocking para o admin)
24. `backend/scripts/adicionar_wms_endereco_informativo_postgres.sql` (depósito, endereço e vínculo)
25. `backend/scripts/adicionar_wms_ocupacao_endereco_postgres.sql` (ocupação e movimento de endereço)
26. `backend/scripts/menu_estoque_enderecos_postgres.sql` (menu 6.5.Endereços para o admin)
27. `backend/scripts/adicionar_wms_endereco_cena3d_postgres.sql` (lado, coordenadas 3D, medidas e origem do depósito)
28. `backend/scripts/atualizar_wms_endereco_passo_corredor_postgres.sql` (recalcula X/Y/Z: folga 0,15 m e corredor 2,80 m)
29. `backend/scripts/menu_estoque_acondicionamento_postgres.sql` (menu 5.3.Acondicionamento para o admin)
30. `backend/scripts/adicionar_permissao_liberar_mistura_posicao_postgres.sql` (autorização para um segundo produto na mesma posição, login admin)
31. `backend/scripts/adicionar_wms_unidade_logistica_postgres.sql` (etiqueta de palete: um código PLT por confirmação de acondicionamento)
32. `backend/scripts/atualizar_wms_endereco_situacao_ocupacao_postgres.sql` (endereço com mercadoria fica OCUPADO; vazio fica LIVRE; não mexe em bloqueado nem inventário)
33. `backend/scripts/separar_areas_endereco_sobrepostas_postgres.sql` (áreas do mesmo depósito que nasceram no mesmo ponto andam no X, com 4 m entre uma e outra; a primeira fica no lugar)
34. `backend/scripts/adicionar_wms_crossdock_carga_fase3_postgres.sql` (a carreta de crossdock: placa, embarcador, modo, romaneio, conferência por SKU e marca Embarcador no cadastro geral)
35. `backend/scripts/whatsapp_falha_dispensa_postgres.sql` (dispensa de falha de WhatsApp já vista, sem reenviar)
36. `backend/scripts/motivo_recusa_em_viagem_ou_carregado.sql` (motivo de recusa: em viagem por outra transportadora ou carregado)
37. `backend/scripts/tipoocorrencia_fim_fgsituacao_f.sql` (Viagem - Fim com marca F, para não ser tratada como início)

**Produção já no ar (só atualizar):** preferir `docs/ATUALIZACAO_PRODUCAO_ROBO.md` (`tools/atualizar-producao.ps1`).  
Emergência manual Atlas Pay: `docs/ATLAS_PAY_ATUALIZACAO_PRODUCAO_MARIN.md` (git pull + scripts do manifest + restart).  
Incluir também `backend/scripts/sistema_novidades_deploy_postgres.sql` (novidades + fila de deploy).

## Pré-requisitos no servidor novo

- PostgreSQL 14+ (preferível 16/18)
- Node.js LTS
- Arquivo `backend/.env` (não vai no Git — copiar do servidor atual e ajustar host/senha)

## Restaurar o dump

```bash
# criar banco vazio
createdb -U postgres atlas_cargo_prd

# restaurar
pg_restore -h localhost -U postgres -d atlas_cargo_prd --no-owner --no-acl backups/atlas_cargo_prd_20261204.dump
```

Windows (PowerShell), com `psql`/`pg_restore` no PATH ou em `C:\Program Files\PostgreSQL\*\bin\`:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -h localhost -U postgres -d atlas_cargo_prd --no-owner --no-acl backups\atlas_cargo_prd_20261204.dump
```

## App

```bash
cd backend
npm ci
# criar backend/.env com DB_* e demais chaves
node app.js
```

## O que NÃO está neste dump/commit

- `backend/.env` (segredos)
- uploads novos de CNH/áudio/comprovantes (dados pessoais) — copiar pasta `backend/public/uploads` à parte se precisar
