# 15 — Diagnóstico técnico do WMS para implementação

**Data:** 02/12/2026  
**Escopo:** leitura estática do repositório `C:\atlas-cargo`. Nenhum arquivo de código, script SQL, configuração ou dado foi alterado. Banco não foi consultado. `.env` não foi aberto. Nenhum teste que grave dados foi executado.  
**Base cruzada:** `docs/auditoria/atlas-inventario/04_WMS_E_ARMAZEM.md` e o código atual. Onde o código diverge do inventário anterior, vale o código.

**Diretriz:** evoluir o WMS que já opera. Não substituir o livro de estoque, não apagar rota, tela, tabela ou campo em uso.

## 1. Resumo executivo

O Atlas já tem um WMS de operador logístico (estoque de terceiro), não um cadastro solto de produto. O ciclo que está no código, com tela, API e persistência, é:

XML de NF-e de entrada → conferência (quantidade, lote e validade digitados) → encerramento da NF → saldo lógico → separação por arquivo OPL com reserva → carga programada → expedição com movimento no ledger → baixa, transferência entre donos e inventário com ajuste.

Isso já atende uma operação real de armazenagem com dono da mercadoria, de-para de código, validade, picking no formato OPL de cliente, carga, saída e apuração de cobrança. Não é um WMS de endereço, coletor ou estação de packing.

**Fórmula de saldo em uso** (`saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos`, em `backend/services/wms-opl-cobertura-estoque.service.js`):

saldo do SKU = soma de `qtdConvertida` da `CONFERENCIA_JSON` das NF-e com `ST_RECEBIMENTO = 'ENCERRADA'` + soma de `QTD` em `WMS_MOVIMENTO_ESTOQUE` (saídas negativas, estornos e ajustes positivos ou negativos).

A entrada **não** nasce como linha de ledger. O encerramento só muda o status da NF. Reabrir a NF tira essa quantidade do saldo na hora, sem movimento de estorno.

**Bloqueador real para um cliente novo, confirmado no código (não só pela ausência do middleware no arquivo):** quatro routers WMS não chamam `towerAuthAndTenant`. A cadeia global de `/api` não recusa pedido sem JWT. Sem usuário, `tenantIdForRequest` cai no tenant `default`. Gravação de transferência e limpeza de reserva aceitam o header `user-login` sem token. Detalhe na seção 6.

**O que não fazer na primeira entrega:** trocar essa fórmula por um livro novo, backfill de movimentos de entrada, ou endereçamento físico. Isso mexe no saldo que a operação já usa.

**Primeira entrega de código recomendada:** só exigir `towerAuthAndTenant` nos quatro routers abertos. Sem SQL. Sem mudança de saldo. Rollback = reverter esses quatro arquivos.

## 2. Inventário real do WMS

Monólito Express. Rotas montadas em `/api` e de novo em `/cargas/api` (`backend/app.js`, lista `apiRoutes`).

| Camada | Onde |
| --- | --- |
| Rotas | 13 arquivos `backend/routes/wms-*.js` |
| Controllers | 15 arquivos `backend/controllers/wms-*.js` |
| Services | 81 arquivos `backend/services/wms-*.js` |
| Telas | `backend/public/modulos/estoque*` (painel, cadastros, recebimento, separação, cargas, expedição, baixas, relatórios, inventário, transferências, valor, cobrança) |
| Menu | programas `estoque-*` em `backend/public/js/dashboard.js` (por volta da linha 1701) |
| Banco versionado | scripts `backend/scripts/wms_*.sql` e `adicionar_wms_*.sql`. Tabelas WMS **não** estão no `CREATE TABLE` de `script_db_postgres.sql` (busca sem ocorrência). A estrutura viva depende dos incrementais já aplicados no servidor. Este diagnóstico não conferiu o catálogo do Postgres ligado. |

Papéis que o código distingue hoje:

| Papel | Onde está | O que não é |
| --- | --- | --- |
| Operador logístico | o tenant (`TENANT_ID`) | não há entidade “OPL” separada do tenant |
| Proprietário da mercadoria | `WMS_DONO_ESTOQUE` | não é o emitente da NF |
| Emitente / remetente fiscal | `WMS_NFE_ENTRADA.CNPJ_EMITENTE`, `XNOME_EMIT` | não vira dono automaticamente |
| Destinatário fiscal | `CNPJ_DEST`, `XNOME_DEST` | pode **sugerir** o dono pelo CNPJ (`resolveDonoByDestinatarioCnpj` em `importarXml`) |
| Armazém cadastral | `WMS_ARMAZEM`, com `CD_DONO` obrigatório | não é um galpão compartilhado independente do dono |
| Depositante como papel próprio | não há tabela | o dono do estoque cumpre esse papel na prática |

Não há portal do depositante. Qualquer usuário autenticado do tenant alcança qualquer `CD_DONO` desse tenant. Não existe vínculo usuário ↔ dono (busca por `USUARIO` + dono nos services WMS: sem ocorrência).

## 3. Funcionalidades existentes e seu estado

Legenda: **funciona** = tela + API + persistência no código. **parcial** = etapa existe e outra falta. **risco** = o fluxo existe e pode corromper saldo, vazar dado ou ser executado duas vezes. **não existe** = procurado no código WMS e não encontrado.

### 3.1 Recebimento de mercadorias — funciona, com risco na reabertura

- Importação, conferência, encerrar, reabrir, trocar dono e excluir (excluir bloqueado se `ENCERRADA`).
- Rotas em `backend/routes/wms-recebimento.routes.js`. Controller `wms-recebimento.controller.js`. Tela `estoque-recebimento`.
- Encerrar (`encerrarRecebimento`) grava `ST_RECEBIMENTO = 'ENCERRADA'` e a conferência. **Não insere** `WMS_MOVIMENTO_ESTOQUE`. O saldo passa a contar essa NF porque a fórmula filtra `ENCERRADA`.
- Segundo encerramento simultâneo: o `UPDATE` exige `ST_RECEBIMENTO <> 'ENCERRADA'` e devolve 409. Protegido.
- Reabrir (`reabrirRecebimento`) só exige motivo e muda o status para `REABERTA`. Não olha se já houve expedição, baixa ou reserva daquela quantidade. O saldo some até reencerrar, e a quantidade pode ser reescrita na `CONFERENCIA_JSON`. `DH_PRIMEIRO_ENCERRAMENTO` é preservado para o relatório de movimentação não “andar no tempo”; a quantidade, não.
- Tabelas: `WMS_NFE_ENTRADA` (`backend/scripts/wms_nfe_entrada_postgres.sql`).

### 3.2 Importação e processamento de XML de NF-e — funciona, sem SEFAZ e sem rastro

