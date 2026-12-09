# Gestão de Estoque — roteiro para estudar e apresentar

Data da prova: 06/12/2026. Suíte automática em `backend/test`, 15 arquivos, banco temporário criado e apagado pelo próprio teste. O banco operacional não foi usado.

Resultado: **109 testes. 101 passaram. 8 falharam.** Os 8 estão no mesmo ponto: ocupar um endereço. A causa é uma coluna de cor (`COR_SITUACAO`) que o serviço grava e o banco temporário do teste não criou. O script de produção que cria essa coluna é `backend/scripts/adicionar_wms_endereco_cena3d_postgres.sql`.

As linhas `ECONNREFUSED 127.0.0.1:1` no log são de propósito. O teste que não pode falar com o banco aponta a porta 1 para não encostar no operacional. Esses casos passaram.

Não rodei os arquivos soltos `backend/scripts/test_atlas_pay_*.js`, `backend/test_motivo.js` nem os `test_*.js` da raiz. Eles escrevem no banco operacional. Não são a suíte do estoque.

O manual aberto pelo botão **Manual operacional** descreve Recebimento, Acondicionamento do palete (mover, carga e sobra), Separação, Cargas, Expedição, Baixas, Inventário e Transferências. Crossdocking, Coletor e Endereços continuam fora desse manual.

No menu, Acondicionamento e Separação estão os dois com o número **5.3**.

---

## O que está na tela desta instalação

Isto não veio da suíte. Foi lançado no tenant **default**, com nome genérico, para você abrir e mostrar. A carga e a expedição que já existiam continuam. Atualize com Ctrl+F5.

Os arquivos que alimentam o ciclo novo estão em `docs/xml-apresentacao/`. A separação neste sistema não é XML: é o espelho de texto. Instalação usada: **default**, usuário **admin**.

| Arquivo | O que virou no banco |
|---|---|
| `nfe-entrada-000301.xml` | NF **000301**, encerrada, conferente Conferente 01. Fornecedor 01 vende para o Cliente 01. 48 un. do SKU 001 (lote PALETE-01, endereço 6, palete PLT000019) e 12 un. do SKU 002 (lote PALETE-02, endereço 11, palete PLT000020). Também ligada ao lote de crossdock **APRES-01** |
| `espelho-separacao-900001.txt` | Espelho 2, pedido **900001**, código OL-001, 6 unidades, sem coleta |
| `nfe-saida-000401.xml` | NF **000401**, emitente Cliente 01, entrega Destinatário 01. Está na **Carga XML 01** (carga 7), com rota calculada e viagem rascunho **16** |

CNPJ de teste, só desta apresentação: Cliente 01 `00000000000191`, Fornecedor 01 `00000000000272`, Destinatário 01 `00000000000353`, Cliente 02 `00000000000434`.

A saída de 6 unidades ainda não baixa o saldo oficial: isso continua na Expedição. O palete armazenado muda de endereço em **5.3.Acondicionamento**, aba **Mover palete**, com o mesmo PLT. Na montagem, **5.4.Cargas** atrela o palete que está subindo. Palete completo sai da posição. Se sobrar mercadoria, nasce outra etiqueta e a sobra volta à estrutura pela mesma aba Mover palete.

| Onde clicar | O que procurar |
|---|---|
| 5.1.Cadastros | Dono **Cliente 01** e **Cliente 02**. Nos outros botões: Armazém 01, Área 01, Doca 01, Grupo 01, Categoria 01, Produto Teste 001, Catálogo OL **OL-001**, de-para **FORN-001** |
| 1.0.Cadastro Geral | **Cliente 01**, com a marca de embarcador, e o ponto **Destinatário 01** |
| 5.2.Recebimento | NF **000101** ainda em operação (conferência pela metade) e NF **000102** encerrada |
| 5.3.Acondicionamento | Produto Teste 001 no primeiro endereço do galpão, lote L001, 4 unidades |
| 5.3.Separação | Espelho **01**, pedido ainda sem coleta |
| 5.4.Cargas | **Carga montagem 01** (rascunho). Dentro: parada, rota salva e o botão da viagem. A viagem rascunho é a **15** |
| 5.5.Expedição | A pendente que já estava na tela, e a **Carga expedida 01** com saída confirmada |
| 5.8.Baixas | Documento **APRES-001**, 1 unidade, motivo perda |
| 6.0.Inventário | Inventário geral em contagem, do Cliente 01 |
| 6.1.Transferências | 1 unidade do Cliente 01 para o Cliente 02, SKU 001 |
| 6.2.Valor Estoque | Cliente 01, saldo com preço de referência 12,50 |
| 6.3.Crossdocking | Lote **APRES-01**, nota 000101 ainda no recebimento |
| 6.5.Endereços | O galpão que já existia, com a ocupação nova do Produto Teste 001 |
| 7.1.Cobrança | Cliente 01, período deste mês. Armazenagem usa o snapshot de hoje. Expedição usa a carga já confirmada |
| 6.4.Coletor | Não há leitura gravada. O código de barras do Produto Teste 001 é 7890000000001 |

