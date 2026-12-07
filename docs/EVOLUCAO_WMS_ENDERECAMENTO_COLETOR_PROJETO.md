# Projeto técnico — endereçamento operacional e coletor completo

Data: 03/12/2026. O desenho das seções 1 e 4 a 11 continua o projeto aprovado. A consolidação do mesmo dia registra o que já saiu do papel.

Estado em 03/12/2026, conferido no código e não no banco:

- Endereço informativo: implementado e testado em banco descartável (`backend/test/wms-fase4/`). Os scripts `adicionar_wms_endereco_informativo_postgres.sql` e `menu_estoque_enderecos_postgres.sql` não têm registro de aplicação em `atlas_cargo_prd`.
- Pacote 1 de ocupação: implementado. A suíte `backend/test/wms-fase5/` recusa `atlas_cargo_prd` e aplica `adicionar_wms_ocupacao_endereco_postgres.sql` só no banco temporário. Esta consolidação não reexecutou a suíte. O script não tem registro de aplicação no operacional.
- Etiqueta de palete no Acondicionamento: `WMS_UNIDADE_LOGISTICA` guarda um código `PLT` por confirmação (`ALOCACAO` da NF). Reimprimir repete o código. Não há `WMS_TAREFA_ENDERECO`. O restante dos pacotes 2 a 7 não está implementado.

A ocupação continua distribuição do saldo oficial. Não é segundo estoque. Aplicar script em `atlas_cargo_prd` continua passo separado, com autorização.

Base conferida no repositório, não só no plano: `wms-opl-cobertura-estoque.service.js`, `wms-movimento-estoque.service.js`, `wms-endereco.service.js`, `wms-ocupacao-endereco.service.js`, `wms-coletor-codigo.service.js`, `wms-fefo-sugestao.service.js`, `wms-inventario.service.js`, `wms-transferencia-dono.service.js`, `wms-baixa-estoque.service.js`, rotas de recebimento, separação, carga e expedição, e os scripts citados na seção 2.

O diagnóstico geral do WMS permanece em `docs/EVOLUCAO_WMS_PLANO_MESTRE.md` e em `docs/auditoria/atlas-inventario/15_DIAGNOSTICO_TECNICO_WMS_PARA_IMPLEMENTACAO.md`. Aqui entra só o que o endereçamento e o coletor precisam para operar em cima do que já existe.

## 1. Decisão que trava o resto

A quantidade oficial do SKU continua sendo a função `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos`:

```text
saldo(tenant, dono, produto) =
  soma de qtdConvertida da CONFERENCIA_JSON
  das NF-e com ST_RECEBIMENTO = 'ENCERRADA'
  + soma de QTD em WMS_MOVIMENTO_ESTOQUE
```

A entrada oficial nasce no encerramento da NF. O ledger continua append-only e sem lote, validade ou endereço. Reserva OPL continua em `WMS_RESERVA_ESTOQUE_OPL` e só reduz o disponível (`saldo − reserva`).

A localização física é uma **distribuição** dessa quantidade. A parte ainda sem endereço é calculada, não gravada:

```text
alocado     = soma das quantidades em WMS_OCUPACAO_ENDERECO do mesmo tenant, dono e produto
sem_endereco = saldo_oficial − alocado
```

Regras da distribuição:

1. `alocado` não passa do saldo oficial no momento da gravação (tolerância `1e-6`).
2. Movimentar entre endereços tira de um e põe no outro. A soma do SKU não muda e `WMS_MOVIMENTO_ESTOQUE` não recebe linha.
3. `WMS_PRODUTO_ENDERECO` continua o cadastro de onde o SKU pode ficar. Não ganha quantidade nem lote. `recusarCampoDeSaldo` permanece nessa API.
4. Encerrar NF, reservar, salvar picking, confirmar saída, baixar, transferir dono e encerrar inventário continuam válidos sem endereço. Quem não usa o coletor opera como hoje.
5. Quando o saldo oficial cai abaixo do alocado e o operador não indicou o endereço, a posição mostra a divergência. A saída oficial não é desfeita e nenhuma ocupação é apagada por adivinhação.
6. Nova alocação é recusada enquanto `sem_endereco` for negativo.

`WMS_INVENTARIO_SALDO_LOTE` e o rateio de `aplicarSaldoEstimadoPorLote` continuam sendo detalhe e estimativa. Nenhum dos dois vira saldo oficial nem ocupação.

## 2. O que o código já faz

### 2.1 Saldo e movimentos que mudam o dono ou a quantidade

| Fato | Onde |
| --- | --- |
| Fórmula oficial | `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos` em `backend/services/wms-opl-cobertura-estoque.service.js` |
| Entrada | `WMS_NFE_ENTRADA.CONFERENCIA_JSON`, só com `ST_RECEBIMENTO = 'ENCERRADA'`. Encerrar não insere ledger |
| Saída de carga | `EXPEDICAO_SAIDA` (QTD negativa) e `EXPEDICAO_ESTORNO`, chave única `(TENANT_ID, IDEMPOTENCY_KEY)`, em `wms-movimento-estoque.service.js` |
| Baixa e estorno | `wms-baixa-estoque.service.js`, tipo do motivo, `REF_CD_BAIXA` |
| Troca de dono | `TRANSFERENCIA_SAIDA` e `TRANSFERENCIA_ENTRADA` no mesmo documento, em `wms-transferencia-dono.service.js` |
| Ajuste de contagem | `INVENTARIO_AJUSTE` por SKU, chave `INV_AJUSTE\|I{id}\|P{produto}`, `ON CONFLICT DO NOTHING` |
| Reserva | `WMS_RESERVA_ESTOQUE_OPL`. Conflito `RESERVA_CONFLITO`. Sem `FOR UPDATE` no saldo |
| Posição da tela | `listarPosicaoEstoque`: entrada do SKU + ledger. Disponível = saldo − reserva. Coluna `ENDERECOS` no fim do CSV |