- `POST /wms/recebimento/importar-xml`. Parser `backend/services/wms-nfe-xml-parse.service.js`, função `parseNfeXml`.
- Lê arquivo enviado. Não chama webservice da SEFAZ (nenhuma chamada encontrada neste fluxo).
- Chave: 44 dígitos do `Id` de `infNFe`. Índice único `uk_wms_nfe_entrada_tenant_chave` em (`TENANT_ID`, `CHAVE_NFE`). Duplicata devolve 409 (`e.code === '23505'`).
- Grava emitente, destinatário, número, série, itens em `LINHAS_JSON` (`cProd`, `xProd`, `NCM`, `CFOP`, `qCom`, `uCom`, `qTrib`, `uTrib`, `cEAN`, `vUnCom`, `vProd`).
- **Não lê** `rastro`, `nLote` nem `dVal`. Busca desses campos no parser: sem ocorrência. Lote e validade entram na conferência, digitados.
- Dono: `CD_DONO` do formulário, ou inferência pelo CNPJ do destinatário. CNPJ ambíguo devolve 409 e pede seleção manual. Sem dono, a NF entra e o auto-cadastro de produto não roda (`avisoProdutos`).
- Saída fiscal é outro fluxo: `POST /wms/cargas/nfes-saida/importar-xml` em `wms-carga.routes.js`, tabela `WMS_NFE_SAIDA`.

### 3.3 Conferência de recebimento — funciona

- `PUT /wms/recebimento/documentos/:cdNfe/conferencia`.
- Bloqueia alteração se `ST_RECEBIMENTO = 'ENCERRADA'` (por volta da linha 1653 do controller).
- Exige lote se `FG_CONTROLA_LOTE = 'S'` e validade se `FG_CONTROLA_VALIDADE = 'S'`, quando a quantidade recebida é maior que zero (`validarItemConferenciaProduto`).
- Política de validade mínima do dono. Exceção com senha de supervisor e programa `wms-recebimento-liberar-validade-min` (`usuarioTemPrograma` + `validarAutorizadorComSenha`).
- Quantidade convertida = quantidade recebida × fator (`qtdConvertida`). Fator 0 ou vazio vira 1.
- Encerrar recusa item sem “Qtd recebida” (aceita 0 explícito).
- Persistência: `CONFERENCIA_JSON`, `FG_CONFERIDO`, `NM_CONFERENTE`, `DT_RECEBIMENTO`.

### 3.4 Cadastro de produtos e unidades — funciona, unidade é texto

- `WMS_PRODUTO_DONO`: código, nome, `UNIDADE` (varchar 10), `CODIGO_BARRAS`, `NCM`, `PESO_KG`, `TIPO_ARMAZENAGEM`, `FG_CONTROLA_LOTE`, `FG_CONTROLA_VALIDADE`, categoria, grupo.
- De-para `WMS_DEPARA_PRODUTO`: código externo da NF → código interno + `FATOR_CONVERSAO` > 0. Único por tenant, dono e código externo.
- `WMS_PRODUTO_OPERACIONAL` e relatório `GET /wms/relatorios/conversao-embalagem`: conversão de embalagem do catálogo OL, não uma árvore de unidades (UN → CX → PAL) com saldo em cada nível.
- Auto-cadastro na importação da NF (`upsertProdutosFromNfe`) e job de sugestão de categoria.
- Rotas: `wms-cadastro.routes.js`. Tela: `estoque-cadastros-wms`.

### 3.5 Estoque por proprietário — funciona

- Toda posição, reserva, movimento, NF e inventário filtram `TENANT_ID` + `CD_DONO` nas consultas de saldo vistas.
- Transferência entre donos existe (seção 3.13) e é o mecanismo de troca de propriedade, dentro do mesmo tenant.

### 3.6 Estoque por depósito e localização — parcial, sem posição

- Cadastro: `WMS_ARMAZEM` (filho do dono), `WMS_AREA`, `WMS_DOCA`. Telas de CRUD em cadastros WMS.
- O saldo **não** é por armazém, área ou doca. A fórmula de saldo não usa essas tabelas.
- `WMS_INVENTARIO_LINHA.ENDERECO` é texto livre (até 120 caracteres), preenchido na planilha de contagem. Não há tabela de posição nem saldo por endereço.
- Não há galpão, bloco, rua, corredor, módulo, nível, posição, capacidade, peso máximo ou volume da locação. Busca de `CREATE TABLE` de endereço WMS: sem ocorrência.

### 3.7 Lotes, fabricação e validade — parcial

- Lote e validade são obrigatórios na conferência quando o produto pede, e vão no JSON da conferência e nas linhas de inventário e de baixa.
- Relatório de shelf-life rateia o saldo do SKU por validade em FEFO (`wms-relatorio-shelf-life-saldo.service.js`). O próprio serviço avisa: “Saldo estimado por validade é FEFO — não substitui contagem física por lote.”
- O ledger `WMS_MOVIMENTO_ESTOQUE` **não tem** colunas de lote, validade ou fabricação. Expedição, transferência e ajuste de inventário baixam o SKU inteiro.
- Data de fabricação: não encontrada nas tabelas WMS lidas.
- Série de item: não existe. `SERIE` na NF é a série do documento fiscal.

### 3.8 Reservas de estoque — funciona para OPL, com risco de corrida

- Tabela `WMS_RESERVA_ESTOQUE_OPL`. Uma linha por tenant + arquivo OPL + produto.
- `aplicarReservasAoConcluirPickingOpl` (`wms-opl-reserva-picking.service.js`): saldo = fórmula da seção 1; soma reservas de outros espelhos; se picking + outras reservas > saldo, aborta com `RESERVA_CONFLITO`.
- Supervisor pode `ignorarSaldoInsuficiente` e a reserva daquele SKU é omitida (programa `wms-separacao` / `wms-expedicao-liberar-divergencia`).
- Não há `SELECT … FOR UPDATE` no saldo. Dois pickings simultâneos podem ler o mesmo saldo e os dois gravar.
- Reserva órfã (espelho cuja carga já expediu) tem diagnóstico e limpeza: `wms-reservas-opl.routes.js`.
- Não há reserva genérica de pedido fora do arquivo OPL.

### 3.9 Separação de pedidos (picking) — funciona no formato OPL

- `wms-separacao.routes.js`: importar TXT, listar espelhos, picking, aplicar reservas, reabrir, corrigir picking indevido, cobertura, romaneio, cadastro automático.
- Parser `wms-opl-parser.service.js`. Tabelas `WMS_OPL_ARQUIVO`, `WMS_OPL_PEDIDO`, `WMS_OPL_ITEM` (`QT_COLETADA`).
- É o layout de arquivo do cliente (documentos de piloto citam Teknisa). Não há onda, mapa de separação por endereço nem fila de tarefas para coletor.
- Tela: `estoque-separacao`.

### 3.10 Conferência de separação — parcial

- A “conferência” operacional da saída está na expedição: validação NF × OPL (`wms-carga-validacao.service.js`, `WMS_CARGA_VALIDACAO`, `WMS_SEPARACAO_PEDIDO_ITEM`) e divergência com liberação de supervisor.
- Não há estação em que o operador bipe cada volume depois do picking e antes do packing.

### 3.11 Embalagem e preparação — não existe como estação

- Há relatório de conversão de embalagem e divergência de código de embalagem NF × OPL (`embalagem_divergente_nf_opl`).
- `wms-carga-resumo-logistico.service.js` declara que a soma de `qCom` “não é palete nem m³”.
- Não há tarefa de packing, cubagem de volume expedido, etiqueta de volume ou SSCC. Busca por packing/palete/onda nos services WMS: só embalagem comercial e peso, não estação.

### 3.12 Expedição e saída — funciona, com bypass de saldo

