# Apresentação demo — crossdock, 15 minutos

Ambiente separado dos dados da operação. Login **demo** / senha **demo**. Tudo que aparece é genérico: Cliente 01, Cliente 02, Embarcador 01, Destinatário 01, Destinatário 02, Transportadora 01, Produto Teste 001, Produto Teste 002, Carga DEMO 01, Carga DEMO 02, Cidade Teste, Motorista teste.

O banco da operação não foi alterado. A demonstração mora no tenant `demo`, no mesmo sistema, com usuário próprio.

## Onde ver no sistema

1. Abra o login do Atlas Cargo e entre com **demo** / **demo**.
2. O cabeçalho fica **Demonstração - (demo / Demonstração)**, e-mail demo@local.
3. No menu lateral:

| Minuto | Menu | O que abrir |
| --- | --- | --- |
| 2 | 1.0 Cadastro Geral | Cliente 01 |
| 3 | 6.3 Crossdocking | Carga DEMO 01 |
| 2 | 6.3 Crossdocking | Carga DEMO 02 |
| 4 | 5.4 Cargas e 5.5 Expedição | Carga DEMO 01, romaneio 2 |
| 2 | BI (endereço, não está no menu) | ver abaixo |

O BI não tem item no menu. Com o login demo já feito, abra:

- `http://localhost:8083/bi-volume-pr-sc.html` — BI ao vivo. Filtro de dono só tem Cliente 01 e Cliente 02. Unidades: Destinatário 01 e Destinatário 02. Cidade: Cidade Teste.
- `http://localhost:8083/bi-cenario-base.html` — página curta, só Cliente 01 e Cliente 02.

A barra de endereço desses dois endereços recebe um código de sessão e em seguida o sistema tira esse código da barra. Não leia a barra em voz alta e não copie esse endereço com o código.

Na tela inicial existem atalhos de viagem, convocação, equipamento e log. Não clique neles na sala. A apresentação fica no Cadastro Geral e no estoque.

## O que está gravado

Cadastro Geral, três fichas:

- Cliente 01 — a mesma ficha marcada como Cliente e como Embarcador. Razão social Cliente 01. Documento 00000000000101. Endereço Rua Teste 123, Cidade Teste.
- Cliente 02 — só cliente.
- Transportadora 01 — só transportadora.

Destinatário 01 e Destinatário 02 são endereços de entrega do Cliente 01, cidade Cidade Teste.

Produtos, nos dois clientes: Produto Teste 001 (SKU 001) e Produto Teste 002 (SKU 002).

Duas carretas em 6.3 Crossdocking:

- **DEMO-01 — Carga DEMO 01.** Modo Separada por NF. Placa TST0A01. Motorista teste. Embarcador Cliente 01. Notas NF 000001 e NF 000002, as duas para Destinatário 01. Situação das notas: PENDENTE. Romaneio 2 já gerado, com as duas notas.
- **DEMO-02 — Carga DEMO 02.** Modo Blocada por SKU. Placa TST0A02. Motorista teste. Nota NF 000003 para Destinatário 02. Listagem geral: Produto Teste 001 = 100, Produto Teste 002 = 50, diferença 0.

Saída, sem confirmar:

- 5.4 Cargas programadas: **Carga DEMO 01**, id 2, montagem Rascunho, expedição Pronta para expedição.
- 5.5 Expedição: a mesma carga, o mesmo romaneio 2 (Destinatário 01, entrada DEMO-01, embarcador Cliente 01).
- O botão Confirmar saída fica desabilitado. Não clique em Iniciar expedição nem em Confirmar saída. Se a saída for confirmada, a demo muda e a próxima apresentação não abre igual.

Painel da DEMO 01, do jeito que está hoje:

- Importadas 2
- Conferidas na doca 0
- Sem conferência física 2
- Entraram 0
- Saíram 0
- Faltam 0

Faltam conta nota que já entrou e ainda não saiu. As duas notas estão vinculadas e pendentes, por isso faltam 0. Na fala, diga que as notas estão vinculadas e ainda não saíram. Não diga que faltam 2.

Em 5.4 e 5.5 a coluna de NF-e da carga aparece 0, com o texto de que não há NF-e vinculada na carga. O que se mostra é o quadro **Romaneios de crossdock nesta saída**. A nota de crossdock não é uma NF-e de saída importada.

O romaneio 2 já existe. O botão Gerar por destinatário não cria outro para essas duas notas, porque elas já estão nele. Mostre o romaneio que está na tela. Não gere de novo.

## Roteiro — 15 minutos

Fale nesta ordem. Só a carreta: entra, sai, sem bagunça.

### 1. Abertura — 1 minuto

"Vou te mostrar como a gente controla uma carreta de crossdock do começo ao fim, sem planilha e sem baixar saldo 2 vezes. Tudo com dados de demonstração."

Avise que é demo. Se aparecer Cliente 01, ninguém estranha.