O ledger não tem lote, validade, endereço nem NF de origem. Reabrir a NF tira a quantidade da soma porque o status deixa de ser `ENCERRADA`. Não há linha de estorno.

### 2.2 Lugar físico que já existe e não guarda mercadoria

| Objeto | Papel hoje |
| --- | --- |
| `WMS_ARMAZEM`, `WMS_AREA`, `WMS_DOCA` | Cadastro por dono. Área é código e nome. Doca tem `FG_RECEBE` e `FG_EXPEDE`. Nenhuma entra no saldo |
| `WMS_DEPOSITO` | Galpão do tenant. Código único por tenant. `FGACTIVE` |
| `WMS_ENDERECO` | Código, setor, rua, módulo, nível, posição, observação, ativo. Código único no depósito. O script do endereço informativo não cria tipo, capacidade nem situação. O script do Pacote 1 acrescenta essas colunas, ainda sem registro de aplicação em `atlas_cargo_prd` |
| `WMS_PRODUTO_ENDERECO` | Vários endereços por SKU. Dois donos do mesmo tenant podem usar o mesmo endereço porque o dono está no produto. Sem quantidade e sem lote |
| `WMS_INVENTARIO_LINHA.ENDERECO` | Texto livre de até 120 caracteres. O encerramento agrega por `CD_PRODUTO` |

API já autenticada com `towerAuthAndTenant` em `backend/routes/wms-endereco.routes.js`: depósitos, endereços, mapa, produtos do endereço e associação. A tela é **WMS → 6.5.Endereços** (`estoque-enderecos`). O produto em Cadastros WMS mostra o rótulo em leitura. A separação e o inventário mostram o mesmo texto quando o SKU já está resolvido. O formulário cria depósito e edita endereço; renomear depósito já gravado fica no `PUT /api/wms/depositos/:id`, que a tela não chama.

O script `backend/scripts/adicionar_wms_endereco_informativo_postgres.sql` é idempotente e não faz `DROP`. O teste da Fase 4 recusa `atlas_cargo_prd`. O da ocupação é `backend/scripts/adicionar_wms_ocupacao_endereco_postgres.sql`, também idempotente e também sem registro de aplicação no operacional. Sem o primeiro, o segundo não tem as tabelas de depósito e endereço.

### 2.3 Coletor e FEFO que já existem

| Peça | Comportamento conferido |
| --- | --- |
| `GET /api/wms/recebimento/coletor-codigo` | Resolve barra única do produto do dono; sem barra, usa código interno, operacional e de-para. Ambíguo responde 409. Não grava |
| `GET /api/wms/separacao/opl/coletor-codigo` | A mesma leitura |
| `GET /api/wms/separacao/opl/sugestao-fefo` | `montarSugestaoFefo` ordena validade mais próxima, deixa lote sem validade por último, exclui vencido e limita a quantidade ao disponível do SKU e ao estimado do shelf-life. Não seleciona, não reserva e não baixa |
| Telas | Campo opcional na conferência e no picking. Enter confirma a leitura, Tab segue, leitura repetida imediata é ignorada. Menu **6.4.Coletor** (`estoque-coletor`) lista a sessão e não grava |
| Impressão | CODE128 com JsBarcode na conferência e nas etiquetas de saldo. `CODIGO_BARRAS` em `WMS_PRODUTO_DONO` (até 32 caracteres) |
| Câmera | Não há `BarcodeDetector` nem `getUserMedia` de vídeo nos módulos de estoque. O HTML do coletor não declara `viewport` |

A confirmação da leitura preenche ou destaca a linha. Salvar conferência, encerrar NF e salvar picking continuam nos botões que já existiam.

### 2.4 Identidade de produto, lote e embalagem

- `WMS_PRODUTO_DONO`: unidade, barra, `FG_CONTROLA_LOTE`, `FG_CONTROLA_VALIDADE`, peso e `TIPO_ARMAZENAGEM`.
- Conferência (`validarItemConferenciaProduto`): com quantidade recebida maior que zero, lote e validade são obrigatórios quando a flag do produto pede. O item guarda `cdProduto`, `qtdConvertida`, `lote` e `validade` no JSON.
- `WMS_PRODUTO_OPERACIONAL`: código operacional do OL, código de estoque e `FATOR_CONVERSAO`. A movimentação continua no `CD_PRODUTO`. Não há árvore UN → CX → PAL com saldo em cada nível.
- `WMS_INVENTARIO_SALDO_LOTE`: quantidade contada por produto, lote e validade no último inventário que tocou o SKU. O comentário do script diz que o saldo do SKU continua no ledger.
- Não há SSCC, palete, volume de expedição nem estação de packing. Peso de produto alimenta o resumo da carga. Divergência de embalagem NF × OPL já existe na validação da carga.

### 2.5 Isolamento

As rotas de recebimento, separação, endereço, carga, expedição, inventário, baixa e transferência usam `towerAuthAndTenant`. O tenant da sessão é a chave. O corpo não escolhe tenant. Dono é filtro da operação. Outro tenant não resolve produto, endereço nem NF.

## 3. O que falta para a operação de armazém

O endereço informativo e o Pacote 1 já estão no código. A operação ainda não os tem, porque os scripts não foram aplicados em `atlas_cargo_prd`. O restante da tabela continua por fazer.