- `wms-expedicao.routes.js`: iniciar, confirmar saída, reabrir, voltar à montagem, sincronizar ledger, relatórios de divergência.
- `confirmarSaida` exige motorista, placa e conferente. Recusa se já está `EXPEDIDA`.
- `validarEstoqueOplParaExpedicao` pode bloquear. Supervisor com `forcarComDivergencia`, senha e programa `wms-expedicao-liberar-divergencia` confirma mesmo com estoque ou NF pendente. O saldo pode ficar negativo. A auditoria de saúde lista esses SKUs (`listarSkusSaldoNegativo`).
- Na mesma transação: marca carga expedida, libera reserva do espelho (se não houver outra carga pendente no mesmo OPL) e chama `registrarSaidaExpedicaoCarga`.
- Idempotência de saída: chave `EXP_SAIDA|CA…|D…|P…|N…` com `ON CONFLICT DO NOTHING`, e `sincronizarMovimentosExpedicaoSaidaCarga` empurra o líquido até “− demanda” ou estorna excesso. Comentário no service: corrige segunda saída após reabertura. Esse caminho é o mais protegido contra duplicidade.
- Tabelas: `WMS_EXPEDICAO_CARGA`, `WMS_EXPEDICAO_LIBERACAO_DIVERGENCIA`, `WMS_MOVIMENTO_ESTOQUE`.
- Tela: `estoque-expedicao`.

### 3.13 Transferências de estoque — funciona entre donos, não entre endereços

- `wms-transferencia-dono.routes.js` + `wms-transferencia-dono.service.js`.
- Dois movimentos: `TRANSFERENCIA_SAIDA` (negativo na origem) e `TRANSFERENCIA_ENTRADA` (positivo no destino), mais documento `WMS_TRANSFERENCIA_DONO`.
- Cancelar gera dois movimentos inversos (`EST|TRANSF|`) e marca `CANCELADA`. Histórico permanece.
- Saldo insuficiente bloqueia, salvo `permitirNegativar: true`.
- A checagem de saldo (`obterSaldoSku`) ocorre **antes** do `BEGIN`. A chave de idempotência inclui `Date.now()`. Dois cliques próximos criam duas transferências. Não há `FOR UPDATE`.
- Não há transferência entre armazéns, áreas ou posições do mesmo dono.

### 3.14 Inventário e ajustes — funciona por corte de SKU; cíclico existe, por endereço não

- Rotas em `wms-inventario.routes.js`. Service `wms-inventario.service.js`. Tela `estoque-inventario`. Manual `docs/WMS_INVENTARIO_MANUAL_OPERADOR.md`.
- Tipos: `INICIAL`, `GERAL` e `CICLICO` (`criarInventarioCiclicoComLista`). Critérios do ciclo: `ABC`, `VENCIMENTO`, `MAIS_ANTIGOS`, `MAIS_MOVIMENTADOS`, `ALEATORIO`, `CONSERVACAO`. A lista é de SKU, não de endereço. Em cíclico a política é obrigatoriamente `MANTER` (não zera o resto do armazém).
- Encerrar grava `INVENTARIO_AJUSTE` por produto, chave `INV_AJUSTE|I{id}|P{produto}`, `ON CONFLICT DO NOTHING`. Não substitui o saldo cego: grava a diferença. Itens não contados seguem `MANTER` ou `ZERAR` no inventário geral.
- `ENDERECO` na linha é anotação. Inventário cíclico **por posição** não existe.
- Contagem cega de coletor não existe.

### 3.15 Cross-docking — parcial

- Tabelas `WMS_CROSSDOCK_LOTE` e `WMS_CROSSDOCK_LOTE_NFE` (`wms_crossdocking_lotes_postgres.sql`).
- Rotas no controller de recebimento: criar lote, listar, vincular NF-e, mudar fase (`RECEBIMENTO`, `SEPARACAO`, `PRE_EMBARQUE`, `EMBARCADO`, `ENCERRADO`).
- É agrupamento de NF-e de entrada por fase. Não há área física de cross-dock, não pula o saldo, não há service dedicado.

### 3.16 OPL e armazenagem de terceiros — funciona no desenho atual

- O dono é o cliente da mercadoria. O tenant é o operador.
- Separação nasce de arquivo OPL, não de pedido interno genérico.
- Cobertura de estoque, reserva, romaneio e liberação de cobertura (`WMS_OPL_LIBERACAO_COBERTURA`) estão implementados para esse formato.
- Um segundo cliente com outro layout de pedido **não** é atendido por esse parser sem evolução. Isso é limite de produto, não falha do fluxo atual.

### 3.17 Integração WMS e viagens — parcial

- `POST /wms/cargas/programadas/:cdCarga/viagem-rascunho` (`criarViagemRascunhoDeCarga`).
- Exige rota operacional já calculada (`WMS_CARGA_ROTA_OPERACIONAL`, `ST_ROTA = 'CALCULADA'`).
- Recusa se já existe `VIAGEMMESTRE` ativa com `WMS_CD_CARGA` ou rota ligada.
- Cria rascunho. Não convoca motorista sozinho. Paradas: `WMS_CARGA_ROTA_PARADA`.
- Expedir a carga no WMS não conclui a viagem da torre, e confirmar a viagem não baixa o estoque. São pontes, não um único documento.

### 3.18 Cobrança dos serviços de armazenagem — parcial (apuração)

- `GET /wms/dashboard/cobranca-operacional` e CSVs. Service `wms-cobranca-operacional.service.js`. Tela `estoque-cobranca`.
- Armazenagem: pico do `WMS_ESTOQUE_SNAPSHOT_DIARIO` no período × `PCT_COBRANCA_ESTOQUE` do dono.
- Expedição: valor das NF-e de saída no período.
- Não gera título, boleto nem NFS-e. Não liquida no Atlas Pay. Atlas Pay cobra a plataforma (`FIN_COBRANCA`), outro assunto. Não misturar.

### 3.19 Telas e operações no celular — não é operação mobile

- O dashboard tem `<meta name="viewport">` (`backend/public/dashboard.html`). Os módulos WMS abrem dentro dele.
- Não há app WMS, fila de tarefa, modo coletor nem tela desenhada para uma mão.
- Código de barras: impressão CODE128 com JsBarcode na conferência de recebimento (`estoque-recebimento/js/script.js`) e HTML de etiquetas de saldo (`wms-etiquetas-saldo-html.service.js`). `CODIGO_BARRAS` existe no produto. Não há `BarcodeDetector`, `getUserMedia` nem leitor de câmera nos módulos de estoque.
- Offline do app do motorista (`backend/public/motorista`) é da torre/convocação, não do WMS.
- Nenhuma das dez operações pedidas (receber, conferir, etiquetar, endereçar, armazenar, mover, inventariar, separar, embalar, expedir) tem fluxo de coletor. Dá para abrir a tela larga no navegador do telefone. Isso não é WMS mobile.

### 3.20 Relatórios e indicadores — funciona no operacional, sem gestão de produtividade

