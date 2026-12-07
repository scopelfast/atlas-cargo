# 13 — Lacunas, riscos e próximos passos

## Lacunas por prioridade de produto

| Pri | Lacuna | Evidência |
| --- | --- | --- |
| P0 | Login de motorista sem senha aceita qualquer senha | `motorista-app.controller.js` ~599 e ~4233 |
| P0 | Isolamento só na aplicação | sem RLS |
| P1 | Senha de torre em texto puro ainda aceita | `auth.controller.js` |
| P1 | JWT em query string; socket anônimo no tenant default; CORS vazio aberto; SQL ad-hoc fora de production | middleware e `server.js` |
| P1 | Celular “único” sem UNIQUE no SQL | scripts Postgres |
| P1 | Quatro routers WMS sem `requireAuth` local | relatório 04 |
| P1 | Deploy por pull da `main` sem CI | `tools/atualizar-producao.ps1`, sem `.github` |
| P2 | Sem CT-e, MDF-e, CIOT, tabela de frete, adiantamento, acerto | busca no código |
| P2 | Ledger de entrada do WMS não é o mesmo da saída | `encerrarRecebimento` |
| P2 | Sem putaway, coletor, série | WMS |
| P2 | Fase 5 Pix só no papel | `ATLAS_PAY_FASE5_*` |
| P2 | Docs de licença, ranking e apoio divergem do código | relatório 02 |
| P2 | `xlsx` community no caminho de importação | `package.json` |
| P3 | Porta do Docker 3000 × app 3001 | compose |
| P3 | Mocks de dashboard Pay no mesmo diretório da tela real | `atlas-pay/dash-*-mock.html` |
| P3 | Tabelas geo possivelmente sem menu | `MICROREGIAO`, `REGIAOFISCAL` |

## Riscos que não são bug de tela

| Risco | Por que importa na integração |
| --- | --- |
| Um `TENANT_ID` default engole socket sem token | Evento vazado para a plataforma |
| Pay e frete usam a mesma palavra “cobrança” | AXON pode lançar assinatura como receita de frete |
| Dump de produção no disco do repositório (`backups/`) | Vazamento de dado pessoal e de token de WhatsApp se a pasta sair da máquina. Não foi lida. Está untracked, o que é melhor do que commitada — confirmar que o `.gitignore` cobre novos dumps |
| Testes de Pay gravam fixture | Não apontar para o banco de produção |

`.gitignore` foi visto na raiz. Se dumps continuam untracked, o ignore pode já cobri-los. **NÃO VERIFICADO** o padrão exato.

## Maturidade consolidada

| Módulo | Nota |
| --- | ---: |
| Cadastro e bolsão | 4 |
| Geografia | 3 |
| Frota cadastral | 3 |
| Viagem e convocação | 4 |
| Torre em tempo real | 3 |
| App motorista (função / segurança) | 3 / 2 |
| Campanhas WhatsApp | 3 |
| WMS núcleo | 4 |
| WMS endereço e RF | 1 |
| Cobrança gerencial de armazém | 3 |
| Atlas Pay 1–4 | 4 |
| Financeiro de frete e tesouraria | 1 |
| Fiscal | 0 |
| SaaS tenant | 3 |
| Segurança | 2 |
| Testes e CI | 1 |
| Observabilidade | 1 |

Nota 5 não foi dada: falta validação operacional independente e pipeline.

## Dez passos, nesta ordem

1. **Fechar S1.** Motorista sem senha não autentica. Obrigar senha no cadastro e na aprovação. Tirar o ramo “aceitar qualquer senha”.
2. **Fechar senha em claro da torre.** No próximo login bem-sucedido, regravar bcrypt e recusar texto puro depois de uma janela.
3. **Tirar token da query string** e recusar socket sem JWT válido (não cair no `default`).
4. **Rever os quatro routers WMS** e exigir `towerAuthAndTenant` mais filtro de tenant.
5. **UNIQUE de celular** alinhado à regra de produto, com plano para duplicatas já gravadas (não executado aqui).
6. **CI mínimo:** typecheck não existe (JS solto); ao menos lint + `test_atlas_pay_p1_permissoes.js` + teste de isolamento de tenant num Postgres efêmero. Bloquear `executar-query` também em homologação.
7. **Outbox** e um evento `viagem.confirmada` com idempotência, antes de qualquer tela no AXON.
8. **De-para** tenant, cliente (CNPJ) e motorista. AXON dono do CNPJ comercial; Atlas dono do motorista.
9. **Contrato de cobrança:** documento único dizendo que `FIN_*` não entra no razão do frete e que `wms-cobranca-operacional` é pré-fatura.
10. **Só então** desenhar no AXON tabela de frete, CT-e e contas a receber, consumindo o evento 7. Não construir isso dentro do Atlas.

## O que não priorizar agora

Gateway Pix dentro do Atlas (Fase 5) se o AXON for a tesouraria. Coletor RF antes de corrigir autenticação. Reescrever o front em React antes de ter outbox. Clonar Trenova ou ERPNext.

## Validação manual ainda necessária

- Subir um Postgres descartável e aplicar `script_db_postgres.sql` mais os incrementais do manifest, para ver qual script quebra.
- Logar com motorista sem senha num ambiente de teste e confirmar S1 (o código já mostra o ramo).
- Chamar os quatro endpoints WMS sem JWT.
- Conferir assinatura do webhook Switch.
- Conferir se produção Marin está no commit `4c74c5a` e se o Pay está ligado. Não foi acessado servidor.