| Capacidade | Situação |
| --- | --- |
| Tipo de endereço e capacidade | No código do Pacote 1 e no script dele. Ausente no operacional enquanto esse script, e o do endereço informativo, não forem aplicados |
| Ocupação real (produto, dono, lote, quantidade no endereço) | Implementada no Pacote 1 como distribuição do saldo oficial. A suíte está em `backend/test/wms-fase5/`. Sem o script no operacional, a API responde que a estrutura ainda não está no banco |
| Putaway, movimentação e reposição | Ausentes. São os pacotes 3 e 5 |
| Picking que obriga o endereço e confirma a quantidade lida | O texto do endereço aparece; a leitura não altera a quantidade coletada |
| Inventário cujo alvo é o endereço | O ciclo escolhe SKU (`ABC`, `VENCIMENTO`, `MAIS_ANTIGOS`, `MAIS_MOVIMENTADOS`, `ALEATORIO`, `CONSERVACAO`) |
| Coletor de uma mão, câmera e tarefa com operador | A tela é de desktop e só consulta |
| Palete, caixa e volume com código próprio | Ausente |
| Histórico de quem moveu o quê entre posições | O Pacote 1 grava `ALOCACAO` e `RETIRADA` em `WMS_MOVIMENTO_ENDERECO`, só depois do script. Movimentação de um endereço para outro continua no Pacote 3 e não foi implementada. O ledger oficial não serve para isso |
| Conciliação endereço × saldo | A conta `sem_endereco = saldo oficial − alocado` está no Pacote 1. No operacional ela só passa a existir depois do script. Putaway automático no encerramento da NF continua fora |

## 4. Arquitetura

Continua o monólito Express, SQL no Postgres e telas em `backend/public/modulos`. Sem segundo WMS, sem app nativo e sem livro paralelo como fonte oficial.

```text
Saldo oficial (intocado)
  CONFERENCIA_JSON encerrada + WMS_MOVIMENTO_ESTOQUE
        │
        │  sem_endereco = saldo − alocado   (calculado)
        ▼
Distribuição física (nova, aditiva)
  WMS_OCUPACAO_ENDERECO
  WMS_MOVIMENTO_ENDERECO     (histórico; soma zero quando só muda de lugar)
  WMS_UNIDADE_LOGISTICA      (rótulo da quantidade já alocada)
  WMS_TAREFA_ENDERECO        (confirmação, idempotência, operador)

Cadastro que já existe e permanece
  WMS_DEPOSITO → WMS_ENDERECO → WMS_PRODUTO_ENDERECO
  WMS_ARMAZEM / WMS_AREA / WMS_DOCA   (continuam por dono e fora do saldo)
```

Serviço do Pacote 1, já no repositório: `backend/services/wms-ocupacao-endereco.service.js`. Ele é o único que grava ocupação e movimento de endereço. Sem o script no banco, a gravação responde que a estrutura ainda não existe. Os serviços atuais de saldo não passam a ler ocupação para decidir se podem encerrar, reservar ou expedir.

Gancho posterior, e só nos pacotes 5 e 7: depois que a gravação oficial já commitou com sucesso, uma chamada opcional reduz a ocupação quando a tarefa trouxe o endereço. Se a chamada falhar, o saldo oficial permanece e a divergência fica visível. O gancho não entra no `BEGIN` de `confirmarSaida`, da baixa, da transferência nem do encerramento de inventário no primeiro pacote.

Concorrência da ocupação: `pg_advisory_xact_lock` por `tenant + dono + produto` dentro da transação que altera ocupação. Isso não muda a corrida já conhecida da reserva OPL, que continua sem `FOR UPDATE` no saldo.

Idempotência: `WMS_MOVIMENTO_ENDERECO` repete a chave única `(TENANT_ID, IDEMPOTENCY_KEY)` do ledger. A mesma confirmação devolve o movimento já gravado.

Tenant: o controller novo usa `tenantIdForRequest`. `CD_DONO` vem do produto ou do filtro, e a ocupação grava os dois. Endereço de outro tenant não resolve. Produto de outro dono não entra no endereço operado.

## 5. Modelo de dados

Tudo aditivo, script idempotente em `backend/scripts/`, sem `DROP` e sem `NOT NULL` em documento antigo. Na implementação, o script entra no mesmo envio do código, `script_db_postgres.sql` acompanha a estrutura nova, e o dump de `atlas_cargo_prd` só é gerado quando houver autorização para aplicar neste banco. Nesta etapa nenhum script é criado.

### 5.1 Evolução de `WMS_ENDERECO`

Colunas novas, todas opcionais. Linha já gravada permanece válida com tipo nulo.

| Coluna | Uso |
| --- | --- |
| `TP_ENDERECO` | `RECEBIMENTO`, `ARMAZENAGEM`, `PICKING`, `PULMAO`, `STAGING`, `EXPEDICAO`, `CROSSDOCK`, `AVARIA`, `BLOQUEIO`. Nulo = ainda não classificado |
| `SITUACAO` | `LIVRE`, `OCUPADO`, `BLOQUEADO`, `INVENTARIO`. Nulo trata como `LIVRE` na leitura. `FGACTIVE = 'N'` continua impedindo associação nova |
| `QTD_CAPACIDADE` | Capacidade na unidade de estoque do SKU quando o endereço é monoproducto. Nulo = sem teto |
| `PESO_MAX_KG` | Teto opcional |
| `VOLUME_MAX_M3` | Teto opcional |
| `FG_MONOPRODUTO` | Um segundo produto na mesma posição só entra com autorização. `S`, `N` ou vazio não dispensam essa autorização |
| `FG_MONOLOTE` | `S` recusa um segundo lote do mesmo produto |
| `CODIGO_BARRAS` | Se vazio, a leitura do endereço usa `CODIGO` |

Ocupação e disponibilidade são calculadas: soma da ocupação, percentual sobre `QTD_CAPACIDADE` quando ela existe, e `LIVRE` quando a soma é zero e a situação não é `BLOQUEADO` nem `INVENTARIO`. Não há coluna de saldo do endereço.

`WMS_DEPOSITO` não muda de chave. `WMS_ARMAZEM` continua com `CD_DONO` obrigatório. `WMS_AREA` não vira corredor.

### 5.2 `WMS_OCUPACAO_ENDERECO`

Uma linha é a quantidade daquele produto, daquele dono, naquele endereço, naquele lote e naquela validade.

| Coluna | Papel |
| --- | --- |
| `CD_OCUPACAO` | Identificador |
| `TENANT_ID`, `CD_DONO`, `CD_PRODUTO`, `CD_ENDERECO` | Isolamento e lugar |
| `LOTE`, `VALIDADE` | Vazios quando o produto não controla ou quando a mercadoria antiga ainda não foi identificada |
| `QTD` | Unidade de estoque, a mesma de `qtdConvertida`. `QTD > 0` |
| `CD_UNIDADE` | Opcional, preenchido quando a quantidade está num palete ou volume |
| `DH_ATUALIZACAO`, `SG_USER` | Última confirmação |

