# 04 — WMS e armazém

## Veredito

O Atlas **tem** um WMS de operador logístico (estoque de terceiro), não um cadastro solto de produto. O ciclo comprovado no código é: XML de NF-e de entrada → conferência (quantidade, lote, validade) → separação por arquivo OPL com reserva → carga programada → expedição com ledger → inventário por corte → transferência de dono e baixa. Endereçamento de posição, packing dedicado, coletor, série de item e NFS-e do serviço **não** estão implementados.

Dono do estoque: cliente da mercadoria (`WMS_DONO_ESTOQUE`). Armazém, área, doca, produto e de-para são do tenant. Motivo de baixa é tratado como catálogo global no README — **NÃO VERIFICADO** se a tabela `WMS_MOTIVO_BAIXA` filtra `TENANT_ID` em toda leitura.

## Classificação por recurso

| Recurso | Classe | Onde | Limite |
| --- | --- | --- | --- |
| Estoque por proprietário | Existente | `WMS_DONO_ESTOQUE`, `WMS_PRODUTO_DONO` | — |
| Produto e categoria hierárquica | Existente | `wms-cadastro` | Máscara com ponto como nível (README) |
| De-para código da NF × código do dono e fator | Existente | `WMS_DEPARA_PRODUTO` | — |
| Unidade e conversão de embalagem | Parcial | relatório `wms-relatorio-conversao-embalagem` | Não é UM mestre multi-nível estilo ERP |
| Recebimento NF-e | Existente | `POST /wms/recebimento/importar-xml`, `wms-nfe-xml-parse.service.js` | XML do arquivo, não webservice SEFAZ |
| Conferência | Existente | `PUT …/conferencia` | — |
| Encerrar / reabrir recebimento | Existente | `encerrarRecebimento` | **Não grava** `WMS_MOVIMENTO_ESTOQUE` no encerramento. Saldo de entrada nasce da NF encerrada. Ledger entra na expedição, baixa e transferência |
| Endereçamento / putaway | Ausente | — | Campo texto no inventário |
| Área e doca cadastrais | Existente | `WMS_AREA`, `WMS_DOCA` | Sem agenda de doca |
| Cross-dock | Existente | `WMS_CROSSDOCK_LOTE*` no controller de recebimento | Sem service dedicado |
| Lote e validade | Existente | flags no produto, conferência, shelf-life, política mínima | — |
| Série de item | Ausente | série = série da nota | — |
| Separação / picking OPL | Existente | `wms-separacao`, `wms-opl-parser`, `wms-opl-reserva-picking` | Formato OPL de cliente (Teknisa citado em docs de layout), não picking genérico por onda |
| Packing | Parcial | montagem na carga | Sem cubagem de volume de expedição como estação |
| Carga, paradas, romaneio | Existente | `wms-carga.controller.js` | — |
| Ponte para viagem TMS | Existente | `criarViagemRascunhoDeCarga` | Rascunho, não convocação automática |
| Expedição e divergência | Existente | `iniciarExpedicao`, `confirmarSaida`, `WMS_EXPEDICAO_LIBERACAO_DIVERGENCIA` | Permissão para liberar divergência |
| Ledger | Existente | `wms-movimento-estoque.service.js`, `IDEMPOTENCY_KEY` | Entrada por NF não passa pelo mesmo ledger |
| Inventário | Existente | `wms-inventario.service.js` + manual `docs/WMS_INVENTARIO_MANUAL_OPERADOR.md` | Manual manda obedecer a aba da tela se divergir do arquivo |
| Transferência entre donos | Existente | `wms-transferencia-dono.service.js` | Dentro do armazém |
| Baixa e estorno | Existente | `wms-baixa-estoque.service.js` | — |
| Valor e snapshot diário | Existente | `WMS_ESTOQUE_SNAPSHOT_DIARIO`, `wms-estoque-valor.service.js` | Base da cobrança de armazenagem |
| Cobrança do serviço | Existente como apuração | `wms-cobranca-operacional.service.js` | CSV/consulta. Sem título, boleto ou NFS-e |
| Relatórios | Existente | família `wms-relatorio-*` e tela `estoque-relatorios` | Teto de 15.000 linhas no movimento |
| Inventário cíclico por endereço | Ausente | inventário é por corte/planilha | — |
| Coletor / código de barras | Ausente | — | — |
| Produção / desmonte | Ausente | — | — |