- Posição, movimentação (teto citado no inventário anterior: 15.000 linhas — não recontado nesta passagem), separação OPL, comparativo NF × OPL, conversão de embalagem, shelf-life, demanda do dia, divergência de expedição, valor de estoque, cobrança, auditoria de saúde, BI de volume.
- Rotas: `wms-relatorios.routes.js` e parte do recebimento/dashboard.
- Não há indicador de produtividade por operador (linhas/hora, tempo de picking, acurácia por conferente) como módulo. `SG_USER` fica gravado nos documentos, então a trilha existe para um relatório futuro.

## 4. Mapa de arquivos, rotas, serviços e tabelas

### 4.1 Routers e autenticação local

| Arquivo | `router.use(towerAuthAndTenant)` |
| --- | --- |
| `wms-cadastro.routes.js` | sim |
| `wms-recebimento.routes.js` | sim |
| `wms-separacao.routes.js` | sim |
| `wms-carga.routes.js` | sim |
| `wms-expedicao.routes.js` | sim |
| `wms-relatorios.routes.js` | sim |
| `wms-inventario.routes.js` | sim |
| `wms-dashboard.routes.js` | sim |
| `wms-baixa-estoque.routes.js` | sim |
| `wms-transferencia-dono.routes.js` | **não** |
| `wms-reservas-opl.routes.js` | **não** |
| `wms-diagnostico-sku.routes.js` | **não** |
| `wms-auditoria-saude.routes.js` | **não** |

### 4.2 Rotas que movem saldo

| Operação | Rota | Efeito no saldo |
| --- | --- | --- |
| Encerrar recebimento | `PUT /wms/recebimento/documentos/:cdNfe/encerrar` | NF passa a entrar na soma da conferência. Sem linha de ledger |
| Reabrir recebimento | `PUT …/reabrir` | NF sai da soma. Sem estorno no ledger |
| Confirmar saída | `POST /wms/expedicao/cargas/:cdCarga/confirmar-saida` | `EXPEDICAO_SAIDA` negativo; libera reserva |
| Reabrir / voltar expedição | `POST …/reabrir`, `POST …/voltar-montagem` | `EXPEDICAO_ESTORNO` do líquido negativo |
| Sincronizar ledger | `POST …/sincronizar-movimentos` e `…/sincronizar-movimentos-todas` | insere falta ou estorna excesso até a demanda da NF |
| Baixa | `POST /wms/baixas` | documento + `QTD` negativa (`BAIXA_*`) |
| Estorno de baixa | `POST /wms/baixas/:cdBaixa/estornar` | movimento inverso; documento `ESTORNADO` |
| Transferência | `POST /wms/transferencias` | saída na origem + entrada no destino |
| Cancelar transferência | `POST /wms/transferencias/:id/cancelar` | dois movimentos inversos |
| Encerrar inventário | `POST /wms/inventario/:id/encerrar` | `INVENTARIO_AJUSTE` pela diferença |
| Reserva | `POST /wms/separacao/opl/importacoes/:id/aplicar-reservas` e ao concluir picking | não mexe no ledger; reduz disponível |

### 4.3 Tabelas usadas pelo saldo e pela operação

| Tabela | Papel |
| --- | --- |
| `WMS_DONO_ESTOQUE` | proprietário |
| `WMS_PRODUTO_DONO` | SKU do dono |
| `WMS_DEPARA_PRODUTO` | NF/OPL → SKU + fator |
| `WMS_NFE_ENTRADA` | entrada; `CONFERENCIA_JSON` é a quantidade que entra no saldo |
| `WMS_MOVIMENTO_ESTOQUE` | ledger append-only; `QTD` com sinal; único (`TENANT_ID`, `IDEMPOTENCY_KEY`) |
| `WMS_RESERVA_ESTOQUE_OPL` | reservado, fora do ledger |
| `WMS_OPL_ARQUIVO` / `PEDIDO` / `ITEM` | separação |
| `WMS_NFE_SAIDA`, `WMS_CARGA_PROGRAMADA`, `WMS_CARGA_PROGRAMADA_NFE` | saída e carga |
| `WMS_EXPEDICAO_CARGA` | estado da saída |
| `WMS_BAIXA_ESTOQUE` + `_LINHA`, `WMS_MOTIVO_BAIXA` | perdas; motivo **sem** `TENANT_ID` (catálogo global, único por `CODIGO`) |
| `WMS_TRANSFERENCIA_DONO` | documento da troca de dono |
| `WMS_INVENTARIO` + `_LINHA` + `WMS_INVENTARIO_SALDO_LOTE` | contagem |
| `WMS_ESTOQUE_SNAPSHOT_DIARIO` | valor diário e base da armazenagem |
| `WMS_ARMAZEM`, `WMS_AREA`, `WMS_DOCA` | cadastro; não entram no saldo |
| `WMS_CROSSDOCK_LOTE` + `_NFE` | agrupamento de NF |
| `WMS_CARGA_ROTA_OPERACIONAL` + `_PARADA` | rota para o rascunho de viagem |
| `WMS_RECEBIMENTO_LIBERACAO_VALIDADE`, `WMS_EXPEDICAO_LIBERACAO_DIVERGENCIA`, `WMS_OPL_LIBERACAO_COBERTURA` | auditoria de exceção |

Tipos de movimento vistos no código: `EXPEDICAO_SAIDA`, `EXPEDICAO_ESTORNO`, `TRANSFERENCIA_SAIDA`, `TRANSFERENCIA_ENTRADA`, `INVENTARIO_AJUSTE`, e os `TP_MOVIMENTO` do motivo de baixa (`BAIXA_VENCIDO`, `BAIXA_AVARIA`, `BAIXA_SEGREGADO`, e os demais do `INSERT` em `adicionar_wms_baixa_estoque_postgres.sql`).

### 4.4 Testes existentes

| Artefato | O que é | Executado nesta tarefa |
| --- | --- | --- |
| `docs/WMS_PLANO_TESTES_E2E_QA.md` | roteiro manual do ciclo MVP | não |
| `docs/WMS_INVENTARIO_ROTEIRO_TESTES.md` | roteiro de inventário | não |
| `backend/scripts/wms-qa-snapshot-readonly.js` | contagens no Postgres do `.env` | não (conecta no banco) |
| `backend/scripts/test_*.js` (6 arquivos) | Atlas Pay e apoio WhatsApp | não são teste de WMS |
| Scripts `wms_fix_*`, `wms_reprocessar_*`, `wms-encerrar-*` | reparo operacional pontual | não são suíte; não foram executados |

Não há suíte automática de regressão do saldo.

## 5. Diagnóstico de integridade do estoque

### 5.1 Como cada evento entra na conta

| Evento | Registro | Entra no saldo como |
| --- | --- | --- |
| Entrada | NF encerrada, `qtdConvertida` no JSON | soma positiva, só se `ENCERRADA` |
| NF aberta ou reaberta | mesma tabela, outro status | **não** entra (a auditoria de saúde lista NF aberta antiga) |
| Saída | `EXPEDICAO_SAIDA` | `QTD` negativa |
| Estorno de saída | `EXPEDICAO_ESTORNO` | `QTD` positiva |
| Transferência de propriedade | par saída/entrada | tira de um dono e põe no outro |
| Cancelamento de transferência | par inverso | devolve; documento fica `CANCELADA` |
| Ajuste de inventário | `INVENTARIO_AJUSTE` | diferença, idempotente por inventário+produto |
| Baixa | movimento do motivo | negativa; estorno marca documento `ESTORNADO` e lança o inverso |
| Reserva / separação | `WMS_RESERVA_ESTOQUE_OPL` | não altera saldo contábil; reduz o disponível na reserva |
| Mercadoria em trânsito | — | não há status. Carga programada ainda não expedida continua no saldo até `confirmarSaida` |
| Bloqueada / avariada / quarentena | motivo de baixa `AVARIA`, `SEGREGADO`, `BLOQUEIO_REG` | **retira** do saldo. Não há posição “bloqueada que ainda é do dono” |