Índice único: tenant, endereço, produto, lote normalizado, validade normalizada, unidade normalizada (nulo vira sentinela, no mesmo estilo de `WMS_INVENTARIO_SALDO_LOTE`).

Esta tabela não é consultada por `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos`.

### 5.3 `WMS_MOVIMENTO_ENDERECO`

Histórico append-only. Cada confirmação grava uma ou duas linhas.

| `TP_MOVIMENTO` | Efeito |
| --- | --- |
| `ALOCACAO` | Sobe a ocupação. Só cabe em `sem_endereco` |
| `RETIRADA` | Desce a ocupação. Acompanha uma saída oficial já gravada, ou um estorno de alocação |
| `TRANSFERENCIA` | Par: retirada na origem e alocação no destino, mesma chave de tarefa. Soma do SKU inalterada |
| `AJUSTE_ENDERECO` | Diferença de contagem no endereço. O ledger do SKU só recebe a diferença que o inventário oficial já sabe calcular |

Colunas de rastro: `CD_ENDERECO`, `CD_ENDERECO_DESTINO`, `CD_DONO`, `CD_PRODUTO`, `LOTE`, `VALIDADE`, `QTD` (sempre positiva; o tipo diz o sentido), `REF_CD_TAREFA`, `REF_CD_NFE`, `REF_CD_OPL_ARQUIVO`, `REF_CD_CARGA`, `REF_CD_INVENTARIO`, `REF_CD_BAIXA`, `REF_CD_TRANSFERENCIA`, `IDEMPOTENCY_KEY`, `SG_USER`, `DH_REGISTRO`.

### 5.4 `WMS_UNIDADE_LOGISTICA`

Rótulo de uma quantidade que já entra na ocupação. A quantidade da unidade não é somada de novo.

| Coluna | Papel |
| --- | --- |
| `TP_UNIDADE` | `CAIXA`, `PALETE`, `VOLUME` |
| `CODIGO` | Barra ou SSCC, único no tenant |
| `CD_DONO`, `CD_PRODUTO`, `LOTE`, `VALIDADE` | Conteúdo |
| `QTD` | Na unidade de estoque |
| `CD_ENDERECO` | Onde está, quando já foi armazenada |
| `CD_UNIDADE_PAI` | Caixa dentro do palete |
| `ST_UNIDADE` | `ABERTA`, `ARMAZENADA`, `EM_SEPARACAO`, `EXPEDIDA`, `CANCELADA` |
| `REF_CD_CARGA` | Volume de expedição, opcional |

Palete `ARMAZENADA` exige uma ocupação com o mesmo `CD_UNIDADE` e a mesma `QTD`. Cancelar ou expedir a unidade baixa essa ocupação pela tarefa, não por um saldo próprio.

Unidade solta (cada peça) não ganha registro. Ela é a ocupação sem `CD_UNIDADE`. O fator de `WMS_PRODUTO_OPERACIONAL` converte a leitura de uma caixa operacional para a quantidade de estoque no momento da confirmação.

### 5.5 `WMS_TAREFA_ENDERECO`

| Coluna | Papel |
| --- | --- |
| `TP_TAREFA` | `PUTAWAY`, `MOVIMENTACAO`, `REPOSICAO`, `PICKING`, `INVENTARIO`, `CONFERENCIA_EXPEDICAO`, `PACKING` |
| `ST_TAREFA` | `ABERTA`, `EM_EXECUCAO`, `CONFIRMADA`, `CANCELADA`, `ESTORNADA` |
| Origem e destino | `CD_ENDERECO_ORIGEM`, `CD_ENDERECO_DESTINO` |
| Conteúdo | dono, produto, lote, validade, quantidade pedida, quantidade confirmada, `CD_UNIDADE` |
| Vínculo | NF, espelho OPL, linha de picking, carga, inventário ou baixa, todos opcionais |
| `IDEMPOTENCY_KEY`, `SG_USER`, `DH_ABERTURA`, `DH_CONFIRMACAO` | Confirmação e estorno |

Cancelar uma tarefa `ABERTA` não grava movimento. Estornar uma `CONFIRMADA` grava o movimento inverso com outra chave e devolve a quantidade para o endereço de origem, se o saldo oficial ainda comportar.

### 5.6 Inventário

`WMS_INVENTARIO_LINHA` ganha `CD_ENDERECO` opcional. A coluna texto `ENDERECO` permanece para a planilha antiga. O encerramento oficial continua agregando `INVENTARIO_AJUSTE` por SKU. A ocupação só muda se a linha tiver `CD_ENDERECO` e a tarefa de inventário for confirmada.

## 6. Como a localização acompanha o saldo

