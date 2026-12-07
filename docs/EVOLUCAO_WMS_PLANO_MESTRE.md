# Plano mestre de evolução do WMS — Atlas Cargo

**Data:** 02/12/2026. Fechamento da Fase 0 em 03/12/2026 (seção 13). Fase 1 implementada em 03/12/2026 (seção 14). Classificação de cross-dock na posição de estoque em 03/12/2026 (seção 15). Fase 3 implementada em 03/12/2026 (seção 16). Posição alinhada e endereço informativo em 03/12/2026 (seção 17). Quadro único do que está no código, do que foi testado e do que ainda não está aplicado em `atlas_cargo_prd`: seção 18, no mesmo dia.  
**Natureza:** a seção 13 registra a Fase 0, sem mudança de saldo. A seção 14 registra o cross-dock utilizável. A seção 15 mostra, na posição que já existe, a quantidade vinculada ao lote. O modo direto e o híbrido não foram implementados. A fórmula oficial não ganhou filtro. A seção 18 não apaga essas decisões: ela diz o estado depois delas. A consolidação de 03/12/2026 não reexecutou suíte e não consultou o banco.  
**Base:** `docs/auditoria/atlas-inventario/15_DIAGNOSTICO_TECNICO_WMS_PARA_IMPLEMENTACAO.md`, conferido de novo no código do cross-docking. O diagnóstico 15 não é reescrito aqui. Onde uma conclusão precisa de prova, a prova está citada.

O WMS atual nasceu numa operação real. A evolução aproveita tabela, serviço, rota e regra que já existem. O que funciona hoje continua com o mesmo contrato e a mesma fórmula de saldo.

## 1. Visão consolidada do WMS atual

O produto já entrega o ciclo de operador logístico:

XML de NF-e de entrada → conferência (quantidade, lote e validade) → encerramento → saldo do dono → separação por arquivo OPL com reserva → carga programada → expedição com ledger → baixa, transferência entre donos e inventário (geral e cíclico por SKU).

Saldo oficial, usado por cobertura, reserva, posição, valor e cobrança:

`qtdConvertida` da `CONFERENCIA_JSON` das NF-e com `ST_RECEBIMENTO = 'ENCERRADA'` + soma de `QTD` em `WMS_MOVIMENTO_ESTOQUE`.

Função: `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos` em `backend/services/wms-opl-cobertura-estoque.service.js`.

A entrada não é linha de ledger. Reabrir a NF tira a quantidade da conta sem movimento de estorno. Expedição, baixa, transferência e ajuste de inventário são append-only, com chave de idempotência no ledger. Na transferência, a chave enviada pelo cliente fica estável (`TRANSF|K|{chave}`). Sem chave, o documento continua com `Date.now()`, e a trava da transação impede duas operações simultâneas de consumir o mesmo saldo. O ledger não guarda `CD_NFE`. Detalhe na seção 13.

Papéis já separados no código: o tenant é o operador; `WMS_DONO_ESTOQUE` é o proprietário da mercadoria; emitente e destinatário ficam na NF; o destinatário pode sugerir o dono pelo CNPJ. Não há portal do depositante nem vínculo usuário ↔ dono.

Cross-docking **já existe** como agrupamento de NF-e de entrada por fase. A Fase 1 tornou esse agrupamento utilizável: proteção contra a mesma NF em dois lotes ativos não encerrados, desvínculo, carga opcional e sequência opcional. O painel do recebimento está ligado (`WMS_REC_CROSSDOCK_UI_ENABLED = true`). Detalhe nas seções 5 e 14. A NF encerrada continua entrando no saldo, com ou sem lote.

## 2. Funcionalidades que devem permanecer intocadas

Classe **A**. Não mexer no comportamento, no contrato nem na fórmula, salvo correção pontual já isolada no diagnóstico 15 (autenticação dos quatro routers, teto da baixa com saldo zero, trava da transferência). Essas correções não redesenham o fluxo.

| Fluxo | Por que fica | Evidência |
| --- | --- | --- |
| Importação de XML e chave única por tenant | 409 em duplicata; parser estável | `parseNfeXml`, índice `uk_wms_nfe_entrada_tenant_chave` |
| Conferência, fator, lote e validade obrigatórios por produto | regra operacional em uso | `salvarConferencia`, `encerrarRecebimento` |
| Encerrar NF como entrada do saldo | todos os relatórios leem isso | fórmula da seção 1 |
| Separação pelo TXT OPL, reserva e cobertura | formato do cliente que já opera | `wms-opl-parser.service.js`, `WMS_RESERVA_ESTOQUE_OPL` |
| Carga programada, NF de saída, validação NF × OPL | ciclo de expedição | `wms-carga.routes.js`, `wms-carga-validacao.service.js` |
| Confirmar saída, estorno e sync do ledger | idempotência `EXP_SAIDA` / `EXP_ESTORNO` | `wms-movimento-estoque.service.js` |
| Baixa com documento e estorno | histórico `CONFIRMADO` / `ESTORNADO` | `wms-baixa-estoque.service.js` |
| Transferência entre donos e cancelamento com movimentos inversos | troca de propriedade | `wms-transferencia-dono.service.js` |
| Inventário geral, inicial e cíclico por SKU, ajuste `INVENTARIO_AJUSTE` | contagem já operável | `criarInventarioCiclicoComLista` |
| Apuração de armazenagem e expedição (CSV) | pré-fatura, sem título | `wms-cobranca-operacional.service.js` |
| Rascunho de viagem a partir da carga com rota calculada | ponte com a torre, sem convocação automática | `criarViagemRascunhoDeCarga` |
| Cadastros de dono, produto, de-para, armazém, área e doca | mestres em uso | `wms-cadastro.routes.js` |
| Relatórios de posição, movimentação, shelf-life, divergência | consulta; não são a fonte do saldo | `wms-relatorios.routes.js` |

Os treze routers WMS declaram `towerAuthAndTenant` antes das rotas. Os quatro que estavam abertos (transferência, reservas OPL, diagnóstico de SKU, auditoria de saúde) passaram a usar a mesma cadeia na Fase 0. Isso é proteção, não funcionalidade nova. Registro na seção 13.

## 3. Funcionalidades existentes que podem ser evoluídas

Classe **B**, salvo onde a evolução depende de decisão de cliente (classe **E**).

### 3.1 Cross-docking em lote

Como funciona: lote com código único no tenant, nome, janela, observação e fase. NF-e de entrada (por `CD_NFE` ou chave de 44 dígitos) entra em `WMS_CROSSDOCK_LOTE_NFE`. Fase `ENCERRADO` bloqueia vínculo novo. A troca de fase continua livre, salvo quando o lote grava `FG_EXIGIR_SEQUENCIA = 'S'`. Nada disso altera saldo, conferência, carga ou expedição.

Evidência: `backend/scripts/wms_crossdocking_lotes_postgres.sql` e `backend/scripts/adicionar_wms_crossdock_fase1_postgres.sql`; `backend/services/wms-crossdock.service.js`; rotas em `wms-recebimento.routes.js` (router já autenticado); painel `#painelCrossdock` em `estoque-recebimento/index.html`. Registro da entrega: seção 14.

O que evoluir e o que aproveitar: seção 5. Não criar outro módulo de cross-dock.

Risco: ligar o painel sem regra nova não muda saldo. Passar a tratar NF de cross-dock como “não entra no estoque” **mudaria** o saldo se alguém encerrar a NF como hoje. Isso só pode acontecer com marca explícita na NF, nunca alterando a fórmula das NF que já entram no estoque.

Testes: os dez casos da seção 14 do diagnóstico 15 continuam verdes; mais os casos da seção 5.6.

### 3.2 Lote, validade e FEFO

Como funciona: lote e validade são obrigatórios na conferência quando o produto pede. O shelf-life rateia o saldo do SKU por validade (FEFO de relatório). O aviso do próprio serviço diz que isso não substitui contagem física por lote. O ledger não tem colunas de lote nem validade. Expedição e transferência baixam o SKU.

Evidência: `FG_CONTROLA_LOTE` / `FG_CONTROLA_VALIDADE` em `wms_produtos_dono_postgres.sql`; `wms-relatorio-shelf-life-saldo.service.js`; `WMS_MOVIMENTO_ESTOQUE` sem lote.

Evolução possível, sem trocar a fórmula do SKU: a separação OPL passar a **sugerir** o lote de validade mais curta com saldo estimado, como aviso na tela. A baixa já consegue exigir lote quando o motivo pede. Dirigir o picking para consumir aquele lote de verdade exige saldo por lote imutável — isso é etapa posterior e classe **E** até o cliente exigir FEFO operacional, não só relatório.

Risco: sugerir lote não grava movimento. Gravar consumo por lote no ledger atual, sem colunas, quebraria a idempotência existente. Não fazer.

### 3.3 Inventário geral e cíclico

Como funciona: corte por dono, política `MANTER` ou `ZERAR` no geral, cíclico só `MANTER`, critérios `ABC`, `VENCIMENTO`, `MAIS_ANTIGOS`, `MAIS_MOVIMENTADOS`, `ALEATORIO`, `CONSERVACAO`. Ajuste por SKU. `ENDERECO` na linha é texto livre e não entra no movimento. O saldo oficial continua por SKU. `WMS_INVENTARIO_SALDO_LOTE` publica a contagem por lote e validade; não é saldo oficial por lote. As fases 3b.1 a 3b.7 estão no código. As fases 3c e 3d não. Orientação e idempotência da reabertura: `docs/WMS_INVENTARIO_ORIENTACAO_PROCESSO.md`. Estado de teste e de script: seção 18.

Evidência: `wms-inventario.routes.js`, `criarInventarioCiclicoComLista`, `encerrarInventario`, `reativarInventario`.

Evolução: manter o módulo. Quando existir posição física, o gerador cíclico ganha um critério novo (`ENDERECO`) ao lado dos atuais. O texto livre continua válido para quem não usa posição. Não substituir o inventário por outro.

Risco: baixo se o critério novo for opt-in. Encerrar inventário antigo segue gerando `INVENTARIO_AJUSTE` como hoje.

### 3.4 Picking OPL e ondas

Como funciona: um arquivo TXT vira espelho, itens com `QT_COLETADA`, reserva ao concluir. Não há onda.