### 2. Cadastro Geral — 2 minutos

Menu 1.0 Cadastro Geral. Aba Grid, Filtrar. Abra só o Cliente 01.

"Aqui a mesma pessoa pode ser Cliente e Embarcador. Eu só marco a opção, não crio cadastro duplicado."

As duas marcas já estão ligadas: Cliente e Embarcador. Não abra outro cadastro.

### 3. Chegada da carreta — 3 minutos

Menu 6.3 Crossdocking. Aba Carga. Carga DEMO 01.

Mostre placa TST0A01, motorista Motorista teste, embarcador Cliente 01, modo Separada por NF. O modo está travado porque a carreta já tem nota.

Mostre o painel: importadas 2, na doca 0, entraram 0, saíram 0, faltam 0. Mostre as notas 000001 e 000002, destinatário Destinatário 01.

"A carreta chega, eu vinculo as notas, e eu vejo na hora o que entrou e o que falta sair."

### 4. O outro modo — 2 minutos

Na mesma aba Carga, troque para Carga DEMO 02.

Mostre a Listagem geral: Produto Teste 001 = 100, Produto Teste 002 = 50, diferença 0.

"Se a carreta vier blocada, eu confiro o total. Só libera separar quando a diferença for zero. Se vier separada, eu pulo essa parte."

"Se a sua operação for blocada, usa esse modo. Se for separada, usa o outro. O sistema atende os dois sem mudar nada."

### 5. Romaneio e saída — 4 minutos

Volte na Carga DEMO 01. O romaneio 2 já está na tela: Destinatário 01, duas notas.

"Juntou as notas do mesmo destinatário num romaneio só."

Menu 5.4 Cargas. Abra a Carga DEMO 01 (botão de ver, id 2). O quadro de romaneio mostra o 2, Destinatário 01, entrada DEMO-01, embarcador Cliente 01.

Menu 5.5 Expedição. Clique no card #2 Carga DEMO 01. O mesmo romaneio aparece. Confirmar saída está desabilitado. Deixe assim.

"A saída usa a expedição que já existe. A nota só fica SAIU quando a expedição confirma. E o saldo não baixa de novo."

Não confirme a saída. Não inicie a expedição. Não reabra. Não exclua a carga.

### 6. Fechamento — 2 minutos

Abra o BI no endereço acima. O filtro de dono lista Cliente 01 e Cliente 02.

"O BI lista quem está cadastrado. Se você cadastrar seu cliente amanhã, ele já aparece aqui, sem programar nada."

O coletor é o menu 6.4. Só abra se quiser ler um código de teste. Não é obrigatório.

"Quer que eu cadastre um exemplo com o nome da sua empresa pra você ver como ficaria?"

Esse cadastro, se ele quiser, é depois, fora da apresentação.

### 7. Pergunta final — 1 minuto

"Na sua operação hoje, a carreta chega mais blocada ou mais separada por nota?"

A resposta diz qual modo ele vai usar. Os dois já foram mostrados.

## O que não fazer

- Não entra com outro usuário. Só o login demo.
- Não abre a aba de nota fiscal real. Nota real traz o nome que veio no XML.
- Não digita nome de cliente real na busca para "mostrar como ficaria".
- Não deixa aba do navegador com nome de cliente real aberta atrás da apresentação.
- Não mostra planilha real de validade. Se precisar de planilha, só a de demonstração.
- Não confirma a saída da Carga DEMO 01.
- Não clica em Iniciar expedição na 5.5.
- Não gera outro romaneio na DEMO 01. O 2 já está pronto.
- Não abre os atalhos de viagem da tela inicial.

## Checklist — 5 minutos antes

Marque antes de entrar na sala. Os cinco precisam estar sim.

- [ ] Logado com o usuário demo? O cabeçalho mostra Demonstração.
- [ ] A primeira tela de dado, o Cadastro Geral, mostra Cliente 01, Cliente 02 e Transportadora 01, e nenhum outro nome?
- [ ] Carga DEMO 01 e Carga DEMO 02 aparecem em 6.3?
- [ ] Carga DEMO 01 segue Pronta para expedição, com Confirmar saída desabilitado?
- [ ] Abas do navegador com nome de cliente real estão fechadas?

Teste feito neste ambiente, login demo, nas telas do roteiro: Cadastro Geral, Cliente 01 com Cliente e Embarcador marcados, DEMO 01, DEMO 02, 5.4, 5.5 e os dois BI. Nenhum nome real apareceu. A saída não foi confirmada. Pode apresentar.

## Se a demo sumir

No servidor, dentro da pasta `backend`, rode de novo:

`node scripts/seed_ambiente_demo.js`

O script só mexe no tenant demo. Se a Carga DEMO 01 já tiver saída confirmada, o script para e não recria a apresentação por cima. Aí a saída precisa ser reaberta antes de rodar o script de novo.
