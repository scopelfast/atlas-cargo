# Memorial descritivo — Crossdocking

Menu **WMS → 6.3.Crossdocking** (`estoque-crossdock`). A mesma explicação está na aba **Memorial** da tela. As outras abas seguem o módulo: Filtros, Grid e Dados.

## Para que serve

O crossdocking agrupa notas de entrada que vão seguir juntas numa operação de saída. O lote é a pasta dessa operação. Ele não é uma área física do galpão e não tira a mercadoria do estoque.

## O que o operador faz

1. Cria o lote com um código único nesta empresa. Nome, previsão e observação são opcionais.
2. Filtra os lotes por código ou fase e abre o que vai operar.
3. Vincula a NF pelo número interno ou pela chave de 44 dígitos. A nota precisa já estar importada no recebimento desta empresa.
4. Acompanha a fase: recebimento, separação, pré-embarque, embarcado e encerrado.
5. Se quiser, associa uma carga programada que já existe. O sistema não cria a carga e não confirma a expedição. Cargas programadas (5.4) e Expedição (5.5) só listam os romaneios ligados. A nota fica SAIU na confirmação da expedição. Reabrir a expedição devolve a nota.
6. Desvincula a NF enquanto o lote ainda não embarcou, se ela ficou no lote errado.

## Fases

Sem a opção de sequência, a fase pode pular ou voltar. Isso preserva lotes que já foram gravados fora de ordem. Com a opção marcada, só vale o próximo passo, ou repetir a fase atual:

`RECEBIMENTO → SEPARACAO → PRE_EMBARQUE → EMBARCADO → ENCERRADO`

## O que não muda

- Importar, conferir, encerrar ou reabrir a NF continua no Recebimento, do mesmo jeito.
- NF encerrada entra no saldo, esteja ou não num lote.
- A posição de estoque mostra, quando a NF continua vinculada, a quantidade identificada como cross-dock e o código do lote. Essa quantidade já está no saldo e não entra outra vez. A fase do lote não muda o disponível para separação.
- Vincular, desvincular e trocar fase não geram movimento e não alteram conferência nem status.
- Desvincular não apaga a nota. Em lote embarcado ou encerrado, o desvínculo é recusado.
- A mesma NF não fica em dois lotes ativos que ainda não encerraram. Depois do encerramento, ela pode entrar em outro lote e continua listada no lote encerrado.
- Carga de outra empresa não associa. Carga sem lote segue a expedição normal.

## O que esta fase não faz

Não há modo em que a mercadoria atravesse sem entrar no saldo, nem divisão da quantidade da mesma NF entre lote e estoque. Embarcar o lote não baixa o estoque. A saída continua sendo a confirmação da carga, no módulo de Expedição que já existe. O embarcador é a marca do Cadastro Geral. Uma carreta é um modo só: Blocada por SKU ou Separada por NF. Com notas vinculadas, o modo não muda.

## Onde está no sistema

- Menu e atalho do painel de Estoque: **6.3.Crossdocking**, liberado para o usuário `admin`.
- API já autenticada em `/api/wms/recebimento/crossdock/lotes`.
- O recebimento também mostra o painel na aba Dados. A tela do menu é o lugar da operação.