Evidência: `wms-separacao.routes.js`, `WMS_OPL_ARQUIVO` / `PEDIDO` / `ITEM`.

Evolução: onda, se um dia existir, é um agrupador **opcional** de espelhos ou de cargas já criadas. O importador TXT não muda. Outro layout de pedido entra como adaptador que grava o mesmo espelho (seção 4.6), não como segundo picking.

Risco: alto se a onda passar a reservar por conta própria. A reserva continua sendo `aplicarReservasAoConcluirPickingOpl`.

### 3.5 Carga, expedição e viagem

Como funciona: NF de saída, carga, validação, divergência com supervisor, saída com ledger, rota OSRM e rascunho de `VIAGEMMESTRE` se a rota estiver `CALCULADA`. Expedir carga não conclui viagem, e confirmar viagem não baixa estoque.

Evidência: `criarViagemRascunhoDeCarga` em `wms-carga.controller.js`.

Evolução: no cross-dock consolidado, a carga programada já é o veículo de expedição. O lote de cross-dock pode apontar para uma `WMS_CARGA_PROGRAMADA` existente, sem novo documento de saída. A ponte com a torre permanece “gerar rascunho”, não convocação automática, até decisão de negócio (**E**).

Risco: amarrar fase `EMBARCADO` do lote à `confirmarSaida` sem flag faria uma expedição de estoque disparar cross-dock, ou o contrário. O vínculo tem de ser opt-in no lote.

### 3.6 Armazém, área e doca

Como funciona: `WMS_ARMAZEM` exige `CD_DONO`. `WMS_AREA` é código e nome. `WMS_DOCA` tem `FG_RECEBE` e `FG_EXPEDE`. Nenhuma das três entra no saldo. Não há agenda nem pátio.

Evidência: `wms_cadastros_mestre_postgres.sql`.

Evolução: área pode ganhar um tipo opcional (`RECEBIMENTO`, `PULMAO`, `PICKING`, `STAGING`, `EXPEDICAO`) com default nulo, para não reclassificar área já cadastrada. Doca pode ganhar agenda numa tabela nova, sem alterar o CRUD atual. Galpão compartilhado por vários donos não cabe em `WMS_ARMAZEM.CD_DONO`. Isso pede depósito do tenant (seção 4.1), não um `UPDATE` que solte o dono do armazém existente — soltar a FK mudaria o cadastro que a tela já grava.

Risco: médio se alguém tornar `CD_DONO` do armazém opcional sem migração dos registros atuais. Não fazer nesta fase.

### 3.7 Cobrança operacional

Como funciona: pico de `WMS_ESTOQUE_SNAPSHOT_DIARIO` × percentual do dono, mais valor de NF de saída expedida. CSV e consulta. Sem título, boleto ou NFS-e. Não é o Atlas Pay.

Evidência: `obterDashboardCobrancaOperacional`.

Evolução: incluir no mesmo serviço uma linha de “movimentação / cross-dock” contada por NF vinculada a lote e expedida, **se** o contrato comercial definir preço. Até lá, classe **E**. Não gerar financeiro.

Risco: baixo enquanto for coluna a mais no CSV. Alto se escrever em `FIN_COBRANCA`.

### 3.8 Segurança e isolamento

Como funciona: isolamento por `TENANT_ID` na aplicação, nas rotas que chamam `requireAuth`. Quatro routers não chamam. Dentro do tenant, qualquer usuário alcança qualquer dono. Exceções de supervisor checam programa (`wms-recebimento-liberar-validade-min`, `wms-expedicao-liberar-divergencia`, reabertura de expedição, cobertura de picking).

Evolução imediata: a entrega 1 do diagnóstico 15. Evolução seguinte, só se houver usuário de depositante: filtro obrigatório de `CD_DONO` para esse perfil. Enquanto todo login for da operação do armazém, isso é classe **E**.

Risco da entrega 1: chamada interna sem JWT passa a 401. As telas já enviam Bearer.

### 3.9 Etiquetas e código de barras

Como funciona: impressão CODE128 na conferência (JsBarcode) e HTML de etiquetas de saldo. `CODIGO_BARRAS` no produto. Não há leitura por câmera nem coletor.

Evolução de leitura: seção 4.2. A impressão atual permanece.

### 3.10 Reabertura de NF, baixa com saldo zero, transferência duplicável

São defeitos do fluxo que já existe, descritos no diagnóstico 15 (seções 5 e 12). Entraram como proteção da operação (Fase 0), não como funcionalidade nova. A baixa com saldo positivo permanece limitada como hoje; saldo zero, negativo ou inválido não libera quantidade. A transferência lê o saldo oficial dentro da transação. A reabertura da NF não ganhou bloqueio por movimentação posterior do mesmo SKU: o ledger não liga o movimento à NF de origem, e esse bloqueio recusaria reaberturas legítimas. O comportamento atual permanece — motivo obrigatório e status `REABERTA`. É limitação conhecida, não correção concluída. Seção 13.

## 4. Oportunidades novas

Classe **C** quando o valor é operacional e a peça não existe. Classe **D** quando não entra agora. Classe **E** quando o contrato do cliente decide.

### 4.1 Endereçamento e putaway — C, depois de decisão E sobre o galpão

O parágrafo seguinte é a análise de 02/12/2026, antes da Fase 4. Em 03/12/2026 o endereço informativo foi implementado (seção 17) e o Pacote 1 de ocupação entrou no código, ainda sem script aplicado em `atlas_cargo_prd` (seção 18). Putaway continua fora. A decisão de não fazer o endereço virar saldo permanece.

Não existe, nesta análise original, posição, rua, nível, capacidade nem saldo por endereço. `ENDERECO` do inventário é texto.

Evolução: tabelas novas de depósito do tenant e de posição, com conteúdo opcional (dono, produto, lote, quantidade). O saldo oficial continua o da seção 1. A posição começa informativa: a contagem pode preencher o texto livre **e** a posição, sem o encerramento do inventário passar a ajustar por endereço.

Putaway dirigido só depois que a posição informativa estiver estável. Movimentação entre posições não gera `WMS_MOVIMENTO_ESTOQUE` enquanto não mudar o dono nem a quantidade do SKU. Transferência entre donos continua sendo o único fluxo que troca propriedade.

Aproveitar: `WMS_DONO_ESTOQUE`, `WMS_PRODUTO_DONO`, linha de inventário, doca como origem/destino lógico. Não reaproveitar `WMS_AREA` como se já fosse corredor.

Risco: alto se a posição virar fonte do saldo antes da conciliação. Por isso ela nasce fora da fórmula.

Dependência: fase 0 estável. Decisão **E**: o cliente precisa de endereço ou segue só com saldo por dono. Sem essa decisão, a fase de endereço não começa.

Testes: posição vazia não altera posição de estoque, reserva, expedição nem cobrança. Inventário antigo sem endereço encerra igual.

### 4.2 Leitura de código de barras — C, escopo pequeno

Não existe captura. Existe impressão e `CODIGO_BARRAS`.

Evolução mínima, sem app novo: na conferência e no picking OPL, um campo que aceita o que o coletor digita como teclado (a maioria dos coletores faz isso). Opcional, ao lado da digitação atual. Câmera no celular é um passo seguinte e não bloqueia o coletor.

Aproveitar: `CODIGO_BARRAS`, de-para, `resolverCodigoEstoqueRecebimento`.

Risco: baixo se a leitura só preenche o campo que o operador já preenche. Alto se a leitura encerrar NF ou confirmar saída sozinha. Não fazer isso.

Dependência: nenhuma de endereço. Pode vir depois da fase 0.

Testes: digitar o código continua funcionando; código desconhecido não grava conferência parcial sem ação do operador.

### 4.3 Packing, volumes e SSCC — D por enquanto

Não há estação de packing, cubagem nem SSCC. Há divergência de embalagem NF × OPL e peso de produto para resumo de carga.

Valor existe, mas a expedição atual já confirma saída por NF e OPL. Packing novo no meio desse fluxo pode travar a saída de quem não embala volume a volume. Fica de fora até um cliente exigir volume rastreável (**E**). Quando entrar, é documento opcional ligado à carga, e a `confirmarSaida` segue válida sem volume.

### 4.4 Agenda de doca e pátio — D por enquanto

Doca cadastral existe. Agenda não. O recebimento e a expedição não exigem doca. Agenda nova não pode passar a bloquear encerrar NF ou confirmar saída. Quando houver demanda (**E**), a agenda aponta para `WMS_DOCA` e para a carga ou para o lote de cross-dock, sem FK obrigatória nos documentos atuais.

### 4.5 FIFO dirigido — D

FEFO de relatório existe. FIFO de separação não. Impor ordem de consumo muda a reserva e a expedição. Só com decisão **E** e com saldo por lote, que ainda não é fonte oficial.

### 4.6 Layouts de pedido além do OPL — E, desenho já definido

O parser OPL fica. Um adaptador (planilha ou API) produz as mesmas tabelas `WMS_OPL_*`. Sem o arquivo de exemplo do próximo cliente, não há o que implementar. Classe **E**.

### 4.7 NFS-e e título da armazenagem — D

A apuração fica. Emitir nota ou lançar no Atlas Pay mistura duas cobranças que o diagnóstico 15 separa. Classe **D** até o comercial definir preço, tomador e sistema fiscal (**E**).

### 4.8 Ledger de entrada paralelo — D até a conciliação

Não substituir a fórmula. O diagnóstico 15 (seção 5.6) descreve a transição: gravar `ENTRADA_NF` só em encerramentos novos, relatório só leitura comparando JSON e ledger, e só então discutir troca da fonte. Classe **D** neste plano de produto. A Fase 0 não corrigiu a reabertura, porque o movimento não aponta para a NF. Essa correção continua dependendo de um rastro real (seção 13.5) e não começa agora.

### 4.9 Série, fabricação, bloqueio sem baixa, trânsito entre depósitos — D

Não há coluna nem fluxo. Avaria e segregado hoje são motivos de baixa (retiram saldo). Um status “bloqueado e ainda do dono” seria saldo paralelo. Não introduzir sem regra de negócio. Classe **D**.

## 5. Análise aprofundada do cross-docking

### 5.1 O que já está pronto

