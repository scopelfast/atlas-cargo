# História do Crossdocking — como a plataforma opera hoje

**Data:** 08/12/2026  
**Para que serve:** ler o fluxo inteiro e marcar o que faltou.  
**Base:** telas, serviços e regras que já estão no código. Onde uma função não existe, o texto diz isso.

O crossdocking desta plataforma é a operação de atravessar mercadoria. Várias notas de entrada chegam juntas, numa carreta, de um embarcador. A equipe confere o que chegou, monta o que vai sair e programa a saída numa carga que já existe. A baixa da nota de crossdock, no sentido de “esta nota saiu desta carreta”, acontece quando a Expedição confirma essa carga.

O lote é a pasta dessa carreta. Não é uma rua do galpão. Não é um segundo estoque.

## A frase que segura o desenho

A nota de entrada, se for encerrada no Recebimento, entra no saldo do dono. Estar num lote de crossdock não tira essa quantidade do saldo e não soma de novo. Vincular nota, trocar fase, conferir a carreta e marcar que a nota saiu da carreta não gravam movimento no livro de estoque.

A saída que baixa o saldo oficial continua sendo a confirmação da Expedição, e só quando existe NF de saída e ledger dessa expedição. Marcar a nota do lote como SAIU não é essa baixa.

Inventário, reserva da separação OPL e posição leem o saldo do dono. O lote só classifica, na posição, a quantidade da NF encerrada que ainda está vinculada.

## Quem é quem

| Papel | O que é na plataforma |
| --- | --- |
| Embarcador | Cadastro Geral com a marca Embarcador (`FGEMBARCADOR`). A mesma pessoa pode ser cliente e embarcador. A busca do lote só lista quem tem essa marca. |
| Dono do estoque | Titular do saldo. A NF de entrada encerrada entra no saldo dele, esteja ou não no lote. |
| Lote / carreta | `WMS_CROSSDOCK_LOTE`. Código único na empresa. É o caminhão de entrada: placa, motorista, chegada, previsão, nota de transporte, modo e embarcador. |
| NF de entrada | Já importada no Recebimento (`WMS_NFE_ENTRADA`). O lote aponta para ela. Não copia a nota. |
| Romaneio de crossdock | Um destinatário dentro da carreta. Nasce automático pelo CNPJ de destino das notas, ou manual. |
| Carga programada | A carga de saída do menu 5.4. O crossdock não cria essa carga. Ele leva romaneios para uma carga que já existe. |
| Expedição | Menu 5.5. Confirmar a saída marca as notas daqueles romaneios como SAIU. Reabrir devolve a marca. |

## Dois modos, e uma carreta é um só

O modo fica no lote (`MODO_RECEBIMENTO`).

**Separada por NF (`POR_NF`).** Cada nota se identifica sozinha. Não abre a listagem geral de produtos. Não reparte quantidade entre romaneios. A regra escrita no serviço: carga separada por NF não reparte quantidade; identifica a nota e deixa no pulmão.

**Blocada por SKU (`BLOCADO_SKU`).** Soma, em todas as notas da carreta, a quantidade de cada código do XML (`cProd`, `qCom`). O operador digita a quantidade conferida de cada produto. A separação só libera quando a diferença de todos os produtos é zero. Aí a quantidade do total da carreta pode ser lançada nos romaneios, sem passar do total daquele produto.

Com nota vinculada, o modo não muda. Misturar os dois na mesma carreta é recusado.

## Três relógios, e eles não se substituem

Isso é o ponto que mais confunde na leitura da tela. Existem três controles ao mesmo tempo.

**Fase do lote**, na aba Dados. Pasta antiga da operação:

`RECEBIMENTO → SEPARACAO → PRE_EMBARQUE → EMBARCADO → ENCERRADO`

Sem a opção de sequência, a fase pode pular ou voltar. Com a opção marcada, só vale repetir a fase atual ou ir para a próxima. Encerrar o lote solta a ocupação: a nota pode entrar em outro lote. Voltar de encerrado tenta ocupar de novo e recusa se a nota já está em outro lote ativo. Fase embarcada ou encerrada recusa desvincular a nota. Trocar a fase não altera saldo, conferência, status da NF nem o disponível para separação. Embarcar o lote não baixa estoque.

**Status da carga da carreta** (`STATUS_CARGA`), no filtro, no grid e na operação da carreta:

`RECEBIDA → EM_CONFERENCIA → EM_SEPARACAO → PARCIAL ou EXPEDIDA`

