# 06 — Financeiro e Atlas Pay

## Duas coisas diferentes

| | Financeiro da operação logística | Atlas Pay |
| --- | --- | --- |
| Pergunta | Quanto vale o frete, quem adianta, quem acerta o motorista, o que o dono do estoque deve pelo serviço? | Quanto o **tenant** deve pelo software? |
| O que existe | `VIAGEMMESTRE.VLFRETE` digitado. Proposta de frete na divergência de placas. Apuração WMS de armazenagem e expedição | Contrato, cobrança de conexão, fechamento de uso, inadimplência, baixa manual, Pix estático |
| O que não existe | Contas a pagar, contas a receber, boleto do frete, CIOT, comissão, adiantamento, centro de custo, razão contábil | Gateway, QR dinâmico, conciliação bancária, NFS-e da mensalidade |

Não misturar os dois numa integração com o AXON. O valor de frete pode **alimentar** a base de cálculo da conexão (`criarCobrancaConexaoNaConfirmacao` usa `VLFRETE` e percentual). Isso é ponte, não contas a receber.

## Fases — documento × código

Fonte de status: `docs/ATLAS_PAY.md` (atualizado 26/11/2026). Código: `backend/routes/financeiro.routes.js` (34 declarações), services `financeiro-*.service.js`. **As suítes não foram reexecutadas em 02/12/2026.** Os números PASS abaixo são citação do documento, não medição nova.

| Fase | O que é | No código | Teste citado | Situação nesta auditoria |
| --- | --- | --- | --- | --- |
| 1–2 | Contrato versionado e cobrança de conexão na confirmação. Regra padrão **N** | `financeiro-cobranca.service.js`, `financeiro_atlas_pay_postgres.sql` | 21/0/0 | IMPLEMENTADO — validação documentada, não reexecutada |
| P0 | CHECKs, FKs, imutabilidade de valor, evento append-only | script P0 | `RESULTADO_TESTES_P0_2` | IMPLEMENTADO no SQL versionado. Apply no banco real **NÃO VERIFICADO** (dump não lido) |
| P1 | `FIN_*`, STRICT, bootstrap `FINANCEIRO_ADMIN` | `financeiro-permissoes.service.js` | 23/0 | IMPLEMENTADO. `test_atlas_pay_p1_permissoes.js` é o único teste sem DDL |
| P2 | Fecha skips das fases 1–2 | mesmo script 1–2 | incluído nos 21 | Documentado |
| 3 | Competência, prévia, calcular, aprovar, gerar cobrança de uso. Fuso SP | `financeiro-fechamento-uso.service.js` | 32/0/0 | IMPLEMENTADO |
| 4 | `avaliarPagador` / `aplicarGate`. Sem status VENCIDA no banco. Fail-open com warning | `financeiro-inadimplencia.service.js` | 29/0/0 | IMPLEMENTADO. Gate em aceite, criação de convocação, disparo e confirmação |
| D-01/D-02 | Desistência cancela cobrança | `test_atlas_pay_d01_d02_desistencia.js` | 16/0 citado | IMPLEMENTADO |
| Pré-Pix | Desconto/acréscimo na baixa, WhatsApp com chave estática e aviso de fatura | `financeiro-whatsapp.service.js`, `GET/PUT /api/configuracoes/fin-pix` | homologação UI 13/13 em `docs/atlas_pay_homologacao_ui` | IMPLEMENTADO. Não é pagamento |
| 5 | PSP, webhook, QR dinâmico | só `docs/ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md` | — | DOCUMENTADO MAS NÃO IMPLEMENTADO |
| Produção do Pay | Doc diz não autorizada | scripts de produção e robô existem para o **produto** | — | NÃO VERIFICADO se o Pay está ligado em produção |

UI: `backend/public/modulos/atlas-pay/` (visão, contratos, fechamento, cobranças, permissões, manual). Há HTMLs `dash-*-mock.html` — são mock, não o painel real.

## Endpoints (`/api/financeiro`)