| Peça | Estado |
| --- | --- |
| `WMS_CROSSDOCK_LOTE` | código único por tenant, nome, fase, janela `DH_JANELA_EXPEDICAO`, observação, ativo, usuário |
| `WMS_CROSSDOCK_LOTE_NFE` | N NF-e de entrada por lote; chave primária (`CD_LOTE`, `CD_NFE`); `ON CONFLICT DO NOTHING` |
| Fases | `RECEBIMENTO`, `SEPARACAO`, `PRE_EMBARQUE`, `EMBARCADO`, `ENCERRADO` |
| API | criar, listar (filtro fase/código, até 500), vincular, mudar fase |
| Autenticação | o router de recebimento já exige `towerAuthAndTenant` e `getSgUser` |
| Vínculo | `CD_NFE` ou chave com ou sem prefixo `NFe`; NF de outro tenant não resolve |
| UI | painel completo no HTML, desligado pela flag e por `display: none` |
| Efeito no estoque | nenhum. Encerrar a NF continua sendo o que entra no saldo, com ou sem lote |

O comentário do script SQL define a fase 1 como “agrupamento de NF-e por operação de expedição”. O plano conceitual (`docs/PLANO_ESTOQUE_TERCEIROS_E_CROSSDOCKING_ATLAS_CARGO.md`, pendências da UI) já dizia para reativar o painel quando o cross-dock fosse prioridade, e deixava placa/motorista em aberto.

### 5.2 O que essa estrutura ainda não faz

- Não distingue direto, consolidado ou híbrido.
- Não tem cliente de destino, pedido, transportadora, placa nem doca no lote. A janela é só data/hora.
- Não tem linha de item, sobra, falta nem conferência própria. A conferência é a da NF de entrada.
- Não tem área de staging. `PRE_EMBARQUE` é um nome de fase, não uma `WMS_AREA`.
- Não liga em `WMS_EXPEDICAO_CARGA` nem `VIAGEMMESTRE`. A Fase 1 grava `CD_CARGA` opcional no lote e não confirma a saída.
- A mesma NF não ocupa dois lotes ativos não encerrados. Lote encerrado não segura a NF. Duplicidade antiga, se existir, é preservada e o índice único fica de fora; a aplicação recusa o vínculo novo.
- A ordem de fase só vale com `FG_EXIGIR_SEQUENCIA = 'S'`. Sem essa marca, continua possível ir de `RECEBIMENTO` a `ENCERRADO` num PUT.
- Não impede encerrar a NF no estoque convencional enquanto ela está num lote. Por isso o híbrido e o “não armazenar” ainda não são regras.

### 5.3 Três modos, em cima do lote atual

Nenhum modo abaixo muda a fórmula de saldo das NF que **não** estão marcadas. A marca, se existir, é coluna ou flag nova, opt-in, default “estoque” — o comportamento de hoje.

**Direto.** Um lote, uma ou mais NF-e que não devem virar saldo de prateleira, conferidas no recebimento que já existe, fase até `PRE_EMBARQUE` e saída pela carga/expedição que já existem. A NF marcada não entra na soma de encerradas, **ou** entra e sai no mesmo ato da expedição do lote, com movimento idempotente. As duas opções mudam saldo de formas diferentes. Escolha é **E**: o cliente precisa dizer se a mercadoria de cross-dock aparece na posição de estoque entre a doca de entrada e a de saída. Sem essa resposta, o sistema não assume “fora do estoque”.

**Consolidado.** Várias NF-e no mesmo lote (a tabela já permite). O que falta é destino comum. Dá para gravar destino como observação hoje, e isso é frágil. Evolução: campos opcionais no lote — dono, texto de destino, transportadora, placa — e, quando a carga existir, `CD_CARGA` opcional apontando para `WMS_CARGA_PROGRAMADA`. A expedição continua sendo `confirmarSaida` daquela carga. Várias NF de entrada consolidam porque foram vinculadas ao lote e a carga de saída leva as NF de saída que o módulo de cargas já sabe montar. Não criar um terceiro documento de expedição.

**Híbrido.** Parte da quantidade da NF segue no lote e parte encerra no estoque. A conferência atual é por item da NF, não por “fatia”. Dá para fazer sem tabela de item de cross-dock se a regra for a NF inteira (esta NF é cross-dock, aquela é estoque). Fatia por item ou por quantidade exige linhas novas (`WMS_CROSSDOCK_LOTE_ITEM`) referenciando `nItem` da `LINHAS_JSON`. Isso é evolução real e não deve ser a primeira versão do cross-dock. Primeira versão: NF inteira num modo só. Híbrido por quantidade fica **E** até o cliente mostrar um caso.

Mercadoria que não pode sair na hora: permanece na fase `RECEBIMENTO` ou `SEPARACAO`, ou sai do lote (vínculo é insert; falta um desvincular, que seria a evolução mínima). Enquanto não houver marca “não estoca”, encerrar a NF a coloca no saldo normal — que é o caminho seguro para “não saiu e ficou armazenada”. Não inventar quarentena.

### 5.4 Rastreio de ponta a ponta, com o que já existe

Cadeia possível sem ledger novo:

`WMS_NFE_ENTRADA` → `WMS_CROSSDOCK_LOTE_NFE` → `WMS_CROSSDOCK_LOTE` → (campo novo opcional) `WMS_CARGA_PROGRAMADA` → `WMS_EXPEDICAO_CARGA` → rascunho `VIAGEMMESTRE` se a rota for calculada.

Conferência física, divergência, sobra e falta: reutilizar a conferência da NF (`qtdConvertida` versus `qCom`) e a validação NF × OPL da carga. Não criar um segundo motor de divergência no primeiro incremento. Sobra/falta que não vira NF de estoque nem linha de OPL precisa de regra comercial (**E**) antes de virar baixa ou ajuste.

Cliente, pedido e transportadora: pedido OPL e NF de saída já têm destino operacional no módulo de cargas. O lote deve apontar para isso, não duplicar cadastro de cliente. Transportadora não é entidade WMS hoje; placa e motorista já são campos da expedição (`NM_MOTORISTA`, `PLACA`). O lote pode guardá-los como previsão e a expedição continua sendo a confirmação.

Staging e pré-embarque: a fase `PRE_EMBARQUE` já é o estado. Área física, quando o endereço existir, é um `CD_AREA` opcional no lote, de uma área cujo tipo seja staging. Até lá, a fase basta e não se finge de endereço.

### 5.5 O que não fazer no cross-dock

- Não ligar o painel e, no mesmo pacote, mudar saldo, reserva ou expedição.
- Não tratar fase `EMBARCADO` como baixa automática de estoque.
- Não impor CFOP de remessa, retorno ou armazenagem. O parser grava CFOP e ninguém decide natureza fiscal. Isso continua **E**.
- Não apagar lote nem vínculo em uso. Desativar com `FGACTIVE` já existe no cabeçalho.
- Não obrigar toda NF de entrada a ter lote. O recebimento de estoque de terceiros segue sem lote, como hoje.

### 5.6 Primeira evolução concreta do cross-dock (implementada em 03/12/2026)

Pacote único, reversível:

1. Relatório somente leitura: lotes, fase, quantidade de NF, chave, dono e se a NF está encerrada. Sem tela nova obrigatória; a API de listagem já devolve a contagem de NF.
2. `DELETE` lógico ou endpoint de desvincular NF, só se a fase não for `EMBARCADO` nem `ENCERRADO`.
3. Impedir a mesma NF ativa em dois lotes não encerrados (índice único parcial). NF já duplicada, se existir em produção, precisa de diagnóstico antes do índice — este plano não consultou o banco.
4. Ordem de fase opcional por flag, default livre como hoje, para não quebrar quem já gravou fase pulada (não se sabe se há dado; a API permite).
5. Campo opcional `CD_CARGA` no lote, nulo. Preencher não expede. Expedir a carga não muda a fase sozinho neste pacote.
6. Reativar o painel com a flag, só depois dos itens 2 e 3, porque a UI atual já anexa NF e troca fase.

Critério de pronto, conferido na seção 14: recebimento, encerramento e posição de uma NF **sem** lote idênticos ao de antes; NF vinculada continua entrando no saldo se for encerrada; desvincular não apaga a NF.

## 6. Arquitetura sugerida para as evoluções

Continua o monólito Express, SQL no Postgres, telas em `backend/public/modulos`. Sem segundo WMS e sem livro paralelo como fonte oficial.

| Necessidade | Onde encaixa |
| --- | --- |
| Proteção de saldo | services atuais (`wms-baixa-estoque`, `wms-transferencia-dono`, `reabrirRecebimento`), mesma fórmula |
| Cross-dock | tabelas e controller de recebimento já existentes; carga e expedição já existentes como saída |
| Pedido de outro cliente | adaptador que grava `WMS_OPL_*` |
| Endereço | tabelas novas, saldo oficial intocado |
| Coletor em teclado | campo nas telas de conferência e separação, resolvendo pelo código que já existe |
| Cobrança extra | coluna no CSV de `wms-cobranca-operacional.service.js` |
| Viagem | `criarViagemRascunhoDeCarga` permanece a ponte |
| Permissão | `towerAuthAndTenant` e, no futuro, `usuarioTemPrograma` no padrão dos overrides já feitos |

Toda tabela nova é aditiva, script idempotente em `backend/scripts/`, default nulo, sem `NOT NULL` em documento antigo. Nenhum `DROP`, nenhum rename.

## 7. Dependências entre funcionalidades

```text
Fase 0 (proteger saldo e login) — encerrada com ressalva em 03/12/2026
    ├── não depende de nada novo
    └── destrava o resto; a Fase 1 está na seção 14

Cross-dock sobre o lote atual
    ├── depende da fase 0 só para não evoluir API aberta no resto do WMS
    ├── usa recebimento, NF de entrada, carga e expedição como estão
    └── não depende de endereço, coletor nem ledger novo

Leitura por coletor (teclado)
    └── depende só do cadastro de código de barras / de-para já existentes

FEFO dirigido e híbrido por quantidade
    └── dependem de decisão de negócio e de saldo por lote, que não é fonte oficial

Endereço e putaway
    ├── dependem de decisão de galpão (depósito do tenant × armazém por dono)
    └── inventário cíclico por endereço depende da posição

Onda, packing, agenda de doca, NFS-e
    └── dependem de requisito do cliente e não bloqueiam cross-dock nem a fase 0

Adaptador de pedido
    └── depende do layout real do próximo cliente
```

