# Restore do banco Atlas Cargo

**Guia completo (Cursor / outro servidor / espelho scopelfast):**  
veja na raiz do repo → [`INSTALACAO_OUTRO_SERVIDOR.md`](../INSTALACAO_OUTRO_SERVIDOR.md)

Dump atual gerado em **29/11/2026** a partir de `atlas_cargo_prd` (PostgreSQL, formato custom `-Fc`), com Atlas Pay (pré-PIX: ajuste na baixa, WhatsApp PIX/aviso, dashes) + fases 1–4 e Apoio WhatsApp.
Arquivo: `backups/atlas_cargo_prd_20261129.dump`. O `atlas_cargo_prd_20261127.dump` é o snapshot anterior.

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
pg_restore -h localhost -U postgres -d atlas_cargo_prd --no-owner --no-acl backups/atlas_cargo_prd_20261129.dump
```

Windows (PowerShell), com `psql`/`pg_restore` no PATH ou em `C:\Program Files\PostgreSQL\*\bin\`:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -h localhost -U postgres -d atlas_cargo_prd --no-owner --no-acl backups\atlas_cargo_prd_20261129.dump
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