Middleware: `towerAuthAndTenant`, `requireAtlasPay`, `resolveFinTenantAlvo`.

| Método | Caminho | Permissão de negócio |
| --- | --- | --- |
| GET | `/me/permissoes` | resumo do usuário |
| GET | `/agentes` | só sessão `default` |
| GET | `/resumo`, `/dash/atlas`, `/dash/meu` | consulta |
| GET/POST | `/contratos`, `/contratos/vigente`, `/contratos/:id` | `FIN_CONTRATO_*` |
| GET | `/cobrancas`, `/cobrancas/decisoes`, `/cobrancas/:id` | `FIN_COBRANCA_CONSULTAR` |
| POST | `/cobrancas/:id/baixa` | `FIN_COBRANCA_BAIXAR` + confirmação `BAIXAR` |
| POST | `/cobrancas/:id/cancelar` | `FIN_COBRANCA_CANCELAR` + `CANCELAR` |
| GET | `/pix/config` | chave configurada? sem devolver segredo de PSP (não há PSP) |
| POST | `/cobrancas/:id/whatsapp-pix` e `whatsapp-aviso` | `FIN_COBRANCA_WHATSAPP` |
| GET/POST | `/fechamentos-uso`, `/previa`, `/calcular`, `/:id/aprovar`, `/:id/gerar-cobranca` | uso da plataforma |
| GET/POST/DELETE | `/permissoes/*` | `FIN_GERENCIAR_PERMISSOES` |

Confirmações exigem corpo explícito. Isso reduz clique acidental. Não substitui idempotência de rede: dois POSTs com a mesma confirmação **NÃO VERIFICADOS** quanto a cobrança dupla. O doc P0 fala em imutabilidade de valor e evento append-only (`FIN_COBRANCA_EVENTO`).

## Regras confirmadas no desenho

- Contrato é versionado. Publicar gera nova versão; uma regra vigente por tenant.
- Conexão só nasce na confirmação da convocação se `FG_REGRA_ATIVA = S`.
- Reativação e desistência de lote cancelam cobrança ABERTA daquele ciclo.
- Baixa é manual. Cancelar depois de paga gera reversão descrita no doc de fases — detalhe contábil de estorno bancário não existe porque não há banco.
- Inadimplência não cria status `VENCIDA` na cobrança. A política do contrato é ALERTA ou BLOQUEIO. Bloqueio só quando vencida **e** política BLOQUEIO. Fail-open: se a avaliação falha, a operação segue com warning.
- Fechamento: prévia efêmera → rascunho → aprovar → gerar cobrança de uso, com confirmação e 403 se faltar `FIN_*`.
- Competência no fuso de São Paulo, não no fuso do servidor.

## Integridade

| Mecanismo | Onde | Limite |
| --- | --- | --- |
| Evento append-only da cobrança | `FIN_COBRANCA_EVENTO` | Não é trilha do TMS |
| Auditoria de permissão | `FIN_PERM_AUDIT` | Só Pay |
| FK para o tenant contratante | scripts financeiros | `CREATE TABLE IF NOT EXISTS` não reaplica FK se a tabela já existia — o próprio doc de auditoria pré-homologação avisa |
| Transação na confirmação da viagem | controller + cobrança | Escopo é a confirmação, não um unit of work genérico |
| Unique de fechamento | `UK_FIN_FECH_TENANT_COMP` | Uma competência por tenant |

## O que um leitor de ERP procuraria e não acha

Pix Cob, boleto, CNAB 240/400, OFX, cartão, split, conta corrente, plano de contas, lançamento contábil, centro de custo, imposto, comissão de vendedor, régua além do WhatsApp de aviso, conciliação, multa/juros automáticos de boleto. Grep em `backend/**/*.js` e `*.sql` sem Asaas, Stripe, boleto ou CNAB.

## Nota

Atlas Pay fases 1–4 no código e nos testes documentados: **4**. Financeiro operacional de frete: **1**. Tesouraria: **0**.