| Situação | Saldo oficial | Ocupação |
| --- | --- | --- |
| Estoque anterior à implantação | Já está na fórmula. Permanece | `alocado = 0`. Tudo fica em `sem_endereco`. Não há backfill obrigatório |
| NF conferida e ainda aberta | Fora da fórmula | Sem alocação. O coletor pode identificar produto e lote na tela atual |
| NF encerrada depois da implantação | Entra na fórmula, como hoje | `sem_endereco` sobe sozinho. O putaway aloca a partir desse resto. Encerrar a NF não cria ocupação |
| Mercadoria sem endereço | Continua no saldo | Permanece em `sem_endereco`. Separação, reserva e expedição seguem |
| Putaway e movimentação física | Inalterado | `ALOCACAO` / `TRANSFERENCIA`. Soma do SKU igual |
| Transferência entre donos | `TRANSFERENCIA_SAIDA` e `TRANSFERENCIA_ENTRADA`, como hoje | A origem, se estava alocada, perde a quantidade na tarefa. O destino nasce em `sem_endereco` do dono novo até um putaway. Sem tarefa, a divergência aparece no dono de origem se a ocupação ficou maior que o saldo novo |
| Reserva e picking salvo na tela | Reserva sobe. Saldo físico não muda | Não muda, até a confirmação por endereço do pacote 5 |
| Confirmação de separação no coletor | Saldo físico não muda | Quantidade sai do endereço de armazenagem ou picking e entra num endereço `STAGING` ou `EXPEDICAO` |
| Expedição confirmada | `EXPEDICAO_SAIDA`, como hoje | Com tarefa de conferência: `RETIRADA` no staging, chave da carga. Sem tarefa: saldo cai, ocupação fica, e a posição mostra divergência se `alocado` passar do saldo |
| Estorno de expedição ou de baixa | Movimento positivo já existente | `sem_endereco` sobe. A volta para um endereço é uma alocação nova, com leitura |
| Reabertura de NF | A NF sai da soma | Se o putaway daquela NF já alocou, a ocupação pode ficar acima do saldo. A retirada usa a chave da tarefa de putaway. Sem ela, fica a divergência, e alocação nova daquele SKU espera a regularização |
| Inventário | Só a diferença do SKU vira `INVENTARIO_AJUSTE` | A diferença por endereço vira `AJUSTE_ENDERECO`. A soma das contagens endereçadas mais o que permanecer sem endereço tem de fechar com a quantidade contada do SKU |
| Lote e validade | Ledger segue sem lote. A estimativa FEFO segue sendo estimativa | A ocupação guarda o lote lido ou contado. Onde não há ocupação, a sugestão atual continua e a tela diz que é estimativa |
| Dois operadores | A reserva OPL mantém a corrida já conhecida | A ocupação serializa o SKU com trava de transação. A segunda confirmação da mesma chave devolve a primeira. A segunda alocação que estouraria `sem_endereco` responde 409 |

A posição de estoque ganha, no fim do CSV e num selo, `QTD_ENDERECADA`, `QTD_SEM_ENDERECO` e `DIVERGENCIA_ENDERECAMENTO`. As colunas atuais ficam na mesma ordem. `QTD_SEM_ENDERECO` negativo é a divergência. Esses campos não entram na soma do saldo.

## 7. Coletor

A tela `estoque-coletor` passa a ser a operação de mão. As telas largas de recebimento, separação, inventário e expedição permanecem. O coletor chama os mesmos serviços e, a partir do pacote 3, os endpoints de confirmação.

Leitura, em qualquer modo:

1. Leitor físico continua sendo teclado: o campo recebe o código e Enter confirma. Tab não confirma. A mesma leitura imediata não grava de novo.
2. Câmera usa `BarcodeDetector` quando o navegador oferece, com `getUserMedia` só de vídeo. Sem a API, o campo manual segue.
3. O código resolvido pode ser barra do produto, código interno, operacional, de-para, código do endereço ou código da unidade logística.
4. A resposta mostra descrição, SKU, unidade, dono, lote quando houver, endereço quando houver e quantidade disponível já calculada. Isso ainda não grava.
5. A gravação é um segundo passo: quantidade, endereço e botão confirmar, com `IDEMPOTENCY_KEY` gerada na abertura da tarefa.
6. Cada confirmação fica na tarefa com `SG_USER` e hora.

A sugestão FEFO atual permanece em `montarSugestaoFefo`. Quando o SKU tem ocupação com validade, a lista do picking passa a ordenar essa ocupação (validade mais próxima, lote sem validade depois, vencido de fora). Quando a ocupação não cobre a quantidade pedida, o restante usa a sugestão estimada e a tela marca as duas origens. Confirmar um lote estimado não transforma a estimativa em saldo por lote: só a quantidade lida e endereçada entra na ocupação.

O layout da tela de coletor: `viewport`, alvo grande, uma tarefa por vez, fundo de painel no escuro `#0f172a` e texto `#e2e8f0`, no padrão dos módulos atuais.

## 8. Fluxos

Em todos, o isolamento é tenant da sessão e dono do documento. Cancelar tarefa aberta não gera movimento. Estornar tarefa confirmada gera o movimento inverso se `sem_endereco` e a ocupação de origem ainda comportarem.

### 8.1 Recebimento → conferência → endereço → armazenagem

| | |
| --- | --- |
| Tela | Conferência que já existe, para digitar e encerrar. Coletor, modo recebimento e depois putaway |
| API existente | Importar e encerrar a NF; `GET /api/wms/recebimento/coletor-codigo` |
| API nova | `POST /api/wms/tarefas-endereco` tipo `PUTAWAY`; `POST .../confirmar` |
| Serviço | Recebimento atual. Putaway em `wms-ocupacao-endereco.service.js` |
| Tabelas | `WMS_NFE_ENTRADA`, `WMS_ENDERECO`, `WMS_OCUPACAO_ENDERECO`, `WMS_MOVIMENTO_ENDERECO`, `WMS_TAREFA_ENDERECO` |
| Validação | NF encerrada deste tenant e dono. Produto da conferência. Lote e validade quando o produto pede. Endereço ativo, tipo `ARMAZENAGEM`, `PULMAO` ou `PICKING`. Quantidade ≤ `sem_endereco` e ≤ capacidade quando houver. Endereço monoproducto ou monolote respeitado |
| Saldo oficial | Sobe no encerramento, como hoje. O putaway não cria `WMS_MOVIMENTO_ESTOQUE` |
| Teste | Encerrar NF sem putaway deixa a posição igual e `sem_endereco` igual ao saldo. Putaway acima do saldo responde 409 e não grava. Repetir a chave não dobra a quantidade |

### 8.2 Consulta da posição física