O cross-dock consolidado não espera o endereço. Staging físico espera o endereço. Dá para operar staging como fase `PRE_EMBARQUE` antes disso.

## 8. Plano de implementação por fases

A Fase 0 está encerrada com ressalva (seção 13). O parágrafo original dizia que as fases seguintes não começavam neste documento. As seções 14 a 17 registram o que foi implementado depois. O quadro atual é a seção 18. Cada fase continua um pacote que pode ir para produção sozinho e ser revertido sozinho.

### Fase 0 — Proteção, sem funcionalidade nova — encerrada com ressalva em 03/12/2026

Conteúdo entregue e testado: autenticação dos quatro routers; teto da baixa quando o saldo é zero, negativo ou inválido; saldo da transferência lido e gravado pela fórmula oficial dentro da transação, com lock e chave de idempotência opcional; cancelamento com estorno; isolamento por tenant; suíte em banco descartável.

Não foi entregue, de propósito: bloqueio de reabertura quando já houve saída ou baixa do mesmo SKU. O ledger não comprova que aquela saída consumiu aquela NF. A reabertura segue só com motivo. No fechamento da Fase 0, a tela de posição ainda somava apenas `qtdConvertida` positiva. A seção 17, no mesmo dia, passou a somar a quantidade numérica, também zero e negativa. A Fase 1 não fazia parte desse fechamento.

Não mudou: encerrar NF, OPL, reserva com saldo positivo, expedição, inventário, cobrança, fórmula oficial.

Registro: seção 13. Desenho original: seções 12 a 15 do diagnóstico 15. O item 5 da seção 13 do diagnóstico (supervisor na reabertura) não foi adotado.

### Fase 1 — Cross-dock utilizável, saldo igual — implementada em 03/12/2026

Conteúdo: seção 5.6, entregue na seção 14. Painel religado no fim do pacote. NF sem lote inalterada. NF no lote, se encerrada, continua no saldo até decisão **E** do modo direto. A seção 14 registra que `adicionar_wms_crossdock_fase1_postgres.sql` e `menu_estoque_crossdock_postgres.sql` foram aplicados em `atlas_cargo_prd` em 03/12/2026. A frase anterior deste plano, que dizia que o script ainda não tinha rodado, ficou superada por esse registro. A consolidação da seção 18 não reconsultou o banco.

### Fase 2 do plano — Decisão do modo direto e, se aprovada, marca opt-in

Não foi esta a entrega de 03/12/2026. A seção 15 classificou o que já está no saldo. Esta fase do plano continua fechada até resposta escrita do cliente: a mercadoria de cross-dock entra na posição entre receber e expedir, ou não.

Se entrar: nenhuma marca. O lote é organizador e a expedição da carga dá a saída, como qualquer estoque.

Se não entrar: flag por NF ou por lote, default desligado. A fórmula ganha um `AND` que ignora só o que está marcado. NF antiga sem marca permanece na soma. Teste de caracterização da fase 0 tem de passar antes e depois, mais um caso novo da NF marcada.

Sem a resposta, a fase 2 não começa. Não se presume natureza fiscal.

### Fase 3 — Coletor como teclado e sugestão FEFO — implementada em 03/12/2026

Campo de leitura nas telas de conferência e de picking. Sugestão de lote no picking, sem gravar consumo por lote. Impressão de etiqueta atual permanece. Registro na seção 16.

### Fase 4 — Endereço informativo — implementada em 03/12/2026

O cliente confirmou. Depósito do tenant, endereço e associação do SKU. Sem quantidade e sem lote no endereço, para não criar outro saldo. Saldo por dono intacto. Putaway dirigido fica para uma fase 4b. Registro na seção 17.

### Fase 5 — O que o contrato pedir

Um item por vez, todos opt-in: adaptador de layout, onda como agrupador, volume na carga, agenda de doca, linha de preço de cross-dock no CSV, ponte de viagem além do rascunho. Packing obrigatório, NFS-e e livro novo de entrada ficam de fora até decisão explícita.

## 9. Estratégia de testes e regressão

A suíte automática da Fase 0 está em `backend/test/wms-fase0/`. Ela não cobre o WMS inteiro. A base é descartável e o teste recusa `atlas_cargo_prd`. Os dez casos da seção 14 do diagnóstico 15 continuam sendo a rede conceitual; a prova executada da Fase 0 está na seção 13.

Acrescentar, sem substituir esses dez:

| Fase | Prova extra |
| --- | --- |
| 0 | executado em 03/12/2026: 7 testes sem banco operacional e 12 no banco descartável (fórmula, concorrência, idempotência, cancelamento, tenant, quantidades zero, negativa e positiva). Reabertura não foi bloqueada por SKU. A tela de posição não foi alterada |
| 1 | executado em 03/12/2026 em `backend/test/wms-fase1/`: 6 testes sem banco operacional e 8 no banco descartável. NF sem lote permanece na fórmula; vincular e desvincular não mudam `ST_RECEBIMENTO` nem `CONFERENCIA_JSON`; segunda vinculação em lote ativo falha; carga sem vínculo de cross-dock permanece com o mesmo status. Modo direto não entrou |
| 2 do plano (marca opt-in) | não executada: a flag não existe. A seção 15 é outra entrega: classificação na posição, saldo oficial igual, prova em `backend/test/wms-fase2/` |
| 3 | executado em 03/12/2026 em `backend/test/wms-fase3/`: leitura sem NF aberta não grava; código desconhecido não encerra a NF; lote vencido não é sugerido; lote sem validade fica depois do que tem validade; a quantidade sugerida não passa do disponível. Conferência e picking sem usar o campo seguem com os mesmos botões |
| 4 | executado em 03/12/2026 em `backend/test/wms-fase4/`: cadastro, dois donos, dois tenants, endereço inativo e saldo igual antes e depois da associação. A posição com e sem endereço devolve o mesmo saldo físico |

Regressão manual mínima em homologação, em toda fase: abrir recebimento, posição, uma separação OPL, uma carga, a tela de expedição, baixa e transferência em preview (preview não grava). Não rodar `wms_limpar_movimento_operacional_postgres.sql` em produção.

Rollback de cada fase: reverter os arquivos daquela fase. Coluna nova, se um dia existir, permanece nullable e deixa de ser lida. Não há script de down que apague dado operacional.

## 10. Riscos operacionais e medidas de proteção

| Risco | Proteção |
| --- | --- |
| Mudar a fórmula e divergir posição, reserva, valor e cobrança | fórmula oficial congelada até a fase 2, e só com flag default desligada |
| Cross-dock “puxar” NF de estoque para fora do saldo | NF sem lote e sem flag segue o caminho atual; vínculo ao lote não altera status |
| Duplicar transferência ou baixar com saldo zero | fase 0, antes de qualquer tela nova |
| API de transferência sem login | fase 0, quatro routers |
| Reabrir NF já expedida e sumir com a entrada | limitação aceita na Fase 0: sem vínculo NF–movimento não há bloqueio seguro por SKU; a reabertura simples continua |
| Dois lotes donos da mesma NF | índice na fase 1, depois de diagnóstico somente leitura se houver dado |
| Endereço virar segundo saldo | fase 4 informativa; putaway não escreve no ledger |
| Adaptador de pedido quebrar o TXT OPL | adaptador grava as mesmas tabelas; o importador TXT não é reescrito |
| Cobrança de serviço virar Atlas Pay | CSV no serviço de cobrança operacional; `FIN_COBRANCA` intocado |
| Regra fiscal presumida (remessa, retorno, devolução) | não implementar; CFOP continua só gravado |
| Deploy que exige parar o armazém por migração | fase 0 e fase 1 não precisam de coluna obrigatória em tabela cheia de movimento |

Medida geral: um pacote = um tema. Diff que mexe em saldo não mexe em cross-dock, e o contrário também.

## 11. Critérios objetivos para considerar cada fase concluída

**Fase 0 — encerrada com ressalva (03/12/2026).** Os quatro routers recusam pedido sem Bearer. Os nove que já tinham auth continuam iguais. Baixa com saldo positivo limita como antes; saldo zero, negativo ou inválido não libera quantidade. Transferência e reabertura continuam nas telas. Nenhum saldo de produção foi recalculado por script. A ressalva: a reabertura não exige supervisor quando há movimento posterior do SKU, porque esse vínculo não existe no ledger. No critério escrito neste fechamento, a tela de posição ainda ignorava quantidade de conferência que não fosse positiva; a seção 17 alinhou essa soma no mesmo dia. Os dez casos da seção 14 do diagnóstico 15 não estão, todos, numa suíte executada. A prova da Fase 0 é `backend/test/wms-fase0/` (seção 13).

**Fase 1.** Dá para criar lote, vincular NF pela chave, listar, desvincular e encerrar o lote pela API e pelo painel. Uma NF de estoque que nunca entrou em lote tem o mesmo saldo antes e depois do deploy. Encerrar essa NF e expedir uma carga OPL não exige lote. O painel pode ser desligado de novo pela mesma flag, sem deploy de banco.

**Fase 2.** Existe decisão registrada (entra na posição ou não). Se a flag existir, NF antiga sem flag permanece na soma, medida pelo teste de caracterização. Nenhuma NF de produção foi atualizada em massa.

**Fase 3.** Operador conclui uma conferência e um picking sem usar o campo de código de barras, com o mesmo número de cliques úteis de hoje. Uma leitura válida preenche produto ou item. Uma leitura inválida mostra erro e não grava.

**Fase 4 — implementada em 03/12/2026 (seção 17).** Posição com e sem endereço devolve o mesmo saldo. Inventário cíclico continua pelos critérios antigos. Nenhum ajuste `INVENTARIO_AJUSTE` depende de endereço. Putaway não entrou.

**Fase 5.** Cada item tem o mesmo tipo de prova: o fluxo antigo correspondente roda sem preencher o campo novo.

## 12. Ordem de prioridade

Ordem por risco evitado, valor para quem já opera, e dependência. O que está no fim não é menos importante para um WMS de prateleira de mercado; é o que quebraria o que já funciona se entrasse primeiro.

