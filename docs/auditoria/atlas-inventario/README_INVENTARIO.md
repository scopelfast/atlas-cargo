# Inventário técnico e funcional — Atlas Cargo

**Data da auditoria:** 02/12/2026  
**Escopo:** repositório `C:\atlas-cargo` (somente leitura do código, SQL versionado e documentação).  
**Alteração autorizada:** apenas os arquivos desta pasta. Nenhum código, banco, Git, script ou configuração existente foi modificado.  
**Testes:** não reexecutados. Resultados citados de Atlas Pay vêm de documentos internos (26–27/11/2026), não de uma corrida nova.

## Objetivo

Conhecer o que o Atlas Cargo já faz, o que está parcial, o que está só documentado e o que falta, para avaliar evolução e uma futura integração com o AXON ERP — sem implementar essa integração.

## Metodologia

1. Árvore do repositório, `README.md`, `backend/package.json`, `backend/app.js`, rotas, controllers, services, middlewares, telas em `backend/public`, scripts SQL e `docs/`.
2. O código prevalece sobre o documento quando divergem.
3. Uma tela, rota ou tabela isolada não foi tratada como fluxo pronto.
4. Segredos não foram lidos. `backend/.env` não foi aberto. Dumps em `backups/` não foram inspecionados (há dados reais de produção nesses arquivos).
5. O que não foi confirmado está marcado **NÃO VERIFICADO**.

Legenda de situação:

| Situação | Significado |
| --- | --- |
| IMPLEMENTADO E VALIDADO | Fluxo no código e evidência de teste executado. Nesta auditoria, só Atlas Pay tem suíte documentada — e ela **não foi reexecutada** em 02/12/2026. |
| IMPLEMENTADO SEM VALIDAÇÃO | Fluxo de ponta a ponta no código (tela + API + persistência), sem suíte automática reexecutada aqui. |
| PARCIAL | Parte do fluxo existe; falta etapa, regra ou integração. |
| SOMENTE INTERFACE | Tela sem backend correspondente confirmado. |
| SOMENTE BACKEND | API/serviço sem tela dedicada confirmada. |
| DOCUMENTADO MAS NÃO IMPLEMENTADO | Documento descreve; o código não entrega. |
| NÃO IMPLEMENTADO | Ausente no código e no banco versionado. |
| NÃO VERIFICADO | Não deu para confirmar nesta passagem. |

Separação usada nos relatórios: **fato** (arquivo/símbolo), **inferência**, **recomendação**.

## O que foi inspecionado

- Raiz: `README.md`, `script_db_postgres.sql`, scripts de backup, `INSTALACAO_OUTRO_SERVIDOR.md` (existência), `backend/docker-compose.yml`, `backend/Dockerfile`.
- Backend: `app.js`, `server.js` (via leitura de arquitetura), 55 arquivos em `routes/`, 35 controllers, ~123 services, 8 middlewares, `package.json`.
- Front: 45 módulos `backend/public/modulos/*/index.html`, app em `backend/public/motorista/`.
- Banco: `CREATE TABLE` em `script_db_postgres.sql` e `backend/scripts/*postgres.sql` (179 scripts incrementais). **137 nomes distintos**.
- Docs de produto, WMS, SaaS e Atlas Pay (amostra dirigida, não os 92 arquivos linha a linha).
- Git somente leitura: branch `main` alinhada a `origin/main` no commit `4c74c5a`; working tree versionada limpa; untracked locais (dumps e scripts de homologação).
- Referências externas: busca pública (HaulSync, Trenova, infiniteoo/wms, ERPNext/frota). Licenças **não** auditadas arquivo a arquivo. Código desses projetos **não** foi copiado.

## O que ficou pendente

| Pendência | Motivo |
| --- | --- |
| Conteúdo dos dumps `backups/*.dump` e `.sql` de dados | Podem conter dados pessoais e senhas. Proibido nesta auditoria. |
| Valores de `backend/.env` e se produção Marin está no ar | Não ler segredo; não acessar servidor. |
| Reexecução de `test_atlas_pay_*.js` | Scripts gravam fixtures no banco. |
| Cobertura linha a linha de `viagemmestre.controller.js` e de cada `script.js` de módulo | Arquivos muito grandes; amostragem por rota, símbolo e documento cruzado. |
| Comportamento real de RLS, isolamento e jobs em um Postgres ligado | Análise estática. Não há RLS no SQL versionado. |
| Maturidade de HaulSync/OCA no GitHub além do README público | Sem clonar repositórios. |
| Enforcement de teto de cargas e de motoristas | A UI de tenant tem limite de assentos e de sessões; teto operacional de carga não foi localizado. |

## Principais conclusões

