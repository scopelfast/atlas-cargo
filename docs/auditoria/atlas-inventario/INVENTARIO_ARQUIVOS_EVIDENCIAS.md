# Inventário de arquivos e evidências

Auditoria de 02/12/2026. Leitura apenas. `backend/.env` e dumps em `backups/` **não** foram abertos.

## Raiz e operação

| Arquivo | Uso na conclusão |
| --- | --- |
| `README.md` | Mapa de módulos, bolsão, Switch, aviso de que `docs/` não é manual corrente |
| `backend/package.json` | Stack 1.4.0, dependências, ausência de test runner |
| `backend/app.js` | Montagem `/api` e `/cargas/api`, helmet, CORS |
| `backend/server.js` | Porta, JWT curto, Socket.io, jobs |
| `backend/server-https.js` | HTTPS sem socket |
| `backend/Dockerfile`, `backend/docker-compose.yml` | Porta 3000 × 3001 |
| `backend/.env.example` | Nomes de variáveis |
| `script_db_postgres.sql` | 79 tabelas base |
| `backend/scripts/*postgres.sql` | Incrementais, 137 nomes na união |
| `tools/atualizar-producao.ps1` | Deploy por pull |
| `fazer-backup-db.bat`, `backups/README_RESTORE.md` | Backup sem prova de restore |
| `.gitignore` | Existência; cobertura de dump não rechecada linha a linha |

Git: `main` = `origin/main` em `4c74c5a`, árvore rastreada limpa, untracked de homologação e dumps.

## Segurança e tenant

| Arquivo | Símbolo | Conclusão |
| --- | --- | --- |
| `backend/middleware/auth.middleware.js` | Bearer, `x-token`, `query.token` | JWT na URL |
| `backend/middleware/tenant.middleware.js` | `tenantIdFromDecoded` | Claim ou default |
| `backend/middleware/tower-auth-chain.middleware.js` | `towerAuthAndTenant` | Cadeia padrão |
| `backend/middleware/tenant-module.middleware.js` | `requireTenantModule` | 403 de licença |
| `backend/middleware/saas-admin.middleware.js` | atividade `gerenciar-tenants-saas` | Admin de plataforma por menu |
| `backend/middleware/security-hardening.middleware.js` | `blockDangerousEndpointsInProduction`, rate limit | SQL ad-hoc e limite de login |
| `backend/middleware/financeiro-auth.middleware.js` | guarda do Pay | Terceira porta |
| `backend/services/tenant-entitlements.service.js` | `SAAS_MODULO` como fonte | Doc JSON está velho |
| `backend/services/socket-tenant.service.js` | fallback `default` | Risco de sala |
| `backend/controllers/auth.controller.js` | bcrypt ou texto puro; TTL | P0 legado |
| `backend/controllers/motorista-app.controller.js` | ~599, ~4233 | Qualquer senha se vazia |
| `backend/services/cadastro-bolsao.service.js` | bolsão | Multi-torre |
| `backend/services/pedido-acesso.service.js` | liberar tenant | Onboarding |
| `backend/services/excluir-tenant.service.js` | exclusão | Plataforma |
| `backend/services/limpeza-teste.service.js` | limpa operação | Não apaga mestre |
| `docs/SAAS_MODULOS_LICENCA.md` | JSON | Divergente |
| `docs/PLANO_SAAS_MULTITENANT_SEGURANCA.md` | plano | Não tratado como comportamento atual |

## TMS

| Arquivo | Conclusão |
| --- | --- |
| `backend/controllers/viagemmestre.controller.js` | Situações, convocação, confirmar, desistir, reativar, `VLFRETE`, gate Pay |
| `backend/routes/viagemmestre.routes.js` | ~46 rotas |
| `backend/routes/viagem-public.routes.js` | Link público |
| `backend/services/viagem-lote-saldo.service.js` | Filha e saldo |
| `backend/services/whatsapp-switch-digital.service.js` | Canal |
| `backend/controllers/motorista-app.controller.js` | Aceite, GPS, macro, cargas disponíveis |
| `backend/routes/delivery-proof.routes.js` | POD |
| `backend/services/alert-service.js` | ETA e desvio |
| `backend/controllers/oportunidades-campanhas.controller.js` | Campanha |
| `backend/controllers/relatorio-convocacoes.controller.js` | Funil |
| `backend/routes/reputation.routes.js` | Ranking com API |
| `backend/public/motorista/REGRAS_FGSITVIAGEM_E_FLUXO_VIAGEM.md` | Situação `M` não tratada |