| Ordem | Item | Classe | Por quê nesta posição |
| --- | --- | --- | --- |
| 1 | Fase 0 — encerrada com ressalva em 03/12/2026 (seção 13). Login dos quatro routers, teto da baixa, transferência com saldo oficial, lock e idempotência. Reabertura de NF continua sem vínculo com o ledger | A com correção pontual | a ressalva da reabertura não autoriza bloqueio por SKU |
| 2 | Fase 1 — cross-dock em cima do lote, da NF, da carga e da expedição, saldo igual. Implementada em 03/12/2026 (seção 14) | B | a estrutura já estava escrita; a entrega liga proteção, desvínculo, carga opcional, sequência opcional e o painel, sem mexer na fórmula |
| 3 | Decisão de negócio do modo direto (entra no saldo ou não) e do híbrido por NF inteira versus por quantidade | E | trava a fase 2; não é decisão de código |
| 4 | Fase 2 — marca opt-in, só se a decisão pedir mercadoria fora do estoque | B | único ponto em que a fórmula ganha um filtro, e só para registro marcado |
| 5 | Fase 3 — coletor como teclado e sugestão FEFO | B / C | aproveita código de barras, conferência e shelf-life; não dirige consumo |
| 6 | Fase 4 — endereço informativo, confirmado pelo cliente e implementado em 03/12/2026 (seção 17) | C + E | o endereço não entra no saldo; putaway continua fora |
| 7 | Adaptador de pedido, quando houver layout | E | o OPL atual não pode ser trocado no escuro |
| 8 | Onda, packing, agenda de doca, preço de cross-dock no CSV, viagem além do rascunho | C / E | um por vez, todos opt-in, em cima de carga e expedição estáveis |
| 9 | Ledger de entrada como fonte, putaway que mova quantidade, FEFO que consuma lote, NFS-e, bloqueio sem baixa | D | cada um substitui ou duplica regra que a operação já usa; só com conciliação e decisão explícita |

Prioridade prática depois da consolidação de 03/12/2026: o caminho de implementação está na seção 18. A decisão do modo direto (item 3 desta tabela) continua em aberto e não bloqueia o endereçamento. O coletor por teclado e o endereço informativo já saíram desta fila de “ainda não feito”: estão nas seções 16 e 17. O registro de aplicação dos scripts de cross-dock está na seção 14; não há segunda ordem para rodá-los só porque este parágrafo antigo pedia isso.

## 13. Fechamento controlado da Fase 0 — 03/12/2026

Revisão do código e dos testes que já estavam no repositório. Nesta data não houve alteração de código de produção, script SQL, fórmula de saldo, tela de posição nem início da Fase 1. A reabertura de NF não está resolvida.

### 13.1 Concluído e testado

| Item | Onde está | Prova executada em 03/12/2026 |
| --- | --- | --- |
| Autenticação dos quatro routers | `router.use(towerAuthAndTenant)` antes das rotas em `wms-transferencia-dono.routes.js`, `wms-reservas-opl.routes.js`, `wms-diagnostico-sku.routes.js`, `wms-auditoria-saude.routes.js`. Os outros nove routers WMS continuam com a mesma declaração | `protecao-unitaria.test.js`: os treze arquivos exigem o middleware antes da rota; pedido sem Bearer e com token inválido recebe 401 nas rotas dos quatro routers |
| Tenant da sessão | `attachTenantContext` + `tenantIdForRequest` ignoram query e header quando o usuário autenticado traz o tenant | teste unitário com `tenant-a` no usuário e `tenant-b` na query |
| Teto da baixa | `limitarQtdBaixaPorSaldo` em `wms-baixa-estoque.service.js`. Saldo zero, negativo ou inválido devolve 0. Saldo positivo continua no mínimo entre pedido, saldo do SKU e, no shelf-life, o saldo estimado positivo da linha. `previewBaixaEstoque` aplica o teto; `confirmarBaixaEstoque` grava só as linhas que o preview deixou elegíveis | teste unitário da função. Não há teste de `confirmarBaixaEstoque` no banco descartável |
| Leitura e gravação da transferência | `previewTransferencia` e `criarTransferencia` usam `saldoTravaSku`, que chama `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos` e arredonda com `Math.round`. Quantidade zero entra como zero. Quantidade negativa reduz o saldo. A fórmula oficial não ganhou filtro | 12 testes em `transferencia-banco-descartavel.test.js`: preview e gravação coincidem nos casos zero, negativo, positivo, misto e acima do saldo |
| Lock transacional | `travarSaldoSku` chama `pg_advisory_xact_lock` depois do `BEGIN` e antes de ler o saldo. O cancelamento trava o documento com `FOR UPDATE` | duas transferências concorrentes do mesmo saldo: uma 201 e uma 409; um documento só |
| Idempotência | chave opcional do cliente vira `TRANSF\|K\|{chave}\|OUT` e `\|IN`, com `ON CONFLICT DO NOTHING`. A segunda chamada devolve o mesmo documento (`repetida: true`). Sem chave, a trava da transação continua valendo e a chave interna ainda leva `Date.now()` | mesma chave não grava dois documentos |
| Cancelamento e estorno | `cancelarTransferencia` gera `TRANSFERENCIA_ESTORNO_ENTRADA` e `TRANSFERENCIA_ESTORNO_SAIDA` com chave estável `EST\|TRANSF\|{id}`. A repetição encontra o documento já `CANCELADA` e devolve 409. O movimento original não é apagado | um par original, um par inverso, saldos de origem e destino recompostos |
| Isolamento entre tenants | `assertDonosAtivos`, listagem e documentos filtram `TENANT_ID`. Dono de outro tenant não resolve | transferência cruzada devolve 400; a listagem do outro tenant fica vazia; a fórmula não soma NF de outro tenant |
| Fórmula oficial intacta | `saldoPorCdProdutoRecebimentoEncerrado` soma `qtdConvertida` das NF `ENCERRADA`, sem `qtd > 0` e sem `ENTRADA_NF`. `somaMovimentosPorCdProduto` soma `QTD` do ledger. A função oficial junta as duas | teste unitário do texto da função e da composição 10 + (−4) = 6; no banco descartável, NF aberta não entra e NF encerrada entra uma vez |
| Banco operacional | os testes descartáveis criam `atlas_wms_fase0_*`, conferem que o pool não é `atlas_cargo_prd` e apagam o banco no fim. Os unitários apontam o pool para `127.0.0.1:1` antes de carregar os módulos | 7 passaram sem banco operacional; 12 passaram no banco temporário. Nenhum script SQL foi executado |

A confirmação da baixa não relê o saldo dentro da transação nem toma o advisory lock da transferência. O teto vale para a quantidade que o preview entrega à confirmação. Duas confirmações simultâneas de saldo positivo não foram o objeto desta fase.

`permitirNegativar: true` continua podendo gravar transferência acima do saldo. É o caminho explícito que já existia. Os testes da fase recusam o caso sem essa flag.

### 13.2 Limitação conhecida e aceita temporariamente

**Reabertura de NF.** `reabrirRecebimento` exige usuário, motivo e status `ENCERRADA`, grava `DH_REABERTURA`, `SG_USER_REABERTURA` e `DS_MOTIVO_REABERTURA`, e muda o status para `REABERTA`. Não apaga `WMS_MOVIMENTO_ESTOQUE`. Não consulta saída, baixa nem transferência.

`WMS_MOVIMENTO_ESTOQUE` tem `REF_CD_CARGA`, `REF_CD_OPL_ARQUIVO` e `REF_CD_BAIXA`. Não tem `CD_NFE` nem chave da NF. Uma saída, uma baixa ou uma transferência do mesmo SKU pode ter consumido outra NF, ou saldo que não veio daquela conferência. Não dá para provar, com o que está gravado, que determinada saída consumiu a mercadoria daquela NF.

Por isso a reabertura **não** foi bloqueada pela existência de movimento posterior do mesmo SKU. Esse bloqueio impediria reabertura legítima. O comportamento atual permanece. A pendência fica aberta.

O teste do banco descartável só caracteriza o efeito na fórmula: ao marcar a NF como `REABERTA` direto no SQL, a quantidade dela sai da soma e o movimento posterior continua. Isso não é uma trava de negócio e não chama `reabrirRecebimento`.

**Tela de posição.** `listarPosicaoEstoque`, em `wms-relatorio-posicao-estoque.service.js`, soma a conferência encerrada só depois de `qtd > 0` (CTE `ag`). A fórmula oficial soma toda `qtdConvertida` numérica da NF encerrada, inclusive zero e negativa, e depois soma o ledger inteiro. A transferência usa essa fórmula completa e arredonda o total com `Math.round`, o mesmo arredondamento de exibição da tela (`roundQtdDisplay`), aplicado sobre bases diferentes.

Impacto, nesta revisão: linha de conferência negativa abaixava o saldo que a transferência aceita e não abaixava a quantidade que a posição mostrava. A seção 17 alinhou a consulta da posição. A fórmula oficial não foi alterada nesta revisão nem naquela.

### 13.3 Pendência para evolução futura

- Reabertura rastreável, como na seção 13.5. Não implementar vínculo fictício entre NF antiga e movimento já gravado.
- Alinhar a tela de posição à fórmula oficial, num pacote próprio. Não faz parte da Fase 0 nem da Fase 1.
- Conciliação somente leitura entre JSON encerrado e um futuro `ENTRADA_NF`, e só depois discutir troca da fonte. Continua classe **D** (seção 4.8).
- Os dez casos da seção 14 do diagnóstico 15 não estão, todos, na suíte `wms-fase0`. Expedição, reserva, inventário e chave de NF repetida não foram reexecutados neste fechamento. Eram comportamento já existente e não foram o diff da Fase 0.

### 13.4 O que este fechamento não fez

Neste fechamento da Fase 0 a Fase 1 ainda não tinha começado. A implementação posterior está na seção 14. Naquele instante, as fases 2 a 5 do plano não tinham começado. O que veio no mesmo dia está nas seções 15, 16, 17 e 18. Nenhuma regra de saldo de cross-dock foi ligada.

### 13.5 Recomendação técnica futura para a reabertura — não implementar agora

Duas camadas, nesta ordem, e nenhuma delas na Fase 1:

1. **Rastro da entrada, só em encerramento novo.** Gravar movimento idempotente `ENTRADA_NF` com `REF_CD_NFE` apontando para a NF que acabou de encerrar. A chave inclui o `CD_NFE`. NF antiga não recebe linha inventada. A fórmula oficial continua sendo JSON encerrado mais a soma do ledger até um relatório somente leitura bater NF a NF. Reabrir uma NF que tenha essa linha passa a lançar o estorno ligado ao mesmo `REF_CD_NFE`. O status e o estorno não podem descontar a quantidade duas vezes: enquanto a fórmula ainda ler o JSON, o estorno não entra na soma, ou a fórmula deixa de ler o JSON só da NF que já tem a linha. Uma das duas, nunca as duas ao mesmo tempo.

2. **Rastro do consumo.** Tabela de alocação, ou coluna no movimento novo, ligando a quantidade de saída, baixa ou transferência à linha `ENTRADA_NF` que ela consumiu. Só essa alocação autoriza exigir supervisor, ou recusar, a reabertura daquela NF. Movimento posterior do mesmo SKU sem ponteiro para a NF não bloqueia.

Não presumir FIFO para preencher o passado. Não criar `CD_NFE` em movimento antigo. Não usar “existe saída do SKU depois do encerramento” como regra.

### 13.6 Parecer

A Fase 0 pode ser considerada encerrada com ressalva. Não há impedimento técnico adicional nos itens que ela se propôs a proteger e que o código e a suíte confirmam: autenticação, teto da baixa, transferência consistente, lock, idempotência, estorno e isolamento. A ressalva é a reabertura de NF, aceita de propósito. A divergência da tela de posição, que neste parecer ainda estava só documentada, foi alinhada depois, na seção 17. A Fase 1 foi implementada na seção 14, sem resolver a ressalva da reabertura.

## 14. Fechamento da Fase 1 — cross-dock utilizável — 03/12/2026

O lote, o vínculo e o painel que já existiam passaram a cobrir a operação. Não houve modo direto, híbrido, baixa automática nem mudança na fórmula de saldo. A Fase 2 não começou.

### 14.1 O que passou a valer

| Item | Comportamento |
| --- | --- |
| Proteção da NF | A mesma NF não entra em dois lotes ativos com fase diferente de `ENCERRADO`. A trava é `pg_advisory_xact_lock` na transação e, quando não há duplicidade antiga, o índice único parcial `uk_wms_crossdock_nfe_lote_aberto` em `FG_OCUPA = 'S'`. O tenant é o da sessão |
| Duplicidade antiga | O script conta grupos repetidos antes de criar o índice. Se houver, o índice não nasce, as linhas ficam, e a aplicação continua recusando vínculo novo |
| Desvínculo | `PUT .../desvincular-nfes` antes de `EMBARCADO`. Em `EMBARCADO` e `ENCERRADO`, 409. A linha do vínculo ganha `DH_DESVINCULO`, `SG_USER_DESVINCULO` e `FG_OCUPA = 'N'`. A NF, a conferência, o status e o movimento não mudam. O log vai para `USUARIOLOGACAO` quando a tabela existe (`Alteração`, módulo `estoque-recebimento`) |
| Carga | `CD_CARGA` nullable, sem FK. `PUT .../carga` exige carga do mesmo tenant. Não cria carga e não chama `confirmarSaida`. Lote sem carga continua válido. Limpar o campo só zera o ponteiro |
| Sequência | `FG_EXIGIR_SEQUENCIA` nullable. `NULL` ou `N` mantém a troca livre, inclusive em lote antigo. `S` só aceita a mesma fase ou o passo seguinte: `RECEBIMENTO → SEPARACAO → PRE_EMBARQUE → EMBARCADO → ENCERRADO` |
| Painel | `#painelCrossdock` na aba Dados do recebimento, flag `WMS_REC_CROSSDOCK_UI_ENABLED = true`. Criar, filtrar, ver NF, vincular por chave ou `CD_NFE`, desvincular, fase, carga e mensagens de sucesso e erro |
| Menu | Programa `estoque-crossdock`, nome `6.3.Crossdocking`, grupo WMS. Liberado para `admin`. A tela usa Filtros, Grid, Dados e a aba Memorial, no mesmo shell do Recebimento. O texto também está em `docs/MEMORIAL_WMS_CROSSDOCK.md` |

Encerrar o lote libera a ocupação (`FG_OCUPA = 'N'`) e a NF continua listada nele. Aí ela pode entrar em outro lote aberto. Sair de `ENCERRADO` só reocupa se nenhuma NF estiver em outro lote ativo.

### 14.2 Arquivos

| Arquivo | Papel |
| --- | --- |
| `backend/scripts/adicionar_wms_crossdock_fase1_postgres.sql` | Colunas nullable, checagem da sequência e índice único só sem duplicidade. Idempotente. Sem `DROP`, sem rename, sem `DELETE` |
| `backend/scripts/wms_crossdocking_lotes_postgres.sql` | Só aponta para o script novo. O `CREATE` original permanece |
| `backend/services/wms-crossdock.service.js` | Regras. Não grava movimento, conferência, carga nem expedição |
| `backend/controllers/wms-recebimento.controller.js` | Continua com `tenantIdForRequest` e `getSgUser`. Encerrar e reabrir NF não leem cross-dock |
| `backend/routes/wms-recebimento.routes.js` | `GET .../nfes`, `PUT .../desvincular-nfes`, `PUT .../carga`, além das rotas que já existiam. Tudo depois de `towerAuthAndTenant` |
| `backend/public/modulos/estoque-recebimento/index.html` | Mesmo painel, com filtro, NF, carga e sequência |
| `backend/public/modulos/estoque-recebimento/js/script.js` | Flag ligada. Cache `?v=20261203-crossdock-f1` |
| `backend/public/modulos/estoque-crossdock/` | Tela do menu: filtros, lotes, operação e memorial, claro e escuro |
| `backend/scripts/menu_estoque_crossdock_postgres.sql` | Cria a atividade e libera só o `admin`. Idempotente |
| `docs/MEMORIAL_WMS_CROSSDOCK.md` | Memorial descritivo de como a função opera |
| `backend/test/wms-fase1/crossdock-unitaria.test.js` | Sem banco operacional |
| `backend/test/wms-fase1/crossdock-banco-descartavel.test.js` | Banco `atlas_wms_fase1_*`, criado e apagado pelo teste |

`script_db_postgres.sql` não recebeu essas colunas: as tabelas WMS não estão nesse arquivo; o caminho continua sendo `backend/scripts/`. Em 03/12/2026 os dois scripts foram aplicados em `atlas_cargo_prd`: o índice único nasceu (0 grupos duplicados) e o menu `6.3.Crossdocking` ficou no código 63, liberado para `admin`. O `5.1.Cadastros` repetido (mesmo programa) foi desativado; ficou a atividade mais antiga. Nenhum lote de teste foi gravado.

### 14.3 Prova

Em 03/12/2026:

- `node --test backend/test/wms-fase1/crossdock-unitaria.test.js backend/test/wms-fase1/crossdock-banco-descartavel.test.js` — 14 passaram (6 unitários e 8 no banco descartável).
- O teste descartável confere `current_database()` e recusa `atlas_cargo_prd`. O banco temporário é removido no fim.
- A suíte unitária da Fase 0 (`protecao-unitaria.test.js`) continuou com 7 passando.
- Na tela `http://localhost:8083/modulos/estoque-recebimento/index.html`, aba Dados, o painel aparece. Criar lote sem código mostra “Informe o código do lote crossdock.” Filtrar sem sessão mostra “Unauthorized”. Não foi criado lote nessa tela, para não gravar em `atlas_cargo_prd`.

O processo de `8083` foi reiniciado em seguida, para carregar as rotas novas. Os scripts da seção 14.2 e o do menu já foram aplicados neste `atlas_cargo_prd`.

### 14.4 O que ficou de fora

- Modo direto e híbrido. A NF encerrada no lote continua na fórmula oficial.
- Reabertura de NF. Continua como na seção 13.
- Fase `EMBARCADO` não baixa estoque e não confirma expedição.
- A marca opt-in da fase 2 do plano não foi iniciada. A Fase 3 está na seção 16. A Fase 4 está na seção 17. A fase 5 do plano (itens de contrato) não foi iniciada. O Pacote 1 de ocupação, que não é essa fase 5, está na seção 18. A classificação na posição está na seção 15.

## 15. Classificação de cross-dock na posição de estoque — 03/12/2026

A posição que já existia passa a dizer quanto da NF encerrada ainda está vinculada a um lote de cross-dock, e qual é o código desse lote. Isso não é a fase 2 do plano (marca para tirar mercadoria do saldo). Essa marca não foi criada.

### 15.1 Onde cada quantidade já era calculada

| Quantidade | Onde | O que esta entrega fez |
| --- | --- | --- |
| Saldo oficial | `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos` em `wms-opl-cobertura-estoque.service.js`: `qtdConvertida` da NF `ENCERRADA` + soma de `QTD` em `WMS_MOVIMENTO_ESTOQUE` | Nada. O texto da função não cita cross-dock |
| Entrada, saída, reserva, saldo e disponível da tela | `listarPosicaoEstoque` em `wms-relatorio-posicao-estoque.service.js`. A entrada da tela continua só com `qtd > 0`. O saldo da linha continua `entrada do SKU + movimento`. O disponível continua `saldo − reserva` | A consulta SQL dessa conta não cita cross-dock. Depois dela, uma leitura separada preenche campos novos |
| Reserva OPL | `WMS_RESERVA_ESTOQUE_OPL`, lida pela posição e por `wms-opl-reserva-picking.service.js` | Não foi alterada |
| Separação, carga e expedição | `wms-opl-reserva-picking.service.js`, `wms-carga-estoque-expedicao.service.js`, `wms-movimento-estoque.service.js` | Nenhum desses arquivos lê lote de cross-dock. Por isso a fase do lote não passou a bloquear separação nem expedição |
| Expedida | Movimento `EXPEDICAO_SAIDA` e `EXPEDICAO_ESTORNO` já gravados. A quantidade exibida é o inverso da soma desses `QTD` | Só leitura. Associar carga ao lote não entra aqui, porque isso não grava movimento |

### 15.2 Regra da classificação

