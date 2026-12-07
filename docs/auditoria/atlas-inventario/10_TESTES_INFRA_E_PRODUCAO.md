# 10 — Testes, infraestrutura e produção

## Testes que existem

Não há Jest, Vitest, Mocha nem Playwright no `package.json`. Não há pasta `tests/`. Não há script `npm test`.

| Arquivo | Natureza | Banco | O que o cabeçalho cobre |
| --- | --- | --- | --- |
| `backend/scripts/test_atlas_pay_p1_permissoes.js` | Unitário de permissão | Não aplica DDL | Catálogo e middleware `FIN_*` |
| `backend/scripts/test_atlas_pay_fases_1_2.js` | Integração | Sim, fixture | Contrato e conexão |
| `backend/scripts/test_atlas_pay_fase3_fechamento_uso.js` | Integração | Sim | Fechamento |
| `backend/scripts/test_atlas_pay_fase4_inadimplencia.js` | Integração | Sim | Gate |
| `backend/scripts/test_atlas_pay_d01_d02_desistencia.js` | Integração | Sim | Desistência × cobrança |
| `backend/scripts/test_apoio_whatsapp.js` | Misto | Pode abrir pool | Não dispara WhatsApp sem destino |

Resultados escritos em `docs/ATLAS_PAY.md` (26/11/2026): fases 1–2 21/0/0, P1 23/0, fase 3 32/0/0, fase 4 29/0/0, UI 13/13. **Não reexecutados em 02/12/2026.** O doc diz que fixtures foram apagadas do HML em 27/11 e que a suíte pode recriá-las. Rodar esses scripts num banco compartilhado **altera dados**. Por isso não rodaram aqui.

Homologação de tela: `docs/atlas_pay_homologacao_ui/_homolog_atlas_pay_ui.mjs` e PNGs. É um script de evidência, não gate de CI.

Scripts `wms:*` no `package.json` são operações (importar catálogo, auditar KPI, sincronizar ledger), não testes de regressão. `wms:sync-ledger-dry` é dry-run.

## O que não tem teste automático

- Isolamento entre tenants.
- Login, senha legada, motorista sem senha.
- Convocação, aceite público, confirmação concorrente.
- Parse de NF-e, reserva OPL, expedição, inventário.
- Switch Digital (contrato HTTP).
- Webhook sem assinatura.
- Regressão visual.
- Carga e concorrência.

**Inferência.** A rede de segurança do produto é revisão humana e o banco de HML. Isso explica a nota 4 dos módulos maduros e a recusa da nota 5.

## Logs e falha

- `console.log/warn/error` no processo. Sem correlação de request id obrigatória (**NÃO VERIFICADO** se algum middleware gera id).
- Sentry, Prometheus, Grafana, OpenTelemetry, Winston, Pino: ausentes do `package.json`.
- Falha de WhatsApp fica em tabela de log quando o código grava `LOG_ENVIO_WHATSAPP` / `FIN_WHATSAPP_LOG`. Falha genérica de API vira JSON 500 com mensagem. Detalhe de erro interno em produção **NÃO VERIFICADO**.

## Backup e restauração

| Peça | Função |
| --- | --- |
| `fazer-backup-db.bat` | `pg_dump` local |
| `restaurar-backup-db.bat` / `.sh` | restore |
| `docs/BACKUP_RESTORE_PGADMIN.md` | procedimento |
| `backups/README_RESTORE.md` | restore do dump de referência |
| Dumps `atlas_cargo_prd_*.dump` | cópias de banco. **Não abertos** |

Não há teste de restore registrado nesta auditoria. Não há retenção automática visível no Git além do robô de atualização. **NÃO VERIFICADO** se a VPS agenda o `pg_dump`.

## Docker, CI, deploy, rollback

| Peça | Estado |
| --- | --- |
| `backend/Dockerfile` | Node 20, `npm install --production`, `node server.js` |
| `backend/docker-compose.yml` | Um serviço, sem Postgres, porta 8083→3000 contra default 3001 |
| `.github` | Ausente |
| `tools/atualizar-producao.ps1` | pull, aplica SQL do manifest, npm, restart |
| `tools/deploy.config.ps1.example` | modelo sem segredo |
| `tools/agendar-atualizacao-producao.ps1` | agenda |
| `backend/scripts/producao_manifest.txt` | lista do que o robô aplica |
| Rollback de aplicação | Não há release imutável. O robô acompanha o Git. Voltar é checkout de commit + restore de banco, manual |
| Ambientes | Local, menção a HML no doc do Pay, menção a produção Marin no doc de atualização. Diferença exata de env **NÃO VERIFICADA** (`.env` não lido) |

**Risco P1 operacional:** atualizar produção por `git pull` na branch `main` sem CI e sem tag. Um commit ruim chega no restart seguinte.

**Risco P2:** compose não sobe o banco nem fixa `PORT`. Não é o caminho documentado da VPS (Node + Postgres instalados), e também não é um compose utilizável sozinho.

## Observabilidade de negócio que existe sem APM

- Logs de acesso (menu 4.6).
- Log de WhatsApp por convocação.
- Log de recuperação de senha sem o código.
- Eventos de cobrança e de permissão do Pay.
- Auditoria de derivação de viagem-filha.
- Jobs WMS com tabelas de log (`WMS_RELATORIO_VENCIMENTO_ENVIO`, `WMS_CATEGORIA_SUGESTAO_JOB_LOG`).
- Novidades de deploy (`SISTEMA_NOVIDADE`, `SISTEMA_DEPLOY_SCRIPT`).

Isso ajuda a operação. Não alerta sozinho se o processo cair.

## Nota

Qualidade automatizada: **1**. Operação por script e backup documentado: **2**. Atlas Pay é a única ilha com testes repetíveis, e mesmo assim fora de CI: **3** só para esse módulo, já notado como 4 no conjunto funcional porque o fluxo e os testes existem no repositório.