**Fato.** O Atlas Cargo é um monólito Node.js (Express 4.21) + PostgreSQL (`pg`, SQL cru) + frontend estático HTML/JS em `backend/public`. Não há ORM Prisma. Não há CI (`.github` ausente). Não há RLS.

**Fato.** Três produtos convivem na mesma instalação e no mesmo banco: **Módulo Base** (cadastro, frota, usuários), **Torre Logística** (viagem, convocação, rastreio, chat, SOS) e **Gestão de Estoque** (WMS de terceiro com NF-e, OPL, lote, validade, inventário). O **Atlas Pay** cobra a plataforma (conexão e uso), não o frete do embarcador nem o contas a pagar do transportador.

**Fato.** O ciclo que está maduro é: cadastrar motorista → abrir viagem → convocar por WhatsApp (Switch Digital) → aceite no app ou em `/convocacao` → torre confirma → GPS/macro/POD → alertas. Carga de armazém pode gerar rascunho de viagem (`criarViagemRascunhoDeCarga`).

**Fato.** Não há CT-e, MDF-e, CIOT, RNTRC, vale-pedágio, tabela de frete, cotação, adiantamento, comissão, contas a pagar/receber clássicos, gateway Pix, boleto ou CNAB no código backend.

**Fato.** Riscos P0 de segurança no código: motorista sem senha gravada aceita qualquer senha (`motorista-app.controller.js`); senha legada da torre comparada em texto puro; JWT aceito em query string; isolamento só por `TENANT_ID` na aplicação; Socket.io sem token válido cai no tenant `default`.

**Inferência.** O produto está à frente de um TMS genérico de GitHub em convocação WhatsApp, bolsão de motorista e WMS de dono com validade. Está atrás de um TMS de transportadora (Trenova, ERPNext) em contabilidade, rating, acerto de motorista e fiscal.

**Recomendação.** Não duplicar cadastro mestre nem financeiro operacional dentro do Atlas se o AXON for o ERP. O Atlas deve permanecer dono da execução logística (convocação, viagem, torre, WMS operacional). O AXON deve nascer dono de fiscal, contábil, contratos comerciais de frete e tesouraria. Ver `12_INTEGRACAO_ATLAS_AXON.md`.

## Números desta auditoria

| Medida | Valor | Fonte |
| --- | ---: | --- |
| Módulos de tela (`public/modulos`) | 45 | glob `index.html` |
| Arquivos de rota | 55 | `backend/routes/*.js` |
| Declarações `router.get/post/put/patch/delete` | ~678 | contagem por arquivo; espelhadas em `/api` e `/cargas/api` |
| Controllers | 35 | glob |
| Services | ~123 | glob |
| Tabelas distintas no SQL versionado | 137 | união `script_db_postgres.sql` + incrementais |
| Scripts de teste nomeados `test_*.js` | 6 | `backend/scripts/` |
| Funcionalidades classificadas no inventário | 112 | `02_MODULOS_E_FUNCIONALIDADES.md` |

## Mapa dos relatórios

| Arquivo | Conteúdo |
| --- | --- |
| `01_ARQUITETURA_E_TECNOLOGIA.md` | Stack, boot, pastas, Git, dependências |
| `02_MODULOS_E_FUNCIONALIDADES.md` | Inventário funcional e notas de maturidade |
| `03_TMS_E_OPERACAO.md` | Ciclo da carga/viagem |
| `04_WMS_E_ARMAZEM.md` | O que existe de WMS |
| `05_SAAS_MULTITENANT_E_SEGURANCA.md` | Tenant, RBAC, riscos |
| `06_FINANCEIRO_ATLAS_PAY.md` | Pay × financeiro logístico |
| `07_INTEGRACOES_E_APIS.md` | Integrações e APIs |
| `08_BANCO_DE_DADOS.md` | Tabelas, integridade, ERD |
| `09_FRONTEND_E_EXPERIENCIA.md` | Telas, menus, UX |
| `10_TESTES_INFRA_E_PRODUCAO.md` | Qualidade e operação |
| `11_COMPARATIVO_GITHUB_ERP.md` | Referências externas |
| `12_INTEGRACAO_ATLAS_AXON.md` | Fronteiras propostas |
| `13_GAPS_RISCOS_E_ROADMAP.md` | Lacunas e próximos passos |
| `INVENTARIO_ARQUIVOS_EVIDENCIAS.md` | Arquivos que sustentam as conclusões |

## Nota de maturidade (escala)

0 inexistente · 1 iniciado · 2 parcial · 3 funcional com limitações · 4 funcional e testado no código/documentos · 5 maduro, documentado e validado em operação. **Nenhuma nota 5** foi atribuída: não houve prova operacional nesta auditoria e não há CI.