| | |
| --- | --- |
| Tela | Coletor, modo consulta. Posição de estoque já existente, com o selo novo |
| API existente | `GET /api/wms/enderecos/mapa`, `GET /api/wms/enderecos/produto/:cdProduto`, posição de estoque |
| API nova | `GET /api/wms/enderecos/:id/ocupacao` e `GET /api/wms/ocupacao?cdDono=&cdProduto=` |
| Serviço | `wms-endereco.service.js` para o cadastro. Ocupação no serviço novo. Posição continua em `wms-relatorio-posicao-estoque.service.js`, que só anexa os três campos |
| Tabelas | Ocupação, endereço, produto. Leitura da fórmula oficial para calcular `sem_endereco` |
| Validação | Endereço e produto do tenant. Dono do produto |
| Saldo oficial | Nenhum |
| Teste | SKU sem ocupação mostra a quantidade inteira sem endereço. Associação cadastral antiga continua no rótulo `ENDERECOS` |

### 8.3 Reposição de picking

| | |
| --- | --- |
| Tela | Coletor, modo reposição |
| API | Tarefa `REPOSICAO` e confirmar |
| Serviço | `wms-ocupacao-endereco.service.js`. A sugestão de lote usa a ocupação; na falta, `montarSugestaoFefo` marcado como estimativa |
| Tabelas | Ocupação e movimento de endereço. Endereço origem `PULMAO` ou `ARMAZENAGEM`. Destino `PICKING` |
| Validação | Os dois endereços ativos. Quantidade ≤ ocupação da origem. Destino respeita capacidade, monoproducto e monolote. Produto associado em `WMS_PRODUTO_ENDERECO` quando já houver associação; sem associação, a reposição pode gravar a associação cadastral junto, porque o destino passou a ser um lugar real daquele SKU |
| Saldo oficial | Nenhum. É `TRANSFERENCIA` de endereço |
| Teste | Soma do SKU nos endereços igual antes e depois. Ledger com a mesma contagem de linhas |

### 8.4 Separação OPL → endereço → leitura → confirmação

| | |
| --- | --- |
| Tela | Separação OPL como está, para quem digita. Coletor, modo picking, para quem lê |
| API existente | `PUT /api/wms/separacao/opl/importacoes/:cdOplArquivo/picking`, `POST .../aplicar-reservas`, coletor-código e sugestão FEFO |
| API nova | Tarefa `PICKING` ligada a `CD_OPL_ARQUIVO` e ao item. Confirmar |
| Serviço | Reserva atual em `wms-opl-reserva-picking.service.js`. Direção de endereço no serviço novo |
| Tabelas | `WMS_RESERVA_ESTOQUE_OPL`, `WMS_OPL_*`, ocupação, tarefa |
| Validação | Item do espelho daquele dono. Código lido é o produto do item. Endereço lido é o sugerido ou outro endereço com ocupação do mesmo produto, lote e dono. Quantidade confirmada ≤ ocupação do endereço e ≤ quantidade ainda não confirmada do item. Não confirma sozinha a reserva |
| Saldo oficial | Nenhum. A quantidade muda de endereço de armazenagem ou picking para `STAGING` ou `EXPEDICAO`. A reserva OPL continua a trava do disponível |
| Cancelamento | Estorno devolve ao endereço de origem e não reabre o espelho sozinho. Reabrir picking continua o fluxo atual |
| Teste | Salvar picking sem coletor reserva como hoje e não cria ocupação. Confirmar a mesma chave duas vezes não tira a quantidade duas vezes. Outro tenant não vê o espelho |

### 8.5 Movimentação

| | |
| --- | --- |
| Tela | Coletor, modo movimentação. A tela 6.5 continua o cadastro |
| API | Tarefa `MOVIMENTACAO` |
| Serviço | `wms-ocupacao-endereco.service.js` |
| Validação | Origem com ocupação suficiente. Destino ativo e do mesmo depósito, salvo tarefa explícita entre depósitos do mesmo tenant. Destino `BLOQUEADO` ou `INVENTARIO` recusa. Troca de dono não é este fluxo: continua em Transferências |
| Saldo oficial | Nenhum |
| Teste | Origem e destino de depósitos de outro tenant respondem 404. Quantidade parcial deixa o resto na origem |

### 8.6 Inventário por endereço

| | |
| --- | --- |
| Tela | Inventário atual, para planilha e encerramento. Coletor, modo inventário, uma posição por vez |
| API existente | `POST /api/wms/inventario/ciclico`, linhas, `POST .../encerrar` |
| API nova | Tarefa `INVENTARIO` com `CD_ENDERECO`. A linha do inventário recebe `CD_ENDERECO` opcional |
| Serviço | `wms-inventario.service.js` para o documento e o `INVENTARIO_AJUSTE`. Ocupação no serviço novo, chamada depois do encerramento oficial bem-sucedido, só para linhas com endereço |
| Tabelas | `WMS_INVENTARIO`, `WMS_INVENTARIO_LINHA`, `WMS_INVENTARIO_SALDO_LOTE`, ocupação |
| Validação | Endereço do tenant. Contagem cega: o coletor não mostra a quantidade do sistema antes de gravar a contada. A soma das linhas do SKU fecha com o ajuste oficial. Política `MANTER` / `ZERAR` do inventário geral não passa a zerar endereço que a planilha não citou |
| Saldo oficial | Só o que o encerramento já grava por SKU |
| Teste | Planilha antiga sem `CD_ENDERECO` encerra e não mexe na ocupação. Contagem igual ao sistema gera ajuste oficial zero e alinha a ocupação daquele endereço. Inventário cíclico continua `MANTER` para o resto do dono |

### 8.7 Expedição e conferência final