## Telas

| Menu (README) | Pasta | API principal |
| --- | --- | --- |
| 5.0 Painel | `estoque` | `wms-dashboard.routes.js` |
| 5.1 Cadastros | `estoque-cadastros-wms` | `wms-cadastro.routes.js` |
| 5.2 Recebimento | `estoque-recebimento` | `wms-recebimento.routes.js` |
| 5.3 Separação | `estoque-separacao` | `wms-separacao.routes.js` |
| 5.4 Cargas | `estoque-cargas` | `wms-carga.routes.js` |
| 5.5 Expedição | `estoque-expedicao` | `wms-expedicao.routes.js` |
| 5.8 Baixas | `estoque-baixas` | `wms-baixa-estoque.routes.js` |
| 5.9 Relatórios | `estoque-relatorios` | `wms-relatorios.routes.js` |
| 6.0 Inventário | `estoque-inventario` | `wms-inventario.routes.js` |
| 6.1 Transferências | `estoque-transferencias` | `wms-transferencia-dono.routes.js` |
| 6.2 Valor | `estoque-valor` | dashboard / valor |
| 7.1 Cobrança | `estoque-cobranca` | `GET /wms/dashboard/cobranca-operacional` |

## Regras de negócio vistas

- Produto pode controlar lote e validade (`FG_CONTROLA_LOTE` / `FG_CONTROLA_VALIDADE`).
- Relatório de posição avisa FEFO (`wms-relatorio-posicao-estoque.service.js`).
- Reserva de picking pode ficar órfã: há rotas para listar e limpar (`wms-reservas-opl`).
- Expedição pode voltar à montagem e reabrir.
- Inventário grava a diferença, não substitui o saldo cegamente; política de item não contado fica na tela (manual do operador).
- Jobs: vencimento por e-mail, sugestão de categoria, sincronismo de ledger (`package.json` scripts `wms:*`). São one-shot operacionais, não suíte de teste.

## Autenticação de quatro routers

`wms-transferencia-dono.routes.js`, `wms-reservas-opl.routes.js`, `wms-diagnostico-sku.routes.js` e `wms-auditoria-saude.routes.js` **não** chamam `towerAuthAndTenant` no arquivo. Eles herdam a cadeia global de `/api` (`getUsuarioLogado`, `attachTenantContext`, `verifyTowerSessionNotRevoked`), que **não bloqueia** pedido sem JWT do mesmo jeito que `requireAuth`. **Risco P1 a confirmar em runtime:** se o handler não recusar `req.user` ausente, diagnóstico e transferência podem ficar mais abertos que o restante do WMS. Marcado **NÃO VERIFICADO** em execução. Recomendação: revisar esses quatro arquivos antes de expor a instância.

## Duas cobranças que não podem se misturar

| | Armazém | Atlas Pay |
| --- | --- | --- |
| Pergunta | Quanto o dono da mercadoria deve pelo serviço logístico? | Quanto o tenant deve pelo uso da plataforma? |
| Serviço | `wms-cobranca-operacional.service.js` | `financeiro-cobranca.service.js` |
| Tabela | snapshots e NF de saída | `FIN_COBRANCA` |
| Pagamento | não liquida | baixa manual ou Pix estático |

## Documentos que não são o comportamento atual

`docs/RF_WMS_ATLAS_v1.md` é matriz de reunião com decisão vazia (o README avisa). `WMS_PILOTO_*` e layouts OPL são ata de um cliente. O que vale para operar, segundo o próprio README, é a tela e, no inventário, a aba Manual operador.

## Nota de maturidade

Núcleo operacional do 3PL: **4**, com a ressalva de ledger de entrada assimétrico e sem putaway. WMS de endereço/RF: **0 a 1**.