A viagem 15 entra na torre como programada, sem motorista. É o rascunho da carga de montagem.

---

## O que dizer na abertura

O estoque oficial é um número só, por empresa, dono e produto:

nota de entrada encerrada, na quantidade conferida, mais os movimentos (entrada, saída, baixa, transferência, ajuste).

Endereço, ocupação, lote de crossdock e coletor não entram nessa conta. Eles organizam. Não criam um segundo saldo.

O dia do operador: Recebimento, Acondicionamento, Separação, Cargas, Expedição. Crossdocking, Coletor e Endereços apoiam esse dia. Não substituem a Expedição.

Pessoa, documento, cidade, veículo, motorista e unidade de negócio ficam no **Cadastro Geral**. O WMS não copia essa ficha. Ele aponta para ela.

Cadastro WMS, vínculo com o Cadastro Geral e a viagem gerada pela carga **não têm suíte automática**. O texto abaixo é o que o código faz. Não é prova de clique.

---

## 5.1.Cadastros — tudo o que a tela tem

Menu **5.1.Cadastros**. A frase da própria tela: grava o dono, o produto e as regras que as outras telas usam. Cadastro errado espalha para recebimento, separação e saldo.

A ordem do operador, de cima para baixo:

1. **Dono do estoque.** Toda nota, espelho e produto fica preso a um dono. O CNPJ do dono é opcional no formulário, e precisa ser um CNPJ válido quando preenchido. Na importação de XML de produto, se o dono não for escolhido, o sistema acha o dono pelo CNPJ do emitente da nota.
2. **Produto**, no dono certo. Código, unidade, se controla lote e se controla validade. Sem a marca, a conferência não cobra lote nem validade. O mesmo código não se cadastra duas vezes no mesmo dono para “separar lote”. Lote fica na nota e na contagem. Inativar o produto não apaga saldo já gravado.
3. **De-para.** Liga o código que veio na nota do fornecedor ao código interno do dono. Sem isso o item cai no produto errado ou não entra.
4. **Grupo** e **Categoria.** Organizam filtro, separador e impressão. Não são saldo.
5. **Catálogo OL.** Aplica conservação e categoria a partir da planilha, depois de simular. Usa o mesmo dono do filtro. Não mistura seco com refrigerado ou congelado quando os dois estão definidos. Dá para aplicar em lote só o que tem confiança alta, no mesmo dono.
6. **Armazém**, **Área** e **Doca.** São do dono. Não são o endereço do galpão. O lugar do produto, quando existir, fica em **6.5.Endereços**.

O que esta tela não faz: não dá entrada de nota, não separa, não baixa saldo. Importar XML de produto não encerra o recebimento.

Na expedição, o emitente do XML de saída precisa ser o dono do estoque. Se o dono do cabeçalho da carga divergir do emitente das notas, a expedição bloqueia. Aí se altera o dono da carga ou se usa **Alinhar às NF**.

---

## Cadastro Geral — onde o WMS se apoia

O Cadastro Geral (menu **1.0**) é a ficha da pessoa e da unidade: documento, razão social, tipo (transportador, motorista, unidade de negócio e os demais), cidade, celular, e-mail, veículo rastreado, situação e aprovação do motorista. Dá para filtrar, incluir, baixar modelo, importar e gerar o link do motorista.

O WMS não substitui essa ficha. Os pontos de encontro são estes:

| Onde no estoque | O que lê no Cadastro Geral |
|---|---|
| Dono do estoque | CNPJ do dono comparado ao CNPJ do emitente da nota, na importação de produto |
| Nota de saída | Destinatário e local de entrega vêm do XML. O rótulo da carga usa o local de entrega, não o município do emitente |
| Parada da rota | O endereço de entrega do cadastro, com coordenada. Sem coordenada a parada não entra na rota |
| Embarque da viagem | Unidade de negócio do Cadastro Geral. Ao escolher, a rota usa a coordenada dessa ficha. Sem unidade, digita latitude e longitude |
| Crossdock, carreta | Embarcador é um cadastro com a marca de embarcador. Sem essa marca, a carreta não aceita |
| Viagem gerada | O contratador da viagem só é preenchido se o código do dono da carga for o mesmo número de um cadastro existente. Se não for, a viagem nasce sem contratador |

Pessoa, veículo e usuário não se apagam na limpeza de teste do estoque. Cidade e tipo de atividade também ficam.

Frase pronta: “O dono da mercadoria mora no estoque. A pessoa, o endereço com mapa e o embarcador moram no Cadastro Geral. A carga junta os dois.”

---

## Da carga programada até a viagem

Menu **5.4.Cargas**. A carga agrupa as notas de saída do dono. Há dois donos na mesma tela, e eles não são a mesma coisa:

- **Donos (NF)** é somente leitura. É o emitente das notas.
- **Dono** do cabeçalho é editável e é o que a expedição usa. Se divergir das notas, a expedição bloqueia.

A programação mostra, a partir das notas: quantidade de notas, paradas, unidades e peso. O peso é o peso do cadastro do produto no WMS vezes a quantidade da linha. Não é metro cúbico nem palete. Seco e refrigerado/congelado saem separados. Cobertura de peso 100% significa que toda linha achou peso no cadastro.

Com a expedição em andamento, a programação trava. Incluir ou tirar nota exige **Voltar para montagem**. Imprimir continua liberado.

A rota operacional planeja. Não altera expedição nem nota.

Ordem na tela:

1. Escolher a unidade de negócio do embarque, ou digitar a coordenada.
2. Dizer se o veículo retorna ao embarque no fim.
3. **Montar paradas** a partir das notas. Cada parada precisa bater com um endereço de entrega que tenha coordenada.
4. **Calcular rota** no roteirizador e salvar. Sem essa rota salva, a viagem não nasce.
5. **Gerar viagem (rascunho).**

O que a viagem recebe:

- Situação e tipo de viagem já cadastrados para a empresa. Se não houver tipo ou situação, a geração para.
- Roteiro montado com as paradas, reaproveitado quando o trajeto é o mesmo (mesmo embarque, mesma ordem, mesmo retorno).
- Distância em quilômetros, vinda da rota.
- Observação com o número da carga e o número da rota.
- Vínculo com a carga. Uma carga não fica com duas viagens ativas. Para gerar outra, a anterior precisa estar cancelada em Gerenciar Viagens.
- Abre em Gerenciar Viagens, ainda em rascunho.

O que a viagem não faz: não confirma saída, não mexe na nota, não põe motorista nem veículo sozinha, não tira a carga de “em expedição”.

Frase pronta: “A carga programa o peso e as paradas. A rota desenha o caminho. Gerar viagem só cria o rascunho na torre. Quem tira a mercadoria do estoque continua sendo a Expedição.”

---

## Crossdocking — o ponto que precisa ficar claro

O que está pronto e passou no teste:

- O lote agrupa notas de entrada que vão sair juntas.
- A mesma nota não fica em dois lotes ativos ao mesmo tempo.
- Dá para desvincular enquanto o lote não embarcou.
- A fase pode ser livre ou obrigar um passo de cada vez: recebimento, separação, pré-embarque, embarcado, encerrado.
- A carreta tem um modo só. Com nota vinculada, o modo não muda: blocado por produto ou separado por nota.
- Associar a carreta não cria carga nova, não cria cadastro e não confirma a saída.
- Confirmar a saída na Expedição marca a nota como saiu. Reabrir a expedição devolve a nota.
- A posição mostra a quantidade da nota que continua no lote, com o código do lote. Essa quantidade já está no saldo. Não soma de novo.
- Dois donos não se misturam. Quantidade zero ou negativa da conferência não vira selo de crossdock.
- Vincular, desvincular e trocar fase não geram movimento e não mudam a conferência.

O que não prometer:

- A mercadoria de crossdock **entra no saldo** quando a nota é encerrada no Recebimento. Não existe ainda o modo em que ela atravessa sem entrar no estoque.
- Não existe dividir a mesma nota: uma parte no lote e outra no armazém.
- Embarcar o lote **não baixa** o estoque. A saída é a confirmação da carga, na Expedição.
- O lote não é um endereço físico.

Frase pronta: “O crossdocking é a pasta da operação. A nota continua no estoque até a expedição confirmar a saída.”

---

## Menu, um por um

### 5.0.Painel

Não há teste de tela. Os números que o painel mostra saem das mesmas regras dos módulos: nota em operação ainda não entrou no saldo; nota encerrada já entrou; expedição pendente é saída não confirmada.

A home deste login pode dizer que nenhum programa `estoque-*` está liberado. O menu lateral lista as telas; o atalho da home só aparece com a permissão do usuário. Isso não é falha de saldo.

### 5.1.Cadastros

Sem suíte própria. O mapa completo está na seção **5.1.Cadastros — tudo o que a tela tem**, junto com o vínculo ao Cadastro Geral. O teste do coletor provou só isto: código de barras, código digitado e de-para respeitam a empresa e o dono.

### 5.2.Recebimento

Não há teste do clique em Importar XML. Há prova da regra de saldo:

- Nota aberta não entra no saldo. Nota encerrada entra uma vez.
- Reabrir tira a quantidade da nota. Movimento feito depois continua na soma.
- Quantidade conferida zero não aumenta o saldo. Quantidade negativa reduz.
- Outra empresa não entra na conta.

### 5.3.Acondicionamento

Três testes passaram, sem banco operacional:

- A confirmação é por nota, item, endereço e lote. Sem lote, a chave usa um lote único.
- A rota exige o tenant da sessão e a ocupação não grava um movimento de saldo.
- A visão do galpão leva lote, validade e as duas datas.

O teste de banco da ocupação, que é o que o acondicionamento grava, falhou nos casos abaixo.

### 5.3.Separação

Sem suíte do espelho OPL. O que existe, na posição, é: reserva do espelho não muda o saldo físico. Picking pendente no painel é o espelho das cargas em montagem, não o histórico de arquivos.

### 5.4.Cargas

Passou a parte ligada ao crossdock: a carreta não troca de modo com nota já vinculada, e a carga não cria expedição sozinha. Não há suíte da montagem na tela nem de **Gerar viagem (rascunho)**. Esse caminho está na seção **Da carga programada até a viagem**.

### 5.5.Expedição

Passou o efeito usado pelo crossdock: confirmar a saída marca a nota como saiu; reabrir devolve; isso não cria uma expedição paralela. A fórmula de saldo não passou a ler o lote. Não há suíte da tela de expedição (divergência, liberação, veículo, motorista).

### 5.8.Baixas / Perdas

Passou o teto: saldo zero, negativo ou inválido não libera quantidade. Saldo positivo continua limitado ao que existe.

### 5.9.Relatórios

Passou a posição em HTML e CSV: o selo de crossdock aparece sem trocar o saldo. Sem lote, o relatório não inventa lote. O selo de endereço mostra o que está endereçado, o que está sem endereço e a divergência, sem esconder o número do saldo.

### 6.0.Inventário

Sem suíte nesta rodada. O ajuste de inventário, no desenho, é movimento por produto. Não depende de endereço.

### 6.1.Transferências

Passou no banco temporário:

- Duas transferências ao mesmo tempo não consomem o mesmo saldo.
- A mesma chave não grava duas vezes.
- Cancelar gera o par inverso uma vez. Repetir não duplica.
- Dono de outra empresa não é alcançado.
- Transferir acima do disponível é recusado antes de gravar e na gravação.

### 6.2.Valor Estoque

Sem suíte. O valor lê o mesmo saldo oficial. Não tem regra própria nesta prova.

### 6.3.Crossdocking

Coberto na seção acima. Fase 1 (lote, vínculo, fase, carga opcional) e a classificação na posição passaram.

### 6.4.Coletor

Passou no banco temporário:

- Leitura por código de barras, código digitado e de-para, presos à empresa e ao dono.
- A leitura escolhe o item. Não devolve quantidade para gravar no lugar do operador.
- A mesma leitura não é aceita de novo.
- Código ambíguo não escolhe produto. Código desconhecido não grava.
- A sugestão de validade indica o lote que vence antes, com saldo. Dado incompleto é recusado.
- A sugestão não altera saldo, nota nem movimento.