Também aceita `CONFERIDA` se alguém gravar esse valor, mas o fluxo automático não passa por ele: conferir a nota na doca ou gravar a conferência por SKU leva a `EM_CONFERENCIA`; liberar a separação leva a `EM_SEPARACAO`; a Expedição, quando marca SAIU, leva a `EXPEDIDA` se todas as notas saíram, ou `PARCIAL` se só uma parte saiu. Reabrir a expedição, se não sobrou nota SAIU, devolve para `EM_SEPARACAO` quando o status era `EXPEDIDA` ou `PARCIAL`.

A fase antiga não substitui esse status. Os dois convivem.

**Situação da nota dentro do lote** (`ST_CROSS`):

| Situação | Quando |
| --- | --- |
| PENDENTE | Nota vinculada e ainda não marcada como conferida na doca. |
| ENTROU | Operador marcou que a nota chegou de verdade (`FG_FISICA`). |
| SAIU | A Expedição confirmou a carga programada que leva o romaneio dessa nota. |

Desmarcar a conferência física, se a nota ainda não saiu, volta para PENDENTE. Nota que já saiu permanece SAIU mesmo se alguém mexer na marca física. Reabrir a expedição devolve SAIU para ENTROU, se estava conferida na doca, ou para PENDENTE, se não estava.

## Fluxo, na ordem em que a operação anda

### 1. Marcar o embarcador

No Cadastro Geral, a pessoa ou a empresa que manda a carreta recebe a marca Embarcador. Sem essa marca, a aba Carga não aceita o cadastro no lote. Na importação do XML pela aba Carga, o emitente da nota recebe essa marca. Se a carreta ainda não tem embarcador, ele é gravado na carga.

### 2. Abrir a carreta

Menu **WMS → 6.3.Crossdocking**.

O botão **Novo**, na aba Filtros, abre só o formulário de criar. Depois de criar, e também no lápis do grid, a aba **Dados** mostra as notas dessa carreta. Cada nota mostra onde está: na carreta, pronta para separar, na van ou saiu. Fechar a pasta não embarca o que ficou.

Na aba **Carga**, a ficha grava o veículo: modo, placa, motorista, chegada, início, fim, saída, como a carga veio, embarcador e a equipe. Numa entrada, início e fim são a descarga. Numa saída, início e fim são o carregamento. A previsão é informativa. Não trava agenda, doca nem portaria.

### 3. Fazer a nota existir

A nota precisa estar no Recebimento desta empresa.

Na aba Carga, se o CNPJ do emitente (ou do destinatário, na devolução) não for um dono cadastrado, a tela pergunta se cadastra. Recusar importa a nota sem dono. CNPJ em mais de um dono pede a escolha; sem escolha, essas notas ficam de fora.

Dois caminhos:

- Importar os XML na aba **Carga** do Crossdocking, já ligados a esta carreta. O operador escolhe vários arquivos de uma vez, no mesmo modelo da NF de saída do **5.4.Cargas**: sem apontar pasta e sem ZIP. Um envio leva até 500 XML. O servidor grava todas. Um arquivo inválido não interrompe os demais. O resumo diz quantas entraram e qual foi o primeiro erro. Nota que já existia no Recebimento não duplica: fica vinculada nesta carreta. Dá para informar o código do dono se a nota não achar sozinha.
- Importar no **5.2.Recebimento**, um XML por vez. O campo “Carga de crossdock” é opcional. Vazio, a nota entra como qualquer recebimento. Preenchido, a importação vincula a nota ao lote. Na aba Dados do Recebimento também existe o painel do lote: criar, vincular, desvincular, fase e carga associada. Esse painel avisa que a carga associada não é expedida dali.

Na entrada, Encerrar notas da carreta grava o saldo de uma vez, com a quantidade do XML e o mesmo encerramento do Recebimento. A data é a chegada. O conferente é um só. Marque as notas na doca antes. Se nenhuma estiver marcada, o encerramento para e avisa. Nota sem dono, sem produto no cadastro, com lote ou validade obrigatórios, ou que não foi marcada na doca, fica aberta no Recebimento. Na carga blocada, a conferência geral precisa bater antes. Na saída, a nota já entrou no saldo na entrada.

### 4. Vincular e desvincular

Na aba **Dados**, vincula pelo número interno ou pela chave de 44 dígitos. A nota tem de ser desta empresa.

Regras:

- A mesma nota não fica em dois lotes ativos ao mesmo tempo.
- Lote encerrado não recebe nota nova.
- Desvincular não apaga a nota, não mexe na conferência e não mexe no status. Grava quem desvinculou e quando.
- Lote embarcado ou encerrado recusa o desvínculo.
- Depois que o lote encerra, a nota pode entrar em outro lote e continua listada no lote encerrado.

### 5. Conferir o que chegou na doca

Na aba **Carga**, entrada e saída usam o mesmo cartão:

- Notas, o total da carga;
- Conferidas, as marcadas na doca ou no carregamento;
- Encerradas, na entrada;
- Baixadas, na saída. Baixar saída não lança saldo de novo.

Marcar a nota como física só diz “esta nota chegou”. Não encerra a NF e não gera saldo.

### 6. Preparar a saída, conforme o modo

**Separada por NF.** A nota já é a unidade. Não há listagem geral nem lançamento de quantidade por produto.

**Blocada por SKU.** A listagem geral soma o XML. O operador grava a quantidade conferida de cada código. **Liberar separação** só segue se toda diferença for zero. Essa conferência é controle da carreta. Não é reserva do saldo oficial e não é picking do espelho OPL.

### 7. Etiquetas

O campo **Etiquetas por nota** define quantas vias saem de cada NF (de 1 a 50). No fim, uma etiqueta da carreta. No **5.2.Recebimento**, o campo **Vias da nota** faz o mesmo quando a nota está numa carga de crossdock ativa. Não é a etiqueta de volume do estoque normal e não é a etiqueta PLT.

A aba Carga não monta romaneio e não leva romaneio para o 5.4.

### 8. Programar a saída

A carga de saída nasce no menu **5.4.Cargas**, do jeito normal: NF-e de saída do dono, rota, paradas. O crossdock não cria essa carga e não confirma a expedição.

### 9. Confirmar a saída e, se precisar, voltar

No menu **5.5.Expedição**, a carga mostra os romaneios de crossdock ligados.

Confirmar a saída marca `ST_CROSS = SAIU` nas notas desses romaneios, grava a data de saída e atualiza o status da carreta para `EXPEDIDA` ou `PARCIAL`. Isso acontece junto da confirmação que já baixa o ledger da expedição da carga. A marca SAIU, sozinha, não lança outra baixa.

Reabrir a expedição desfaz o SAIU dessas notas e recalcula o status da carreta. Esse caminho continua no 5.5.

A tela não tem volta da rua. Nota que o destinatário devolve entra como nota nova no Recebimento.

Carga sem romaneio de crossdock segue a expedição normal.

### 10. Posição, separação e inventário

**5.9.Relatórios**, posição: a NF encerrada que continua no lote aparece como cross-dock, com o código do lote. A quantidade é a da conferência. Já está no saldo. Não entra outra vez. O que o ledger já expediu também é classificação. A fase do lote não muda o disponível.

**5.3.Separação:** o espelho OPL, a reserva e o disponível não olham a fase do lote. Nota encerrada no crossdock continua disponível para separação como qualquer outra nota encerrada.

**6.0.Inventário:** não tem inventário de lote de crossdock. O inventário é o do produto do dono. Encerrar inventário não mexe no lote.

## Telas que controlam

| Tela | O que controla no crossdock | O que não controla |
| --- | --- | --- |
| Cadastro Geral | Marca Embarcador | Não abre lote nem nota |
| 6.3.Crossdocking, Filtros e Grid | Acha o lote por código ou fase e abre | Não movimenta saldo |
| 6.3, Dados | Cria o lote, vincula e desvincula NF, fase e sequência | Não liga o veículo 5.4 e não confirma expedição |
| 6.3, Carga | Caminhão, modo, embarcador, importar XML já no lote, conferência da doca, listagem por SKU, liberar separação, etiquetas | Não cria a carga 5.4, não monta romaneio e não confirma a saída |
| 6.3, Como usar | Explica a operação | — |
| 5.2.Recebimento | Importa, confere e encerra a NF. Pode já vincular a uma carga de crossdock. Painel do lote na aba Dados | Encerrar a NF é saldo. O painel não expede |
| 5.4.Cargas | Lista os romaneios já ligados à carga | Não monta o romaneio |
| 5.5.Expedição | Lista os romaneios. Confirmar marca SAIU. Reabrir desfaz | Não cria o lote |
| 5.9.Relatórios | Mostra a classificação cross-dock na posição | Não soma de novo |
| 6.0.Inventário | Inventário do produto do dono | Não conta a carreta |
| 5.3.Separação | Separação e reserva do saldo do dono | A fase do lote não trava |
| 5.3.Acondicionamento e palete | Estoque endereçado e PLT | Não é o fluxo da carreta |

## Funções, uma a uma

Todas as rotas abaixo exigem login e tenant. O prefixo é `/api/wms/recebimento/crossdock`.