Conta a `qtdConvertida` positiva da NF com `ST_RECEBIMENTO = 'ENCERRADA'`, do mesmo `TENANT_ID` e do mesmo `CD_DONO` do produto, quando o vínculo em `WMS_CROSSDOCK_LOTE_NFE` ainda não tem `DH_DESVINCULO`. Lote encerrado continua na conta: o encerramento só libera a ocupação, a NF segue listada. Desvincular tira a classificação. A mesma NF em lote encerrado e em lote aberto entra uma vez; os códigos se juntam.

A posição não tem centro de distribuição. O armazém cadastrado não entra no saldo. O isolamento desta leitura é o mesmo da posição: tenant, dono e SKU. NF de outro tenant não resolve.

Não houve coluna nova. Se a tabela de cross-dock ou `DH_DESVINCULO` não existir, a posição volta ao resultado anterior, sem a classificação.

### 15.3 O que a tela mostra

No relatório que já saía de WMS → Relatórios, aba Saldo de estoque (impressão e CSV):

- Saldo físico, reserva e disponível, com as mesmas contas.
- Cross-dock e o código do lote, só quando a quantidade vinculada é maior que zero.
- Expedida, só quando já existe movimento de expedição ou estorno.

O tema escuro da impressão segue `localStorage` (`theme`), como o painel. A folha impressa continua clara. O CSV ganhou colunas no fim: `QTD_CROSSDOCK`, `QTD_CROSSDOCK_SKU`, `CROSSDOCK_LOTES`, `QTD_EXPEDIDA_SKU`. As colunas antigas ficaram na mesma ordem.

### 15.4 Prova

Em 03/12/2026, `node --test backend/test/wms-fase2/posicao-crossdock-unitaria.test.js backend/test/wms-fase2/posicao-crossdock-banco-descartavel.test.js`: 22 linhas no relatório, todas verdes. São 8 testes sem banco operacional e 13 casos no banco descartável `atlas_wms_fase2_*` (o agrupador desses 13 também entra na conta do `node --test`). O teste confere `current_database()` e recusa `atlas_cargo_prd`. O banco temporário é removido no fim. Nenhum script foi executado no banco operacional e nenhum lote foi gravado nele.

Cobertos: NF encerrada sem lote; NF vinculada; lote encerrado com a mesma NF em outro lote aberto, quantidade uma vez; desvínculo; troca de fase; carga associada sem expedição; com reserva e sem reserva; dois donos; dois tenants; o mesmo SKU em dois lotes; saldo oficial igual antes e depois; NF aberta vinculada sem linha de posição.

### 15.5 Limitações

- A fase do lote não muda o disponível. Separação, reserva, carga e expedição não leem essa fase. Não foi inventada uma trava.
- A quantidade expedida é do SKU, pelos movimentos que já existem. O ledger não aponta a NF, então não dá para dizer que aquela saída consumiu o lote de cross-dock. A quantidade classificada pode ficar maior que o saldo físico restante. Ela não é somada ao saldo.
- A tela de posição, nesta seção, ainda ignorava `qtdConvertida` que não fosse positiva. A seção 17 alinhou essa soma à fórmula oficial.
- Não há centro de distribuição na conta do saldo. Dois donos no mesmo tenant continuam separados pelo `CD_DONO` da NF. O depósito da seção 17 é só o lugar físico.

### 15.6 Arquivos

| Arquivo | Papel |
| --- | --- |
| `backend/services/wms-posicao-crossdock.service.js` | Leitura da classificação e da expedição já registrada. Não grava |
| `backend/services/wms-relatorio-posicao-estoque.service.js` | Chama a leitura depois da consulta que já existia. CSV com colunas novas no fim |
| `backend/services/wms-relatorio-posicao-estoque-html.service.js` | Selos na posição já impressa, lote na linha de validade, tema escuro na tela |
| `backend/public/modulos/estoque-relatorios/index.html` | Texto da aba Saldo de estoque |
| `backend/public/modulos/estoque-crossdock/index.html` | Memorial da tela, alinhado ao que a posição passa a mostrar |
| `docs/MEMORIAL_WMS_CROSSDOCK.md` | A mesma frase |
| `backend/test/wms-fase2/posicao-crossdock-unitaria.test.js` | Fórmula e SQL da posição intactos; HTML e CSV |
| `backend/test/wms-fase2/posicao-crossdock-banco-descartavel.test.js` | Banco temporário |

Não entrou: recebimento, conferência, separação, reserva, carga, expedição, transferência, inventário, Atlas Pay e Torre.

## 16. Fechamento da Fase 3 — coletor por teclado e sugestão FEFO — 03/12/2026

A conferência e o picking ganharam um campo opcional de leitura. A sugestão de lote aparece no picking e não grava consumo. A impressão de etiqueta não mudou. Não houve script de banco: `CODIGO_BARRAS`, de-para e a estimativa de shelf-life já existiam.

### 16.1 O que passou a valer

| Item | Comportamento |
| --- | --- |
| Conferência | O campo «Leitura do coletor» aceita o que o coletor digita e confirma com Enter. Tab segue para o próximo campo. Enter repetido ou a mesma leitura imediata é ignorada. Leitura válida mostra descrição, SKU, unidade e quantidade disponível, e preenche o produto da linha correspondente, se ele ainda estiver vazio, ou só marca a linha se o produto já for o mesmo. Não chama salvar nem encerrar |
| Picking | A mesma leitura localiza o item do espelho pelo código ou pelo SKU já resolvido na simulação e mostra a mesma confirmação. Não altera a quantidade coletada e não chama salvar picking |
| Código | Barra única do produto do dono, neste tenant. Sem barra, vale o resolvedor que já existia: código interno, operacional e de-para. Código desconhecido ou inválido responde erro e não grava. Duas barras iguais no mesmo dono não escolhem um produto. A quantidade disponível é a da posição já calculada |
| FEFO | No picking, depois de localizar o item, lista os lotes em ordem: validade mais próxima primeiro. Cada linha mostra ordem, lote, validade e quantidade disponível. Lote vencido não entra. Lote sem validade fica depois de quem tem validade válida; se for o único saldo, aparece marcado como sem validade e não é tratado como se vencesse antes. A quantidade de cada lote não passa do estimado do shelf-life nem do disponível do SKU (saldo da posição menos reserva). Sem lote identificável, ou só com saldo vencido, a tela diz que não há sugestão FEFO confiável. Não seleciona, não reserva, não baixa e não movimenta |
| Isolamento | A leitura e a sugestão filtram tenant, dono e SKU. SKU de outro dono ou de outro tenant não entra na sugestão |

Quem não usa o campo continua com os mesmos botões de salvar conferência, encerrar NF e salvar picking.

O mesmo recurso tem tela própria no menu **WMS → 6.4.Coletor** (`estoque-coletor`), liberada para o `admin`. Filtros, grid das leituras da sessão, dados da leitura e memorial, nos modos claro e escuro. A tela chama as mesmas consultas e não grava. O atalho também está no painel de Estoque.

### 16.2 Prova

Em 03/12/2026, `node --test backend/test/wms-fase3/coletor-fefo-unitaria.test.js backend/test/wms-fase3/coletor-fefo-banco-descartavel.test.js`: 7 testes, todos verdes. São 5 sem banco operacional e 2 no banco descartável `atlas_wms_fase3_*`, criado e apagado pelo teste. O teste confere `current_database()` e recusa `atlas_cargo_prd`. A suíte unitária da Fase 0 continuou com 7 passando. Nenhum script foi executado no banco operacional.

Na tela de recebimento, Enter no coletor sem NF aberta mostra «Abra a conferência de uma NF. Nada foi gravado.» e não dispara gravação. O segundo Enter no mesmo código mostra «Leitura repetida ignorada. Nada foi gravado.». Tab não confirma a leitura. Na separação, Enter sem espelho aberto mostra «Abra um espelho de picking. Nada foi gravado.», com o mesmo bloqueio da leitura repetida. O painel no tema escuro usa fundo `#0f172a` e campo `#1e293b`. Não foi lida uma NF real nem um espelho real, para não gravar em `atlas_cargo_prd`.

O código da Fase 3 não depende de coluna nova. O item de menu depende de `backend/scripts/menu_estoque_coletor_postgres.sql`. Este fechamento registra que nenhum script foi executado no banco operacional, então a aplicação desse menu não fica marcada como feita. A seção 18 mantém o script pendente.

### 16.3 O que ficou de fora

- Câmera no celular.
- Consumo de lote no ledger, na reserva, na separação, na carga, na expedição ou na transferência.
- A fórmula oficial do saldo.
- O cross-dock já entregue.

## 17. Posição alinhada à fórmula e endereço informativo — 03/12/2026

Dois pacotes no mesmo dia. O primeiro só corrige a quantidade de entrada da posição. O segundo cadastra o lugar físico. Nenhum dos dois grava movimento nem mexe na função oficial de saldo.

### 17.1 Posição de estoque

`listarPosicaoEstoque` deixou de exigir `qtd > 0` na conferência encerrada. A entrada do SKU passa a ser toda `qtdConvertida` numérica da NF com `ST_RECEBIMENTO = 'ENCERRADA'`, inclusive zero e negativa, e o saldo da linha continua `entrada do SKU + soma de QTD em WMS_MOVIMENTO_ESTOQUE`. É a mesma base de `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos`. A tela arredonda com `Math.round`, como já fazia.

NF aberta continua de fora. Reserva continua só no disponível (`saldo − reserva`). A classificação de cross-dock continua numa leitura separada e só com quantidade positiva. O ledger, a transferência, a baixa, a separação, a carga, a expedição e o encerramento da NF não foram alterados.

### 17.2 Endereço

O armazém já cadastrado (`WMS_ARMAZEM`) continua obrigatoriamente de um dono. Soltar essa ligação mudaria o cadastro que a tela já grava. O galpão compartilhado é outra tabela, `WMS_DEPOSITO`, do tenant. O endereço (`WMS_ENDERECO`) fica nesse depósito e tem código, setor, rua, módulo, nível, posição, situação e observação. O código não se repete no mesmo depósito.

Um SKU pode ter vários endereços (`WMS_PRODUTO_ENDERECO`). Dois donos do mesmo tenant podem usar o mesmo endereço. Outro tenant não vê e não associa. Endereço ou depósito inativo não recebe associação nova; a que já existe continua visível, marcada como inativa. Excluir endereço com produto associado responde 409. A saída segura é inativar.