### 6.5.Endereços

Passou o cadastro:

- Criar, editar, inativar e recusar código duplicado.
- Vários endereços no mesmo produto, consulta dos dois lados, donos separados.
- Endereço inativo continua visível e não aceita associação nova.
- Outra empresa não vê nem associa.
- Associar endereço não muda saldo físico nem disponível.
- O endereço não guarda quantidade nem lote. Isso evitaria um segundo saldo.
- A grade em massa numera ímpar à direita e par à esquerda.

Falhou a ocupação que distribui esse saldo no endereço. Detalhe abaixo.

### 7.1.Cobrança

Fora desta suíte. Não entra na apresentação de estoque.

---

## As 8 falhas

Arquivo: `backend/test/wms-fase5/ocupacao-banco-descartavel.test.js`.

Todas com o mesmo erro: a coluna `COR_SITUACAO` não existe na tabela de endereço do banco temporário. O serviço pinta o endereço ao alocar ou retirar (livre, ocupado). O teste monta um endereço sem essa coluna. O script de produção já sabe criá-la.

Casos que não rodaram até o fim por causa disso:

- Alocar não altera o saldo e a soma das ocupações fecha a quantidade sem endereço.
- Divergência negativa aparece na posição e bloqueia alocação nova.
- Dois donos da mesma empresa permanecem isolados.
- Duas empresas permanecem isoladas, e o corpo do pedido não escolhe a empresa.
- Capacidade, um produto por posição e um lote por posição são respeitados.
- A mesma chave não duplica, e a retirada não mexe no saldo nem no histórico.
- Quantidade positiva, zero e negativa continuam na fórmula, e o estoque antigo fica sem endereço.

No mesmo arquivo, passaram os casos que não gravam a cor: alocação acima do saldo recusada, endereço inativo ou bloqueado recusado, a fórmula não cita endereço, a posição não soma ocupação no saldo, e o selo não esconde o número.

Para a apresentação: a ocupação está no código e a regra de não mexer no saldo passou nos testes que não dependem da cor. A prova completa de alocar e retirar, no banco temporário, quebrou por coluna faltando no teste, não por um saldo que mudou.

---

## O que não prometer amanhã

- Mercadoria de crossdock fora do saldo, ou nota dividida entre lote e armazém.
- Embarcar o lote como se fosse a expedição.
- Putaway dirigido, picking por endereço e inventário por endereço.
- O coletor consumindo o lote sozinho. Ele sugere e preenche. Quem grava é a tela de conferência ou de separação.
- Que todas as telas do menu foram clicadas nesta prova. A suíte não abre o navegador.
- O manual operacional como mapa dos menus novos. Ele ainda não foi atualizado.
- Que gerar viagem confirma a saída ou coloca motorista. Ela só cria o rascunho na torre.
- Que o dono do estoque e a ficha do Cadastro Geral são o mesmo registro. O contratador da viagem só entra se o número do dono existir como cadastro.

---

## Ordem sugerida na demonstração

1. Cadastro Geral: a unidade de negócio e o endereço de entrega com coordenada. Sem isso a rota da carga não monta parada.
2. Cadastros WMS: dono, produto, de-para. Mostrar que armazém e doca não são o endereço do galpão.
3. Recebimento: nota encerrada entra no saldo. Nota em operação, não.
4. Endereços: o galpão organiza, o número do estoque não muda.
5. Acondicionamento: a nota encerrada ganha posição. Se a ocupação falhar na tela por script ainda não aplicado no servidor, dizer isso e não forçar.
6. Separação e Cargas: o espelho, o peso e as paradas. Gerar viagem só depois da rota salva, e dizer que o resultado é rascunho na torre.
7. Crossdocking: mostrar o lote e a frase da pasta. O embarcador sai do Cadastro Geral. Não mostrar como se a saída já tivesse acontecido.
8. Expedição: confirmar a saída é o que tira a mercadoria.
9. Coletor: leitura escolhe o produto. Não é um segundo estoque.

Se o atalho da home não listar os programas, abrir pelo menu lateral. A permissão do usuário é outro assunto. O saldo da empresa continua o dos cards.