| Função | Onde o operador aciona | Efeito |
| --- | --- | --- |
| Criar lote | Dados, ou painel do Recebimento | Pasta com código único |
| Listar lotes | Filtros e Grid | Por código e fase |
| Listar notas do lote | Dados | Notas ainda vinculadas |
| Vincular notas | Dados, importação da Carga, importação do Recebimento com carga preenchida | Liga NF já importada. Recusa lote encerrado e nota em outro lote ativo |
| Desvincular notas | Dados | Solta a nota sem apagar. Recusa embarcado e encerrado. Grava auditoria |
| Mudar fase | Dados | Anda o relógio antigo. Sequência só se a opção estiver marcada. Encerrar solta a ocupação |
| Código antigo de carga no lote | Dados, só leitura | Não marca SAIU. A saída é o romaneio |
| Gravar dados da carreta | Carga | Placa, motorista, datas, nota de transporte, embarcador, modo, status |
| Painel | Carga | Conta importadas, físicas, entraram, saíram, faltam |
| Listar notas da carga | Carga | Paginado. Filtro do que entrou e ainda não saiu |
| Marcar conferência física | Carga | ENTROU ou volta a PENDENTE. Nota SAIU não reabre por aqui |
| Listagem por SKU | Carga, só modo blocado | Soma o XML e a quantidade conferida |
| Gravar conferência por SKU | Carga | Guarda a quantidade digitada. Não mexe no saldo |
| Liberar separação | Carga | Só se a diferença geral for zero, no modo blocado. No modo por NF, a listagem é pulada e a liberação segue |
| Encerrar notas da carreta | Carga, só na entrada | Mesma gravação do Encerrar NF, para as notas marcadas na doca. Não inventa lote nem validade |
| Buscar e marcar embarcador | Carga e Cadastro Geral | A marca é do cadastro geral |
| Etiqueta da nota | Carga e 5.2 | Uma ou mais vias da nota, mais uma da carreta. Lote encerrado não entra |
| Marcar SAIU | 5.5, ao confirmar a saída | Notas dos romaneios daquela carga. Atualiza status da carreta |
| Desfazer SAIU | 5.5, ao reabrir | Devolve a nota para ENTROU ou PENDENTE |

## Regras fechadas

Estes pontos deixaram de ser pendência. A regra do crossdock é esta:

- A NF encerrada entra no saldo do dono, mesmo dentro do lote. A carreta não atravessa sem saldo.
- A mesma NF não se divide: ou segue na carreta, ou o estoque endereçado é o Acondicionamento, em outra operação.
- Embarcar o lote e marcar SAIU não baixam o saldo. A baixa oficial continua na Expedição, pelo ledger da carga. Uma segunda baixa no SAIU contaria duas vezes.
- A fase do lote não trava separação, reserva nem expedição.
- Não há inventário da carreta. A contagem da doca é a conferência da aba Carga. O inventário do produto é o 6.0.
- A previsão de saída é texto. Não trava portaria, doca nem janela.
- O crossdock não cria a carga 5.4, não importa a NF de saída e não confirma a expedição. Isso fica em 5.4 e 5.5.
- Uma carreta tem um modo só. Com notas vinculadas, o modo não muda.
- A aba Carga não monta romaneio e não leva romaneio para o 5.4. A carga de saída nasce em 5.4.
- Etiqueta PLT, endereço e sobra de palete ficam no Acondicionamento.
- O coletor não confirma a doca nem a separação da carreta. A conferência é digitada na aba Carga.
- Não há híbrido na mesma quantidade.
- Não há pasta nem ZIP. A importação escolhe os arquivos, até 500 por envio.

## Onde está no código

- Tela: `backend/public/modulos/estoque-crossdock/`
- Lote, vínculo, fase e carga no lote: `backend/services/wms-crossdock.service.js`
- Carreta, modo, romaneio, SAIU: `backend/services/wms-crossdock-carga.service.js`
- Classificação na posição: `backend/services/wms-posicao-crossdock.service.js`
- Rotas: `backend/routes/wms-recebimento.routes.js`
- Confirmar e reabrir a expedição chamam a marca SAIU em `backend/controllers/wms-expedicao.controller.js`
- Scripts de estrutura: `backend/scripts/wms_crossdocking_lotes_postgres.sql`, `adicionar_wms_crossdock_fase1_postgres.sql`, `adicionar_wms_crossdock_carga_fase3_postgres.sql`, `adicionar_wms_crossdock_retorno_postgres.sql`, `adicionar_wms_crossdock_descarga_postgres.sql`, `menu_estoque_crossdock_postgres.sql`
- Texto da aba Como usar: `docs/MEMORIAL_WMS_CROSSDOCK.md`

A suíte automática cobre lote, vínculo, fase, posição e parte da carga em `backend/test/wms-fase1`, `wms-fase2` e `wms-fase3`. Isso não substitui uma rodada na tela, com XML, conferência, romaneio, carga 5.4 e confirmação na Expedição.