Busca sem hit relevante para tarifa, cotação, CIOT, CT-e, MDF-e, adiantamento, comissão, vale-pedágio, Asaas, Stripe, boleto, CNAB, `ROW LEVEL SECURITY`.

## WMS

Controllers e rotas `wms-*.js` (cadastro, recebimento, separação, carga, expedição, inventário, transferência, baixa, relatórios, dashboard, reservas, diagnóstico, auditoria). Services: `wms-movimento-estoque.service.js` (idempotência), `wms-inventario.service.js`, `wms-cobranca-operacional.service.js`, `wms-nfe-xml-parse.service.js`, `wms-opl-parser.service.js`, `wms-opl-reserva-picking.service.js`, `wms-transferencia-dono.service.js`, `wms-baixa-estoque.service.js`. Ponte: `criarViagemRascunhoDeCarga` em `wms-carga.controller.js`.

Manuais úteis com ressalva do README: `docs/WMS_INVENTARIO_MANUAL_OPERADOR.md`, `docs/WMS_INVENTARIO_ORIENTACAO_PROCESSO.md`, `docs/WMS_ONDE_RELATORIOS_E_DASHBOARD.md`.

## Financeiro

| Arquivo | Conclusão |
| --- | --- |
| `backend/routes/financeiro.routes.js` | 34 rotas |
| `backend/constants/financeiro-permissoes.js` | 14 códigos `FIN_*` |
| `backend/services/financeiro-cobranca.service.js` | Conexão e baixa |
| `backend/services/financeiro-fechamento-uso.service.js` | Competência |
| `backend/services/financeiro-inadimplencia.service.js` | Gate |
| `backend/services/financeiro-whatsapp.service.js` | Pix estático |
| `backend/services/financeiro-permissoes.service.js` | STRICT |
| `backend/utils/financeiro-tenant-alvo.js` | Header só no `default` |
| `docs/ATLAS_PAY.md` | Status 26/11 e contagem de testes |
| `docs/ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md` | Não implementar ainda |
| `backend/scripts/test_atlas_pay_*.js` | Suítes; não rodadas aqui |

## Front

45× `backend/public/modulos/*/index.html` listados no relatório 09. Casca: `backend/public/dashboard.html`, `backend/public/css/dark-mode.css`. Inventários anteriores do time: `docs/INVENTARIO_FUNCIONAL_ATLAS_CARGO.md` (parcialmente desatualizado no ranking), `docs/INVENTARIO_COMPLETO_TELAS_ATLAS_CARGO.md`, `docs/MAPA_NAVEGACAO_ATLAS_CARGO.md`.

## Integrações

`consulta-publica.service.js` (BrasilAPI, ViaCEP), `mapa-rota-fetch.service.js` (OSRM), `transcricao.service.js` (OpenAI), `mailout-smtp.service.js`, `apoio-whatsapp.service.js`, `routes/apoio.routes.js`.

## Contagens usadas nos relatórios

| Medida | Como foi obtida |
| --- | --- |
| 45 módulos | glob `backend/public/modulos/*/index.html` |
| 55 rotas-arquivo | glob `backend/routes/*.js` |
| ~678 handlers | soma de `router.(get\|post\|put\|patch\|delete)` por arquivo |
| 35 controllers, ~123 services | glob |
| 137 tabelas | união de `CREATE TABLE` no script base e nos incrementais, deduplicada na inspeção de banco |
| 112 funcionalidades | tabela do relatório 02 |
| 6 scripts de teste | glob `backend/scripts/test_*.js` |

## O que esta pasta não prova

- Que a produção responde.
- Que os PASS de 26/11 se repetem hoje.
- Que cada uma das ~678 rotas filtra `TENANT_ID`.
- Conteúdo de dados reais.
- Licença completa dos repositórios citados no relatório 11.