Cancelamento e estorno de expedição, baixa e transferência **acrescentam** linha. Não apagam o movimento original. A reabertura da NF de entrada é a exceção: altera a fonte da entrada em vez de lançar estorno.

### 5.2 Duplicidade

- Expedição da mesma carga: o status `EXPEDIDA` é checado dentro da transação e o sync iguala o líquido à demanda. Proteção boa, com a ressalva de que o `SELECT` do status não usa `FOR UPDATE` (duas transações podem passar juntas; a chave `N1` e o `ON CONFLICT` evitam a segunda linha igual).
- Encerrar a mesma NF: `UPDATE … AND ST <> 'ENCERRADA'`. Protegido.
- Inventário: uma chave por inventário e produto. Protegido contra segundo encerramento.
- Baixa: chave `BAIXA_EST|B{id}|P{produto}` depois que o documento já ganhou id novo. Dois POSTs seguidos criam dois documentos. O preview corta linha já baixada na mesma chave lote+validade (`bloqueada`), mas isso é checagem antes da transação.
- Transferência: chave com `Date.now()`. **Não** deduplica dois cliques.

### 5.3 Saldo negativo

Não há `CHECK` de saldo no banco. O saldo é calculado, não armazenado.

- Expedição: piso pode ser furado com autorização de supervisor.
- Transferência: piso pode ser furado com `permitirNegativar`.
- Reserva: piso pode ser ignorado pelo supervisor (a reserva é omitida; a separação segue).
- Baixa: o preview tenta limitar à quantidade do SKU, mas o teto usa `qtdMaxSku || qtd` em `previewBaixaEstoque` (`wms-baixa-estoque.service.js`, por volta das linhas 218–221). `0` em JavaScript é falso, então saldo zero (ou negativo, porque `Math.max(0, negativo)` também é 0) **não limita** e a baixa pedida passa. Com saldo positivo menor que o pedido, o `Math.min` limita corretamente.

A auditoria de saúde já espera saldo negativo e lista até 500 SKUs (`listarSkusSaldoNegativo`). Ou seja, o sistema convive com negativo; não o impede por constraint.

### 5.4 Transação e concorrência

| Fluxo | `BEGIN`/`COMMIT` | Trava de saldo |
| --- | --- | --- |
| Encerrar NF | sim | não precisa de saldo; o status é a trava |
| Reabrir NF | não (um `UPDATE`) | não consulta consumo posterior |
| Confirmar saída | sim | não trava a linha de saldo |
| Reserva de picking | usa o `client` do caller | lê saldo sem `FOR UPDATE` |
| Baixa / estorno | sim; estorno faz `FOR UPDATE` no documento | saldo lido no preview, fora do `BEGIN` |
| Transferência | sim, depois da checagem | checagem fora do `BEGIN`, sem trava |
| Inventário (encerrar) | sim, `FOR UPDATE` no cabeçalho | ajuste idempotente |

Dois operadores no mesmo SKU (duas transferências, ou transferência e expedição) podem os dois ler o saldo e os dois gravar. Não há fila nem lock por (`TENANT_ID`, `CD_DONO`, `CD_PRODUTO`).

### 5.5 Tenant, dono e trilha

- Consultas de saldo vistas filtram `TENANT_ID` e `CD_DONO`.
- Não há RLS no SQL versionado (conclusão do inventário 01/05; não reexecutada no banco).
- `SG_USER` vai no movimento, na NF, na baixa, na transferência e no inventário.
- `WMS_MOTIVO_BAIXA` é global: sem `TENANT_ID`. Um tenant não “vê o estoque” do outro por essa tabela, mas o catálogo de motivos é compartilhado.
- Isolamento por dono dentro do tenant é filtro de tela (`cdDono` na query), não permissão. Usuário do tenant A não alcança o tenant B **se** o JWT tiver o tenant certo e a rota exigir auth. Nas quatro rotas sem auth, o pedido anônimo cai no tenant default (seção 6).

### 5.6 O que não propor

Não substituir `CONFERENCIA_JSON` + `WMS_MOVIMENTO_ESTOQUE` por um livro novo. A posição, a reserva, a expedição, o valor e a cobrança leem essa fórmula. Um livro paralelo sem reconciliação duplicaria saldo.

Transição compatível, se um dia for necessária (não é a primeira entrega):

1. Manter a fórmula atual como saldo oficial.
2. No **próximo** encerramento, gravar também `ENTRADA_NF` com chave `ENTRADA|NFE{id}|P{produto}` (`ON CONFLICT DO NOTHING`), sem apagar o JSON.
3. Relatório de conciliação: soma do JSON encerrado versus soma de `ENTRADA_NF`. Só promover o ledger a fonte da entrada quando os dois baterem, NF a NF, e a reabertura passar a lançar estorno em vez de sumir com o JSON.
4. Não rodar backfill cego em produção. NF já expedida e depois reaberta no passado não tem movimento de estorno; um backfill ingênuo criaria entrada duas vezes ou apagaria histórico.

## 6. Diagnóstico de segurança e isolamento

### 6.1 O que a cadeia global faz

Em `backend/app.js` (por volta das linhas 354–356), todo `/api` passa por:

1. `getUsuarioLogado` — se houver Bearer, `x-token` ou `?token`, preenche `req.user`. Token ausente ou inválido: `req.user = null` e **segue** (`auth.middleware.js`).
2. `attachTenantContext` — só define `req.tenantId` se já existe `req.user`. Sem usuário, não define tenant.
3. `verifyTowerSessionNotRevoked` — se **não** há token, `return next()` (linha 366). Se o token é inválido, também segue. Só devolve 401 quando o JWT é válido, tem `logAcessoId` e a sessão foi revogada.

`towerAuthAndTenant` (`tower-auth-chain.middleware.js`) é outra coisa: chama `requireAuth`, que devolve 401 sem token, e só então `attachTenantContext`.

### 6.2 Os quatro routers

Eles estão montados em `/api` e `/cargas/api` como os demais (`app.js`, itens `wmsTransferenciaRoutes`, `wmsDiagnosticoSkuRoutes`, `wmsAuditoriaSaudeRoutes`, `wmsReservasOplRoutes`). Não declaram `towerAuthAndTenant`. Os handlers chamam `tenantIdForRequest`.

`tenantIdForRequest` (`backend/utils/tenant-context.js`): se não há `req.tenantId` nem `req.user.tenantId`, retorna `getDefaultTenantId()` — variável `DEFAULT_TENANT_ID` ou o literal `'default'`. O valor real de produção **não** foi lido (`.env` fora do escopo). Se a operação vive no tenant default, o pedido anônimo lê e, nos POSTs abaixo, grava esse tenant.