| | |
| --- | --- |
| Tela | Expedição atual, para confirmar a saída. Coletor, modos conferência e packing |
| API existente | `POST /api/wms/expedicao/cargas/:cdCarga/confirmar-saida`, reabrir, sincronizar ledger |
| API nova | Tarefa `CONFERENCIA_EXPEDICAO` e `PACKING`. Volume em `WMS_UNIDADE_LOGISTICA` com `REF_CD_CARGA` |
| Serviço | `wms-carga-estoque-expedicao.service.js` e `wms-movimento-estoque.service.js` seguem donos da saída. A retirada de endereço é chamada depois da confirmação oficial, com a chave da carga |
| Validação | Carga do tenant. Leitura do produto ou do volume confere com o que a carga já validou. Volume é opcional: `confirmarSaida` sem volume continua válida. Packing não bloqueia a saída de quem não embala |
| Saldo oficial | Continua a `EXPEDICAO_SAIDA` idempotente. A retirada de endereço não cria outra saída |
| Estorno | Reabrir expedição continua o estorno oficial. A ocupação retirada volta para `sem_endereco`. Recolocar no endereço é alocação |
| Teste | Confirmar saída sem coletor gera o mesmo movimento de hoje e não exige endereço. Segunda confirmação da carga não duplica ledger nem retirada. Volume cancelado não devolve saldo |

## 9. Pacotes

Cada pacote é independente do seguinte. O script SQL nasce no pacote, idempotente, e só roda em banco descartável nos testes. Aplicar em `atlas_cargo_prd` é passo separado, com autorização.

Ordem abaixo é a da dependência técnica. Putaway de quantidade solta não espera palete. Palete e volume entram antes do packing. O coletor de confirmação espera a tarefa. Picking dirigido espera ocupação real. Por isso o coletor completo fica depois do putaway, e não antes.

### Pacote 1 — Modelo e conciliação

Escopo: tipo e capacidade do endereço, ocupação, movimento de endereço, cálculo de `sem_endereco` e selo na posição. Sem coletor de gravação, sem putaway de tela e sem gancho em encerrar, reservar ou expedir.

Arquivos: `wms-endereco.service.js` (colunas novas no cadastro; a recusa de quantidade na associação permanece), serviço e controller novos, rota nova depois de `towerAuthAndTenant`, `wms-relatorio-posicao-estoque.service.js` só para anexar campos no fim, HTML de posição, tela 6.5 para tipo e capacidade, script `backend/scripts/adicionar_wms_ocupacao_endereco_postgres.sql`.

Banco: colunas opcionais em `WMS_ENDERECO`; tabelas `WMS_OCUPACAO_ENDERECO` e `WMS_MOVIMENTO_ENDERECO`.

APIs: ocupar e retirar por serviço interno e por `POST /api/wms/ocupacao/alocar` e `POST /api/wms/ocupacao/retirar`, mais a consulta. Alocar acima do saldo responde 409.

Regras: as da seção 6, limitadas a alocação manual. Estoque antigo fica inteiro em `sem_endereco`.

Testes: `backend/test/wms-fase5/`, banco `atlas_wms_fase5_*`, `current_database()` recusa `atlas_cargo_prd`. Casos: saldo igual antes e depois da alocação; soma das ocupações igual ao alocado; dois donos; dois tenants; endereço inativo; repetir chave; posição oficial com entrada positiva, zero e negativa continua a fórmula.

Aceite: a suíte da posição (`wms-posicao-consistencia`) e a da Fase 4 continuam verdes. Nenhuma função da fórmula oficial muda de texto no que decide a quantidade.

Rollback: deixar de chamar o serviço. Tabelas novas ficam sem uso. Colunas novas nulas não mudam o cadastro antigo. Reverter o selo da posição.

### Pacote 2 — Unidade, lote e volume

Escopo: `WMS_UNIDADE_LOGISTICA`, leitura do código da unidade e do endereço, impressão CODE128 reusando JsBarcode. A quantidade da unidade é a ocupação com `CD_UNIDADE`.

Arquivos: serviço de unidade, extensão de `wms-coletor-codigo.service.js` para reconhecer endereço e unidade sem gravar, script novo.

Aceite: barra de produto continua resolvendo como na Fase 3. Duas unidades com o mesmo código no tenant respondem 409. Expedir ainda não existe neste pacote.

Rollback: parar de resolver o código novo. Unidades já gravadas ficam inativas por `ST_UNIDADE = 'CANCELADA'` num script posterior, sem apagar histórico.

### Pacote 3 — Putaway e movimentação

Escopo: tarefa `PUTAWAY` e `MOVIMENTACAO`, confirmação, estorno e capacidade.

Arquivos: `WMS_TAREFA_ENDERECO`, serviço de tarefa, rotas, tela 6.5 com a fila simples em desktop. O coletor de mão é o pacote 4; este pacote já confirma por API e por um formulário na tela de endereços para o teste de operação.

Aceite: putaway não altera a fórmula. Estorno devolve a quantidade e não deixa ocupação negativa. Movimentação entre donos é recusada com indicação de usar Transferências.

Rollback: cancelar tarefas abertas. Tarefas confirmadas estornam pela API antes de desligar a rota. Ocupação remanescente aparece como divergência e pode ser retirada pelo pacote 1.

### Pacote 4 — Coletor mobile

Escopo: a tela `estoque-coletor` em modos consulta, recebimento (leitura que já existe), putaway e movimentação. Viewport, câmera com fallback, uma tarefa por vez, histórico do operador.

Arquivos: `backend/public/modulos/estoque-coletor/` e o JS compartilhado de leitura já usado na conferência e na separação. A leitura por teclado dessas duas telas permanece.

Aceite: Enter sem tarefa aberta não grava. Câmera indisponível deixa o campo manual. Tema escuro sem fundo branco. A suíte da Fase 3 continua verde.

Rollback: a tela volta a só consultar. As tarefas do pacote 3 seguem pela tela de endereços.

### Pacote 5 — Picking e reposição por endereço

Escopo: tarefas `PICKING` e `REPOSICAO`. A sugestão passa a preferir ocupação com validade e, no que faltar, chama `montarSugestaoFefo` marcado como estimativa.

Arquivos: separação (texto de endereço já existente mais a confirmação no coletor), serviço de ocupação, sem mudar `aplicarReservasAoConcluirPickingOpl`.

Aceite: salvar picking e aplicar reserva sem coletor produzem a mesma reserva de hoje. Confirmação de endereço não insere `EXPEDICAO_SAIDA`. Reposição não muda o disponível.

Rollback: desligar os modos no coletor. Reserva e romaneio seguem. Ocupação levada ao staging estorna pela tarefa.