Não há quantidade nem lote na associação `WMS_PRODUTO_ENDERECO`. O plano citava conteúdo opcional com quantidade; gravar isso na associação seria um segundo saldo. O lote continua na NF e na contagem. O Pacote 1, posterior a este fechamento, grava quantidade em `WMS_OCUPACAO_ENDERECO`, como distribuição do saldo oficial, não como fonte. Seção 18.

### 17.3 Onde aparece

| Lugar | O que mostra |
| --- | --- |
| Menu 6.5.Endereços | Cadastro do depósito e do endereço, filtro, associação e consulta dos produtos |
| Produto, em Cadastros WMS | Campo só leitura com os endereços do SKU. O salvar do produto não envia esse campo |
| Posição de estoque | Selo e coluna `ENDERECOS` no fim do CSV. As colunas anteriores ficam na mesma ordem |
| Separação | Texto na linha do picking quando o item já tem o produto do dono resolvido |
| Inventário | Texto na contagem e na prévia do ciclo. A quantidade contada e o saldo do sistema não mudam |

Se as tabelas ainda não existirem, a posição volta ao resultado sem o selo e a API avisa para rodar o script.

### 17.4 Prova

Em 03/12/2026:

- `node --test backend/test/wms-fase4/endereco-unitaria.test.js backend/test/wms-fase2/posicao-crossdock-unitaria.test.js` — 14 passaram, sem banco operacional.
- `node --test backend/test/wms-posicao-consistencia/posicao-saldo-oficial-banco-descartavel.test.js` — 12 passaram (11 casos) no banco `atlas_wms_posicao_*`.
- `node --test backend/test/wms-fase4/endereco-banco-descartavel.test.js` — 6 passaram (5 casos) no banco `atlas_wms_fase4_*`. O script de endereço rodou duas vezes só nesse banco.

Os testes conferem `current_database()` e recusam `atlas_cargo_prd`. O banco temporário é removido no fim. Nenhum script foi executado no banco operacional.

Cobertos na posição: quantidade positiva, zero, negativa, mistura, entrada e saída no ledger, arredondamento, dois donos, dois tenants, NF aberta e encerrada, reserva e cross-dock. No endereço: cadastro, edição, inativação, código repetido, vários endereços no mesmo SKU, consulta pelos dois lados, dono errado, outro tenant e saldo igual antes e depois da associação.

### 17.5 Limitações

- A reabertura de NF continua só com motivo. O ledger ainda não aponta a NF.
- Putaway, reposição e saldo por endereço não existem neste fechamento. Tipo, capacidade e ocupação entraram depois, no Pacote 1, só no código e na suíte descartável (seção 18). Sem o script no operacional, o cadastro da seção 17 continua sem essas colunas.
- A tela cria depósito e edita endereço. Renomear um depósito já gravado fica no `PUT /api/wms/depositos/:id`; o formulário da tela não chama esse PUT.
- Na separação, o endereço só aparece na linha que já tem o produto do estoque identificado.
- O texto livre `ENDERECO` da linha de inventário, quando a planilha o preenche, não foi substituído por este cadastro.
- Sem o script no banco da operação, o menu novo não nasce e a posição não mostra endereço.

### 17.6 Arquivos

| Arquivo | Papel |
| --- | --- |
| `backend/services/wms-relatorio-posicao-estoque.service.js` | Soma a conferência numérica. O saldo continua entrada + ledger. CSV ganha `ENDERECOS` no fim |
| `backend/services/wms-endereco.service.js` | Depósito, endereço e associação. Não grava movimento |
| `backend/controllers/wms-endereco.controller.js` | Tenant da sessão. Não lê tenant do corpo |
| `backend/routes/wms-endereco.routes.js` | Rotas depois de `towerAuthAndTenant` |
| `backend/scripts/adicionar_wms_endereco_informativo_postgres.sql` | Tabelas novas, idempotente, sem `DROP` |
| `backend/scripts/menu_estoque_enderecos_postgres.sql` | Atividade `6.5.Endereços` para o `admin` |
| `backend/public/modulos/estoque-enderecos/` | Tela de cadastro, claro e escuro |
| `backend/test/wms-posicao-consistencia/` | Posição contra a fórmula oficial |
| `backend/test/wms-fase4/` | Endereço, sem banco operacional e no banco descartável |

Não entrou: fórmula oficial, ledger, recebimento, reserva, separação (a conta), carga, expedição, transferência, encerramento de inventário, cross-dock, Atlas Pay e Torre.

## 18. Estado consolidado — 03/12/2026

Esta seção é o quadro único depois das seções 13 a 17. Elas continuam valendo como histórico do que foi decidido e entregue. Onde uma frase anterior ficou no presente e o código já andou, a correção está apontada na própria seção. Esta consolidação não reexecutou suíte e não consultou `atlas_cargo_prd`.

O saldo oficial não mudou: `qtdConvertida` numérica da NF com `ST_RECEBIMENTO = 'ENCERRADA'` mais a soma de `QTD` em `WMS_MOVIMENTO_ESTOQUE`, por tenant, dono e SKU. Lote e validade da contagem, o texto `ENDERECO` da linha de inventário, o endereço informativo e a ocupação do Pacote 1 não entram nessa função.

### 18.1 O que o repositório confirma

| Módulo | Código | Teste | Banco operacional |
| --- | --- | --- | --- |
| Fase 0 — auth, teto da baixa, transferência, lock, idempotência, estorno, tenant | Implementado | `backend/test/wms-fase0/`, 7 + 12, em 03/12/2026, fora de `atlas_cargo_prd` | A suíte não grava no operacional |
| Fase 1 — cross-dock utilizável | Implementado | `backend/test/wms-fase1/`, 6 + 8, em 03/12/2026 | Registro da seção 14: os dois scripts aplicados neste `atlas_cargo_prd`. Não reconsultado aqui |
| Classificação de cross-dock na posição | Implementado | `backend/test/wms-fase2/`, 8 + 13, em 03/12/2026 | Sem script |
| Fase 3 — coletor por teclado e sugestão FEFO | Implementado. Não consome lote | `backend/test/wms-fase3/`, 5 + 2, em 03/12/2026 | `menu_estoque_coletor_postgres.sql` sem registro de aplicação |
| Posição alinhada à fórmula, inclusive zero e negativo | Implementado | `backend/test/wms-posicao-consistencia/`, 11 casos, em 03/12/2026 | Sem script |
| Fase 4 — endereço informativo | Implementado. Sem quantidade na associação | `backend/test/wms-fase4/`, 6 + 5, em 03/12/2026, script só no banco temporário | Pendente: `adicionar_wms_endereco_informativo_postgres.sql` e `menu_estoque_enderecos_postgres.sql` |
| Pacote 1 — ocupação | Implementado. Distribui o saldo; não é a fórmula | Suíte `backend/test/wms-fase5/` presente e escrita para recusar `atlas_cargo_prd`. Não reexecutada nesta consolidação | Pendente: `adicionar_wms_ocupacao_endereco_postgres.sql`, depois dos scripts da Fase 4 |
| Inventário geral, carga inicial e cíclico 3a | Implementado. Ajuste `INVENTARIO_AJUSTE` por SKU, chave `INV_AJUSTE\|I{id}\|P{produto}` | Roteiro manual da fase 1, sem registro de execução. Suíte automatizada não localizada | Scripts no repositório. Aplicação não reconfirmada |
| Fases 3b e 3b.1 a 3b.6 | Implementadas no serviço, na rota e na tela | Suíte automatizada não localizada | 3b e a transferência têm DDL. Aplicação não reconfirmada. 3b.1, 3b.3, 3b.4, 3b.5 e 3b.6 não criam tabela |
| 3b.7 — `DH_PRIMEIRO_ENCERRAMENTO` | Implementado, com fallback se a coluna não existir | Suíte automatizada não localizada | Script pendente de confirmação. Sem a coluna, o encerramento não grava a data preservada |
| Modo direto, híbrido, fase 5 do plano, pacotes 2 a 7, inventário 3c e 3d, saldo oficial por lote, putaway | Não implementados | — | — |

A reabertura de NF continua só com motivo. Isso é limitação aceita, não entrega.

A reabertura do inventário não é a reabertura da NF. `CANCELADO` volta à contagem sem ledger. `ENCERRADO` lança o ajuste inverso, com chave `INV_ESTORNO_REABERTURA|...` e `ON CONFLICT DO NOTHING`, renomeia a chave original e apaga o detalhe de lote daquele documento quando a tabela existe. O movimento antigo fica. A segunda chamada, já em contagem, responde 409.

### 18.2 Pendências técnicas

- Scripts do endereço informativo, do menu do coletor, da ocupação e de `DH_PRIMEIRO_ENCERRAMENTO` sem confirmação de aplicação em `atlas_cargo_prd`.
- Scripts de inventário e de `WMS_TRANSFERENCIA_DONO` existem. Esta consolidação não provou que já rodaram no operacional e também não provou que faltam.
- Pacote 1 sem gancho em encerrar NF, reservar, expedir, baixar, transferir ou encerrar inventário. Isso é o desenho aprovado, não um furo esquecido.
- Putaway, tarefa, unidade logística, picking dirigido, inventário por endereço e packing não têm tabela nem serviço.
- `WMS_INVENTARIO_LINHA` não tem `CD_ENDERECO`. O texto livre continua.
- A fase 2 do plano (marca para tirar cross-dock do saldo) espera resposta do cliente.
- O ledger ainda não aponta a NF de entrada. A recomendação da seção 13.5 continua sem implementação.

### 18.3 Caminho seguinte

1. Validar esta documentação. Não implementar em seguida, nesta mesma tarefa.
2. Com autorização, aplicar no operacional o endereço informativo e, depois, o Pacote 1. Validar depósito, endereço, ocupação e `sem_endereco` sem alterar a fórmula.
3. Implementar o Pacote 2 somente depois de o Pacote 1 estar aplicado e a suíte `backend/test/wms-fase5/` continuar cobrindo o teto `alocado ≤ saldo`.
4. Putaway, movimentação e coletor que confirma tarefa.
5. Picking por endereço, inventário por endereço e packing/expedição.
6. O restante: modo direto se houver decisão, calendário do cíclico, rastro `ENTRADA_NF` e os itens opt-in da fase 5 do plano.

A ocupação continua distribuição física do saldo oficial. Nenhum pacote futuro passa a somar endereço na função `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos`.