| Rota | Sem JWT | Efeito |
| --- | --- | --- |
| `GET /wms/transferencias` e `GET /:id` | lista e detalhe do tenant default | vazamento |
| `GET /:id/comprovante.html` | HTML do documento | vazamento |
| `POST /wms/transferencias/preview` | calcula saldo | vazamento; não grava |
| `POST /wms/transferencias` | `getSgUser` aceita header `user-login` sem conferir senha (`backend/utils/audit.js`) | **cria transferência** se o header vier preenchido |
| `POST /:id/cancelar` | mesma regra do header | **estorna transferência** |
| `GET /wms/reservas-opl` e `/orfas` | lista reservas | vazamento |
| `POST /wms/reservas-opl/limpar-orfas` | `getSgUser` local aceita `x-user-login` ou `user-login` | **apaga reserva órfã** |
| `GET /wms/diagnostico-sku` | diagnóstico de SKU, NF e saldo | vazamento |
| `GET /wms/auditoria-saude` e `.html` | varredura do tenant (negativos, NF aberta, duplicidade) | vazamento |

Isso não foi chamado em runtime (restrição desta tarefa). O caminho no código é direto: middleware global não barra, controller não chama `requireAuth`, tenant cai no default. As telas autenticadas (`estoque-transferencias`, lupa do relatório, HTML da auditoria) mandam `Authorization: Bearer` (`dashboard.js`). Exigir o middleware **não quebra** essas telas. Quebra cliente HTTP sem token — que hoje não deveria funcionar.

JWT na query string (`req.query.token`) continua aceito em `requireAuth` e em `getUsuarioLogado`. É o mesmo risco já anotado no inventário 05, não é exclusivo do WMS.

### 6.3 Autorização depois do login

Nas rotas que já têm `towerAuthAndTenant`, o handler em geral só exige `getSgUser` (login no JWT ou, de novo, header `user-login`). Não confere se o usuário tem o programa de menu daquela tela.

Exceções que checam programa:

- recebimento: `wms-recebimento-liberar-validade-min`
- expedição: `wms-expedicao-liberar-divergencia` e `wms-expedicao` reabrir (`PROGRAMA_REABRIR_EXPEDICAO`)
- separação: `wms-separacao` liberar cobertura, com fallback para o programa de divergência

Um usuário logado no tenant, sem o menu de expedição, que conheça a URL, alcança a API. Para um armazém em que todo mundo é da operação, isso é folga. Para um depositante com login no mesmo tenant, é bloqueador. Hoje não há login de depositante.

### 6.4 Isolamento de estoque de outro cliente

- Outro **tenant:** protegido nas rotas com `requireAuth`, porque o tenant vem do JWT. Não protegido nas quatro rotas acima (caem no default, não no tenant do atacante — o atacante vê o default, não escolhe o tenant pelo header). Não foi encontrado parâmetro que troque o tenant na query dessas quatro rotas.
- Outro **dono no mesmo tenant:** sem barreira. `cdDono` é parâmetro livre, validado só contra `WMS_DONO_ESTOQUE` daquele tenant (`assertDonoTenant` no recebimento e na transferência).

### 6.5 Auditoria

Há trilha de quem gravou (`SG_USER`, datas, motivo de reabertura, tabela de liberação de validade e de divergência). Não há trilha de leitura. A limpeza de órfãs loga no console fora de produção; em produção o `console.info` desse controller está desligado (`NODE_ENV === 'production'`).

### 6.6 Bloqueadores para colocar um cliente

1. **P0 — as quatro rotas sem `requireAuth`**, em especial POST de transferência e de limpar reserva, se a API for alcançável fora da rede fechada. Confirmado por leitura. Não depende de “testar em runtime” para saber que o 401 não é emitido.
2. **P0 — saldo de entrada mutável** (reabrir NF) e **baixa com saldo zero** (seção 5.3), se o cliente for cobrar e prestar conta de estoque de terceiro. São defeitos do fluxo que já existe, não falta de módulo.
3. **P0 — transferência duplicável por corrida**, pelo mesmo motivo.
4. Não é bloqueador de go-live de um operador único no tenant: ausência de endereçamento, coletor, packing e NFS-e. São P1 de produto se o contrato do cliente exigir. Não foram prometidos pelo código atual.

Senha de torre em texto puro e login de motorista sem senha estão no inventário 05/13. São P0 da plataforma, fora do módulo WMS. Não foram reabertos aqui e não devem ser “corrigidos de carona” numa entrega de WMS.

## 7. Diagnóstico fiscal e de recebimento

Não houve chamada à SEFAZ.

| Pergunta | O que o código faz |
| --- | --- |
| Importação do XML | arquivo no upload; `parseNfeXml` |
| Chave e duplicidade | 44 dígitos; único por tenant; 409 se repetir |
| Emitente | gravado; não define o dono |
| Destinatário | gravado; pode definir o dono se o CNPJ bater com um único `WMS_DONO_ESTOQUE` ativo |
| Proprietário | `CD_DONO` manual ou essa inferência. Troca de dono só com NF não encerrada (`trocarDonoDocumento`); reabre antes se já encerrou |
| Operador | o tenant. Não é campo da NF |
| Produto | de-para por código externo; senão resolução por código; senão auto-cadastro com o `cProd` da NF como código do dono |
| Unidades | `uCom` da NF e `UNIDADE` do produto são texto. Fator no de-para ou na linha da conferência. `qCom` fiscal e quantidade física conferida convivem: o saldo usa `qtdConvertida` (física × fator), não `qCom` |
| Divergência física × fiscal | a conferência aceita quantidade diferente, inclusive 0. Não há workflow de “falta/sobra” com motivo fiscal, nem carta de correção |
| Lote e validade | digitados. O XML não alimenta `rastro` |
| Vínculo com o estoque | a NF encerrada **é** a entrada. Não há movimento `ENTRADA_NF` |
| Cancelamento | não há evento de cancelamento SEFAZ. Excluir a NF local só se não estiver encerrada. Reabrir tira o saldo |
| Devolução | motivo de baixa `DEVOLUCAO` retira estoque. Não há recebimento de devolução de cliente como fluxo próprio, nem NF de devolução ligada à saída |
| CFOP | gravado no item do JSON. Nenhuma regra de armazenagem, remessa, retorno ou devolução olha o CFOP |

Não inventar regra fiscal. Remessa para armazenagem, retorno simbólico e devolução dependem do CFOP e da validação tributária do cliente. O WMS hoje trata a NF de entrada como “mercadoria que passou a ser saldo do dono” quando alguém encerra a conferência. Isso pode estar certo para a operação que já roda e errado para outra natureza de NF. A evolução fiscal não entra na primeira entrega.

## 8. Diagnóstico de endereçamento e operação física