### Pacote 6 — Inventário e conferência por coletor

Escopo: `CD_ENDERECO` opcional na linha, contagem cega no coletor, ajuste de ocupação depois do encerramento oficial.

Arquivos: `wms-inventario.service.js` com coluna opcional e tolerância a schema ausente, no padrão que o serviço já usa (`schemaMissing`). Planilha modelo ganha coluna opcional no fim.

Aceite: CSV antigo importa. Encerrar continua gerando `INVENTARIO_AJUSTE` por SKU com a mesma chave. Linha sem endereço não reescreve ocupação. Cíclico continua `MANTER`.

Rollback: ignorar `CD_ENDERECO`. Ajustes oficiais já gravados permanecem, porque são o fluxo atual.

### Pacote 7 — Packing e expedição

Escopo: volume opcional da carga, conferência por leitura, retirada de endereço depois da `EXPEDICAO_SAIDA` bem-sucedida.

Arquivos: expedição e coletor. `confirmarSaida` não ganha parâmetro obrigatório.

Aceite: carga sem volume confirma como hoje. Segunda chamada não duplica ledger nem retirada. Reabrir expedição não recoloca mercadoria num endereço sozinha.

Rollback: desligar conferência e packing. A saída oficial permanece a da carga.

## 10. Critérios de aceite do conjunto

1. O texto de `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos` e de `somaMovimentosPorCdProduto` não passa a citar endereço, ocupação, tarefa ou unidade.
2. Recebimento, conferência, reserva, carga, expedição, transferência, baixa, inventário, cross-dock e Atlas Pay executam sem tarefa de endereço, com o mesmo efeito de saldo.
3. Para cada SKU, `alocado ≤ saldo oficial` depois de qualquer confirmação nova, ou a posição mostra `DIVERGENCIA_ENDERECAMENTO` e bloqueia só alocação nova.
4. Movimento entre endereços não aumenta nem diminui a soma do SKU e não insere ledger.
5. A mesma `IDEMPOTENCY_KEY` não aplica a quantidade duas vezes.
6. Tenant e dono alheios não leem nem gravam.
7. FEFO sem ocupação continua estimativa e não reserva.
8. Testes em banco descartável, nunca em `atlas_cargo_prd`, no modelo das fases 2, 3 e 4.
9. Dark mode das telas novas sem fundo branco, botões de filtro no padrão de Situações de Viagem, overlay de carregamento no padrão de Cidades quando a tela esperar fetch longo.

## 11. Riscos e rollback

| Risco | Proteção |
| --- | --- |
| Ocupação tratada como segundo saldo | A posição oficial não soma ocupação. O teste compara o saldo antes e depois |
| `confirmarSaida` passar a exigir endereço | O pacote 7 chama a retirada depois do sucesso e a ausência de tarefa não falha a saída |
| Putaway automático no encerramento da NF | O encerramento não cria ocupação. O resto sem endereço sobe pelo cálculo |
| FEFO estimado virar consumo | `montarSugestaoFefo` não ganha `INSERT`. Consumo de lote só existe na ocupação confirmada por leitura |
| Estoque antigo obrigado a contar tudo no go-live | `sem_endereco` cobre o saldo. A contagem por endereço é gradual |
| Dois operadores alocando o mesmo resto | Trava por SKU e chave de idempotência |
| Reabertura de NF com putaway já feito | Divergência visível e retirada pela chave da tarefa. A reabertura oficial não muda de regra |
| Script aplicado no banco errado | Teste recusa `atlas_cargo_prd`. Aplicação operacional continua autorização à parte |
| Rollback de código com linhas já confirmadas | Estornar tarefas confirmadas antes de remover a rota. Tabelas novas podem ficar. Não há `DROP` no rollback |

Rollback de cada pacote está na seção 9. O rollback geral é operacional: desligar as rotas novas e o modo de gravação do coletor. Cadastro de depósito e endereço da Fase 4 fica. Saldo oficial não precisa de script de correção, porque nenhum pacote o recalcula.

## 12. Pacote 1 no código; o que vem depois

O Pacote 1 era o primeiro porque putaway, coletor de confirmação, picking dirigido e inventário por endereço dependem da ocupação e da conta `sem_endereco`. Sem essa conta, qualquer quantidade no endereço vira outro estoque. Essa razão continua.

O Pacote 1 está no código: `wms-ocupacao-endereco.service.js`, controller, rotas depois de `towerAuthAndTenant`, selo na posição e script `adicionar_wms_ocupacao_endereco_postgres.sql`. Não abre câmera, não confirma separação e não altera encerramento, reserva, carga, expedição, transferência, baixa, inventário, cross-dock nem Atlas Pay. A prova desenhada é a fórmula oficial igual, o teto `alocado ≤ saldo` e a suíte `backend/test/wms-fase5/`, que recusa `atlas_cargo_prd`. Esta consolidação não reexecutou essa suíte e não marca o script como aplicado.

Os pacotes 2 a 7 continuam pendentes, na ordem da seção 9. O Pacote 2 só começa depois de o Pacote 1 estar aplicado no operacional e a dependência do endereço informativo estar válida. Putaway, coletor de gravação, picking por endereço, inventário por endereço e packing seguem essa fila. Nenhum deles vira entrega concluída por estar descrito aqui.

Fora deste projeto, e continuam decisão à parte: trocar a fórmula por ledger de entrada, fazer o cross-dock atravessar sem entrar no saldo, NFS-e, agenda de doca e bloqueio de saldo sem baixa.

Caminho registrado em 03/12/2026, sem iniciar implementação:

1. Consolidar a documentação.
2. Aplicar o endereço informativo e o Pacote 1 em `atlas_cargo_prd` somente com autorização, e validar a conta `sem_endereco`.
3. Implementar o Pacote 2.
4. Evoluir putaway, movimentação e coletor operacional.
5. Evoluir picking por endereço, inventário por endereço e packing/expedição.
6. Seguir para as demais evoluções do WMS.
