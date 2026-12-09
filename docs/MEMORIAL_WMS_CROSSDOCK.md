# Como usar — Crossdocking

Menu **WMS → 6.3.Crossdocking** (`estoque-crossdock`). A mesma explicação está na aba **Como usar** da tela. As outras abas seguem o módulo: Filtros, Grid, Dados e Carga.

## Para que serve

Uma carga é um caminhão: várias notas que entram juntas e saem juntas, sem endereçar no estoque normal. O lote antigo continua sendo a pasta dessa carreta. A operação da carreta fica na aba Carga.

## O que o operador faz

1. O botão Novo, na aba Filtros, abre só o formulário de criar. Ali se informa Entrada ou Saída, o modo e como a carga veio. Entrada recebe do embarcador para entregar. Saída programa a entrega. Blocada por SKU soma todos os produtos antes de separar. Separada por NF identifica nota a nota. Depois de criar, a aba Dados mostra as notas dessa carreta. O lápis do grid abre a mesma tela, sem o formulário. Na entrada a nota fica Sem conferir até a doca, Conferida depois da marcação e Encerrada quando o saldo entra. Na saída fica Na carga até baixar.
2. Na aba Carga, a ficha é a mesma para entrada e para saída: placa, motorista, chegada, início, fim, saída e embarcador. Código, movimento, nome, modo, como a carga veio, previsão e observação ficam em Dados do lote, só para leitura. Numa entrada, início e fim são a descarga. Numa saída, início e fim são o carregamento. A equipe fica na aba Equipe, da carga selecionada no grid. Embarcador e operador são cadastros. Na entrada, informe o embarcador nesta ficha antes de importar. A importação do XML marca o emitente como embarcador no cadastro e não troca o embarcador já informado na carga. O dono do estoque é a combo dos donos. Sem cadastro, a lista mostra Sem dados - Cadastre um cliente.
3. Na aba Carga, a entrada escolhe vários XMLs de uma vez (até 500 por envio, sem pasta) e importa todos já ligados a esta carreta. Um arquivo com erro não interrompe os outros. A importação só começa com o embarcador e o dono do estoque informados. O dono vale para todas as notas deste envio. Sem esses dois, a tela avisa e não envia os XML. Na saída não se informa embarcador nem dono: as notas entram por Vincular NF. Ver nota abre o espelho nesta tela.
4. Confere na doca o que chegou de verdade. Na entrada, Marcar todas na doca vale para a carreta. Na saída, o botão é Conferir carregamento. O painel é o mesmo cartão nas duas: Notas, Conferidas e o fechamento. Na entrada o fechamento é Encerradas. Na saída é Baixadas. Baixar saída só aparece na saída.
5. Na carga blocada, digita a quantidade conferida de cada produto. A diferença de todos os produtos precisa ser zero antes de encerrar as notas. Liberar separação só segue quando toda diferença for zero.
6. Encerrar notas da carreta grava o saldo de uma vez, na entrada. O conferente é um só para a carreta. A data é a chegada, que precisa estar gravada. Marque as notas na doca antes. Se nenhuma estiver marcada, o encerramento para e avisa. A quantidade é a do XML. Se a nota já tem conferência salva, vale essa. Nota sem dono, sem produto no cadastro do dono, com lote ou validade obrigatórios, ou que não foi marcada na doca, fica aberta e segue no 5.2.Recebimento. Quando todas as notas da entrada fecham, a entrada encerra, o status vai para Conferida e as notas ficam livres para uma carga de saída. Na saída este botão não aparece: a nota já entrou no saldo na entrada.
7. Etiquetas da carga: uma ou mais vias de cada nota, e uma da carreta. O campo Etiquetas por nota define a quantidade. Não é a etiqueta por volume do estoque normal.
8. Fechar a pasta impede nota nova e não embarca o que ficou no galpão. A pasta encerra quando a última nota sai. Reabrir só vale se alguém fechou na mão e ainda há nota no galpão.

## Lista de notas

A lista da aba Carga é da carreta aberta: notas daquele veículo, com o embarcador gravado nela. Não há uma folha que junte notas de várias carretas por embarcador ou por dono de estoque.

## Programas

- A importação do XML marca o emitente como embarcador no Cadastro Geral. Na entrada, isso não dispensa informar o embarcador e o dono do estoque antes de importar.
- 6.3.Crossdocking opera a carreta: notas, doca, encerramento da entrada e etiquetas.
- 5.2.Recebimento importa um XML por vez, confere e encerra a NF que não veio pela carreta, e a nota que a carreta não conseguiu encerrar. Também reabre e imprime as vias da nota que já está no crossdock.
- 5.4.Cargas é o veículo de saída. Não monta o crossdock.
- 5.5.Expedição confirma a saída e marca SAIU. Reabrir a expedição desfaz essa marca.
- 5.9.Relatórios só mostra, na posição, a quantidade encerrada ainda classificada no lote.

## Onde a nota está

Entrada: a nota fica Sem conferir até a doca, Conferida depois da marcação e Encerrada quando o saldo entra. Saída: a nota fica Na carga até a baixa e depois Baixada. O painel das duas é o mesmo cartão: Notas, Conferidas e Encerradas ou Baixadas.

No grid: Código, Movimento, Status, Chegada, Início, Fim e Saída. Status é o da carga: recebida, em conferência, conferida, em separação, parcial ou expedida. O filtro tem código, nome, nota, placa, movimento, status da carga, pasta, modo, embarcador e o período da chegada. Chegada, início, fim e saída são data e hora. Numa carga de entrada, início e fim são a descarga. Numa carga de saída, início e fim são o carregamento. Chegada é quando o veículo chegou. Saída é quando ele saiu.

## O que não muda

- Reabrir a NF continua no Recebimento. A nota encerrada pela carreta entra no saldo do mesmo jeito que o Encerrar NF.
- NF encerrada entra no saldo, esteja ou não num lote.
- Vincular e desvincular não geram movimento e não alteram conferência nem status.
- Desvincular não apaga a nota. Nota que já está na van ou que já saiu permanece na carreta.
- A mesma NF não fica em dois lotes ativos que ainda não encerraram. Depois do encerramento, ela pode entrar em outro lote e continua listada no lote encerrado.
- Carga de outra empresa não associa. Carga sem lote segue a expedição normal.

## O que esta tela não faz

Não cria a carga de saída, não monta romaneio e não confirma a expedição. A saída continua em Cargas programadas e Expedição. Marcar SAIU não baixa o saldo de novo: se a NF já foi encerrada no Recebimento, o saldo daquele encerramento permanece. A previsão de saída é só informativa e não trava agenda, portaria nem doca.

Na posição de estoque, a NF encerrada que continua no lote aparece como cross-dock, com o código do lote. Essa quantidade já está no saldo e não é somada de novo. Fechar a pasta não muda o disponível para separação.

A nota encerrada entra no saldo do dono mesmo dentro do lote. A carreta não divide a quantidade da mesma NF, não tem um segundo modo ao mesmo tempo e não faz inventário. Palete, endereço e sobra ficam no Acondicionamento. A conferência da doca e o encerramento das notas da entrada são nesta tela. A importação escolhe os arquivos, até 500 por envio, sem pasta e sem ZIP.