| Elemento | Situação |
| --- | --- |
| Depósito / armazém | `WMS_ARMAZEM`, obrigatoriamente de um `CD_DONO` |
| Galpão, bloco, rua, corredor, módulo, nível, posição | não existem |
| Área | `WMS_AREA`: código e nome sob o armazém. Sem tipo (recebimento, picking, pulmão, cross-dock, expedição) |
| Doca | `WMS_DOCA` com `FG_RECEBE` e `FG_EXPEDE`. Sem agenda, sem pátio, sem veículo |
| Capacidade, peso e volume da locação | não existem. `PESO_KG` é do produto, usado em resumo de carga |
| Área de recebimento, armazenagem, picking, cross-dock, expedição | não há cadastro tipado. Cross-dock é lote de NF, não área |
| Putaway / armazenagem direcionada | não existe |
| Endereço na contagem | texto livre em `WMS_INVENTARIO_LINHA.ENDERECO` |
| Palete / unidade de carga | não existe |

O que falta para endereçamento real, sem quebrar o saldo: tabelas novas (posição, capacidade, conteúdo da posição) apontando para `CD_PRODUTO` / lote, com a posição **opcional**. O saldo oficial continua a fórmula atual até uma conciliação. Não reutilizar `WMS_AREA` como se já fosse corredor: ela não tem hierarquia nem tipo, e o armazém está amarrado ao dono. Um galpão compartilhado por vários donos precisa de um depósito do tenant, com a posição guardando o `CD_DONO` do estoque que está nela. Isso é evolução de modelo, não a primeira entrega.

## 9. Diagnóstico mobile

| Operação no celular | Hoje |
| --- | --- |
| Recebimento, conferência, separação, expedição, inventário, baixa, transferência | telas de desktop dentro do dashboard com viewport. Dá para usar no navegador com dificuldade. Não há fluxo de coletor |
| Identificação e etiquetagem | impressão de código de barras (chave e produto) e etiquetas HTML de saldo. Sem fila de impressão nem SSCC |
| Endereçamento, armazenagem, movimentação interna, embalagem | não existem nem no desktop |
| Leitor de câmera, coletor, QR Code de operação | não encontrado nos módulos de estoque |
| Offline | não no WMS. O offline existente é do app do motorista |

Tratar a tela responsiva como WMS mobile seria erro de diagnóstico.

## 10. Gaps priorizados

### P0 — estoque, segurança ou isolamento

| Item | Evidência | Por que é P0 |
| --- | --- | --- |
| Quatro routers sem `requireAuth`, com fallback no tenant default e POST autenticado só por header | seção 6 | leitura e escrita de estoque sem login |
| Reabrir NF encerrada some com a entrada e permite reescrever a quantidade | `reabrirRecebimento` | saldo de terceiro muda sem movimento |
| Baixa com saldo ≤ 0 não é limitada (`qtdMaxSku \|\| qtd`) | `previewBaixaEstoque` | gera negativo sem flag de supervisor |
| Transferência sem idempotência estável e com saldo lido fora da transação | `criarTransferencia` | dois cliques transferem duas vezes |
| Reserva e expedição sem trava de linha; expedição pode negativar com supervisor | seção 5 | corrida e negativo conscientes, mas reais |

### P1 — operação comercial completa, se o contrato do cliente pedir

- Entrada também no ledger, com conciliação, sem trocar a fórmula de um dia para o outro.
- Posição física (depósito do tenant, posição, conteúdo) sem abandonar o saldo por dono.
- Picking que não dependa só do TXT OPL, se o cliente não usar esse layout.
- Devolução de cliente como recebimento, não como baixa.
- Documento fiscal de armazenagem com regra de CFOP validada fora deste diagnóstico.
- Permissão por programa em toda rota WMS, e, se houver acesso do depositante, filtro obrigatório de `CD_DONO`.
- Suíte de regressão do saldo (seção 14).
- Inventário cíclico já existe por SKU; falta cíclico por endereço, que depende da posição.

### P2 — produtividade e avançado

- FIFO dirigido (FEFO hoje é rateio de relatório, não ordem de separação).
- Onda, reposição de picking, packing, consolidação, cubagem, palete.
- Agenda de doca e pátio.
- Coletor, câmera, offline.
- Etiqueta de posição e de volume.
- Indicador de produtividade.
- NFS-e / título da cobrança de armazenagem (a apuração já existe).
- Série, fabricação, bloqueio que não dê baixa, trânsito entre depósitos.

## 11. Riscos para o cliente real

1. **Conta de estoque de terceiro.** O cliente vai perguntar “quanto entrou desta NF”. A resposta hoje é o JSON da conferência encerrada, não um lançamento imutável. Reabrir a NF muda a resposta.
2. **Negativo silencioso na baixa** quando o saldo já é zero, e negativo explícito na expedição se alguém autorizar. A auditoria de saúde enxerga o negativo; a operação pode não olhar essa tela todo dia.
3. **API de transferência aberta** se o host estiver na internet ou na rede do cliente sem outro filtro. Não foi medido se há firewall na frente. O código, sozinho, não segura.
4. **Layout OPL.** A separação que funciona é a desse arquivo. Outro cliente com pedido em planilha ou API precisa de um adaptador na frente do espelho, não de um WMS novo.
5. **Armazém amarrado ao dono.** Cadastrar o galpão físico uma vez e guardar vários donos no mesmo corredor não cabe no modelo atual sem tabela nova.
6. **Cobrança.** Dá para entregar CSV de pico e de expedição. Não dá para emitir nota de serviço daqui.
7. **Sem teste automático.** Qualquer mudança na fórmula pode passar despercebida. Por isso a primeira entrega não mexe na fórmula.

## 12. Primeira entrega recomendada

**Fechar autenticação dos quatro routers WMS.** Nada mais nesse pacote.

### Por que esta

- Remove escrita anônima de transferência e de reserva e a leitura anônima de saldo, diagnóstico e auditoria.
- Não altera cálculo, tela, contrato JSON das rotas que já exigem login, nem dado existente.
- As telas já mandam Bearer.
- Dá para reverter arquivo a arquivo, sem script e sem parar o armazém além de um restart do processo Node, igual a qualquer deploy de código.

### Arquivos

- `backend/routes/wms-transferencia-dono.routes.js`
- `backend/routes/wms-reservas-opl.routes.js`
- `backend/routes/wms-diagnostico-sku.routes.js`
- `backend/routes/wms-auditoria-saude.routes.js`

Em cada um, o mesmo padrão dos outros routers WMS: `require` de `towerAuthAndTenant` e `router.use(towerAuthAndTenant)` **antes** das rotas.

Não mudar controllers nesta entrega. O header `user-login` continua existindo para auditoria **depois** do JWT. Tirar o header agora mudaria o contrato e não é necessário para fechar o buraco.

### Banco

Nenhum. Sem migration, sem `script_db_postgres.sql`, sem dump.

### Testes desta entrega

1. Inspeção estática: os quatro arquivos passam a ter `router.use(towerAuthAndTenant)` e os outros nove WMS continuam com o deles.
2. Com o servidor de homologação (não produção): `GET /api/wms/auditoria-saude`, `GET /api/wms/transferencias`, `GET /api/wms/diagnostico-sku?cdDono=1&codigo=x` e `POST /api/wms/transferencias` **sem** header `Authorization` devem responder 401.
3. O mesmo `POST /api/wms/reservas-opl/limpar-orfas` com só `user-login` e sem Bearer deve responder 401 e não apagar reserva.
4. Com o Bearer de um usuário do menu de transferências: listar e abrir comprovante como hoje. Não criar transferência de teste em base com saldo real; usar preview, que não grava, ou uma base descartável.
5. Regressão mínima do que não foi tocado: login no dashboard, abrir recebimento, posição de estoque e uma carga. Só leitura.

Não há teste automático WMS hoje. Um teste novo que só importa o router e verifica a presença do middleware não precisa de banco e cabe nesta entrega. Um teste HTTP contra o app exige `JWT_SECRET` e sessão em `USUARIOLOGACESSO` (`requireAuth` consulta `isLogAcessoTorreAberto`). Não apontar isso para produção.

### Rollback

Reverter os quatro arquivos e reiniciar o processo. Nenhum dado para desfazer. Se algum script interno chamasse essas URLs sem JWT, ele passaria a tomar 401. Busca no repositório: as chamadas são das telas e do HTML da auditoria, que já usam a sessão. Nenhum job `wms:*` do `package.json` foi visto chamando essas rotas por HTTP; **não** foi feita varredura de cron fora do repositório.

### O que esta entrega não resolve

Reabertura de NF, baixa com saldo zero, corrida da transferência, endereçamento, coletor. Ficam nas entregas seguintes, cada uma com teste de caracterização do saldo **antes** de mudar regra.

## 13. Plano incremental de implementação

Cada passo entra sozinho, com a operação no ar. Nenhum passo apaga tabela ou coluna.

| Ordem | Entrega | Muda saldo existente? | Rollback |
| --- | --- | --- | --- |
| 1 | Auth dos quatro routers (seção 12) | não | reverter 4 arquivos |
| 2 | Testes de caracterização da fórmula atual (seção 14), só leitura, base descartável | não | apagar os testes |
| 3 | Corrigir o teto da baixa quando saldo ≤ 0, sem mudar o caso saldo positivo | só impede baixa que hoje negativaria a partir de zero | reverter o service |
| 4 | Transferência: ler saldo **dentro** do `BEGIN` e aceitar `idempotencyKey` opcional do cliente. Sem chave, manter o comportamento, mas serializar o par tenant+dono+produto (lock) para não duplicar | não reprocessa documento antigo | reverter o service; documentos já gravados ficam |
| 5 | Reabertura de NF: se já existe `EXPEDICAO_SAIDA` ou baixa do SKU **depois** do encerramento, exigir o mesmo padrão de supervisor já usado na expedição, e gravar o motivo que já é obrigatório. Não proibir a reabertura que a tela já oferece | não mexe em NF já reaberta | reverter o controller |
| 6 | Relatório de conciliação entrada-JSON × ledger, somente leitura | não | — |
| 7 | `ENTRADA_NF` só em encerramentos novos, chave idempotente, fórmula oficial ainda é a atual, até o relatório bater | saldo oficial igual | parar de gravar a linha nova; as já gravadas não entram na fórmula enquanto a fórmula não mudar |
| 8 | Depósito do tenant + posição, saldo por posição opcional, sem deixar de calcular o saldo por dono | não, enquanto a posição for informativa | tabelas novas ficam vazias se a tela for desligada |
| 9 | Adaptador de pedido do cliente novo para o espelho OPL, se o layout for outro | não | desligar o adaptador; o TXT atual segue |
| 10 | Coletor, onda, packing, doca, NFS-e | só depois de 1–5 estáveis | fora deste diagnóstico detalhar tela |

Itens 8–10 não começam antes do cliente dizer o que o contrato exige (endereço sim ou não, layout de pedido, nota de serviço). O código atual não obriga essa frente para continuar operando como já opera.

## 14. Testes de regressão necessários

Ainda não existem como suíte. Antes de qualquer mudança na fórmula (entregas 3 em diante), caracterizar o comportamento atual em base vazia, sem apontar para `atlas_cargo_prd`.

Casos mínimos, todos com tenant fictício:

1. NF conferida e não encerrada não entra no saldo. Encerrada entra com `qtdConvertida`. Segunda chamada de encerrar devolve 409 e não soma de novo.
2. Reabrir tira a quantidade. Reencerrar com outra quantidade substitui, não soma as duas. `DH_PRIMEIRO_ENCERRAMENTO` não muda.
3. Expedir uma carga grava `EXPEDICAO_SAIDA` uma vez. Confirmar de novo não duplica. Sync com líquido já certo insere zero linhas. Reabrir e confirmar de novo deixa o líquido igual a “− demanda”.
4. Reserva de dois espelhos não passa da soma do saldo. Expedir libera a reserva daquele espelho e não a de outro espelho ainda pendente (`listarCargasNaoExpedidasMesmoEspelhoOpl`).
5. Baixa com saldo positivo maior que o pedido limita ao saldo. **Estado atual a registrar:** saldo zero ainda aceita a quantidade pedida. A entrega 3 inverte só esse caso e o teste precisa falhar antes da correção e passar depois.
6. Transferência cria um par e o saldo dos dois donos fecha. Cancelar devolve e deixa o documento `CANCELADA` mais quatro movimentos (dois originais, dois inversos). **Estado atual a registrar:** duas chamadas com o mesmo corpo geram dois documentos.
7. Inventário `CICLICO` com política diferente de `MANTER` é recusado. Encerrar duas vezes não lança o ajuste duas vezes (mesma `IDEMPOTENCY_KEY`).
8. Chave de NF repetida no mesmo tenant devolve 409. Outro tenant pode ter a mesma chave (o índice é por tenant).
9. Pedido sem JWT nas nove famílias que já usam `towerAuthAndTenant`, e nas quatro depois da entrega 1, devolve 401. Com JWT do tenant A, `CD_DONO` do tenant B não resolve (`assertDonoTenant`).
10. Posição, valor (`obterSaldoPorProdutoMap`) e cobertura usam a mesma soma. Um teste que compare os três para o mesmo SKU evita divergência silenciosa entre relatórios.

Não usar `wms_limpar_movimento_operacional_postgres.sql` em produção. Esse script existe para zerar movimento de teste.

## 15. Estratégia de compatibilidade e rollback

- Nenhuma entrega desta lista renomeia ou remove tabela, coluna, rota ou campo já lido pela tela.
- Contrato JSON das rotas atuais permanece. Auth nova só acrescenta 401 onde hoje a chamada sem token seguia.
- Saldo oficial permanece `CONFERENCIA_JSON` encerrada + soma do ledger até uma conciliação explícita, entrega por entrega, com o relatório da etapa 6 verde.
- Movimento é append-only. Correção é estorno, não `DELETE` nem `UPDATE` de `QTD`.
- Idempotência nova é chave adicional. Chave antiga continua válida (`ON CONFLICT DO NOTHING`).
- Feature que mudar regra (baixa com saldo zero, reabertura com saída já feita) deve ser o único diff do pacote, para o rollback ser um revert.
- Deploy é o de sempre do processo Node. Não há migration na entrega 1, então não há janela de banco.
- Dump e script idempotente em `backend/scripts/` só entram quando surgir tabela ou coluna nova (entrega 7 ou 8), no mesmo envio do código, como manda a regra de banco do repositório. Até lá, não gerar dump.

**Preservar o ciclo que já funciona — XML, conferência, OPL, carga, expedição, baixa, transferência e inventário — vem antes de endereço, coletor ou livro novo.**
