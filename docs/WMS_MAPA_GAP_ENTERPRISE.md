# Mapa de gap — WMS Enterprise para operador logístico (3PL)

**Data:** 08/12/2026  
**Base:** código em `backend/` (serviços, telas, scripts) e a suíte WMS do mesmo dia (109 testes, 109 passaram).  
**Para que serve:** trabalhar a evolução. Cada bloco diz o que já opera, o que está pela metade e o que ainda não existe.  
**O que este arquivo não é:** especificação de 1.500 regras, nem comparativo certificado com WMS de prateleira.

Documentos anteriores ficaram para trás em endereço, coletor, ocupação, acondicionamento e palete. Use este arquivo como quadro de trabalho. O plano de saldo e de fases continua em `docs/EVOLUCAO_WMS_PLANO_MESTRE.md`. O desenho de endereço e coletor continua em `docs/EVOLUCAO_WMS_ENDERECAMENTO_COLETOR_PROJETO.md`.

## Como ler o status

| Status | Significado |
| --- | --- |
| Operando | O bloco, no recorte que a operação usa, fecha no sistema. |
| Parcial | Existe peça real (tela, tabela ou regra). O catálogo de mercado pede mais do que isso. |
| Ausente | Não há fluxo. Cadastro solto ou coluna sem processo conta como ausente. |

Um bloco “Parcial” não é falha. A árvore pedida junta o que um WMS enterprise pode ter (300 a 1.000+ funções). O Atlas foi desenhado para o ciclo do operador: dono da mercadoria, NF-e, saldo, separação, carga, expedição e apuração do serviço.

## Veredito

Dos 43 blocos do catálogo:

| Status | Blocos |
| --- | --- |
| Operando | 2 — de-para e multiproprietário |
| Parcial | 33 |
| Ausente | 8 — agendamento de recebimento, reabastecimento, packing, serial, quarentena, kitting, VAS cobrado, automação de equipamentos |

A espinha que faz um 3PL faturar armazenagem e expedir pedido **já roda**:

```text
XML de NF-e de entrada
  → conferência (quantidade, lote, validade, fator)
  → encerramento = entrada do saldo do dono
  → separação por arquivo de pedido, com reserva
  → carga programada
  → expedição com ledger
  → baixa, transferência entre donos, inventário
  → apuração de armazenagem e de expedição (consulta e CSV)
```

O saldo oficial, usado por posição, reserva, valor e cobrança, continua este:

```text
saldo(tenant, dono, produto) =
  soma de qtdConvertida da conferência
  das NF-e com status ENCERRADA
  + soma de QTD em WMS_MOVIMENTO_ESTOQUE
```

Função: `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos` em `backend/services/wms-opl-cobertura-estoque.service.js`.

Endereço, lote, validade, palete e cross-dock **distribuem ou classificam** esse saldo. Nenhum deles entra na fórmula. Evolução nova preserva isso.

O que separa o Atlas de um WMS de 800 funções, hoje, são três frentes, nesta ordem:

1. **Chão de armazém dirigido** — tarefa de armazenagem, picking que consome o endereço, inventário do endereço, reabastecimento de picking.
2. **Contrato do operador** — cobrança por evento (recebimento, posição, picking, expedição), tabela por dono, serviço extra.
3. **Desenho fiscal brasileiro** — tipo de documento (remessa para armazenagem, retorno, conta e ordem, consignação, industrialização) como regra, não só CFOP gravado no XML.

Pátio, serial, kit, voice, RFID, sorter e robô ficam depois. Começar por eles não fecha o buraco que o depositante sente.

## Quadro dos 43 blocos

| # | Bloco | Status | O que o código faz hoje |
| --- | --- | --- | --- |
| 1 | Cadastros mestres | Parcial | Dono, produto, grupo, categoria, armazém, área, doca, depósito, endereço. Empresa, filial, transportadora e cliente de entrega vivem no cadastro geral e no TMS. |
| 2 | De-para de produtos | Operando | Três camadas: código da NF do fornecedor, código operacional com fator, código de estoque do dono. Vários códigos apontam para o mesmo SKU. |
| 3 | Agendamento de recebimento | Ausente | Não há janela, booking, fila de pátio nem reagendamento. |
| 4 | Recebimento | Parcial | Importação do XML da NF-e, chave única por tenant, encerrar e reabrir. Sem ASN, NFS-e, portaria, pesagem nem SEFAZ online. |
| 5 | Conferência de recebimento | Parcial | Quantidade, lote, validade e fator, com leitura opcional de código. Sem conferência cega como modo, amostragem, RFID ou OCR. |
| 6 | Identificação e etiquetagem | Parcial | CODE128 na conferência, etiqueta de saldo e etiqueta de palete (`PLT`) com reimpressão do mesmo código. Sem SSCC GS1 e sem driver Zebra/Argox. |
| 7 | Acondicionamento | Parcial | Fila do que a NF encerrada ainda não posicionou, sugestão de endereço e confirmação que gera palete. Sem reembalagem, stretch ou fracionamento como processo. |
| 8 | Putaway | Parcial | Sugestão ordena posição do mesmo produto, rua e capacidade livre. Não há tarefa, endereço fixo, ABC, peso nem compatibilidade química. |
| 9 | Controle de estoque | Parcial | Saldo por tenant, dono e SKU. Lote e validade ficam na conferência e na estimativa de shelf-life. O ledger não carrega lote, validade, endereço nem NF de origem. |
| 10 | Multiproprietário | Operando | O tenant é o operador. `WMS_DONO_ESTOQUE` é o dono da mercadoria. Dois donos podem usar o mesmo endereço físico. O saldo não se mistura. |
| 11 | Inventário | Parcial | Geral, inicial e cíclico por SKU (ABC, vencimento, giro, aleatório, conservação). Ajuste no ledger por produto. Endereço na linha do inventário antigo ainda é texto. |
| 12 | Movimentação interna | Parcial | Palete muda de endereço sem alterar o saldo oficial. Transferência entre donos altera propriedade e grava ledger. Sem compactação nem balanceamento de ruas. |
| 13 | Reabastecimento | Ausente | Não há mínimo e máximo, onda de reposição nem pulmão abastecendo picking. |
| 14 | Cross docking | Parcial | Lote agrupa NF-e, com fase, carga opcional e proteção contra a mesma NF em dois lotes abertos. A NF encerrada continua no saldo. Modo direto e híbrido (parte armazena, parte expede) não existem. |
| 15 | Picking | Parcial | Um arquivo de pedido vira espelho, item com quantidade coletada e reserva ao concluir. Estratégia discreta, ligada àquele layout. Sem onda, batch, cluster, zona, voice ou pick-to-light. |
| 16 | Separação | Parcial | Pedido do cliente via arquivo e via NF de saída (`xPed`). Sem ordem de kit, industrialização ou produção. |
| 17 | Consolidação | Parcial | A carga junta NF de saída, paradas e romaneio. Sem estação de consolidação nem fechamento de volume. |
| 18 | Packing | Ausente | A unidade logística aceita palete, caixa e volume no banco. Não há estação, caixa ideal nem cubagem de volume. |
| 19 | Expedição | Parcial | NF-e de saída, validação contra a separação, confirmar saída e estorno no ledger. CFOP fica gravado. Não há máquina de remessa, retorno simbólico, retorno físico, conta e ordem, consignação nem industrialização. |
| 20 | Conferência de expedição | Parcial | Divergência de NF × separação bloqueia a saída. Supervisor libera com permissão própria. Sem foto, conferência cega ou dupla conferência. |
| 21 | Carregamento | Parcial | Carga, peso de produto no resumo, paradas e rota. Sem cubagem de caminhão nem sequenciamento de entrega por baia. |
| 22 | Gestão de docas | Parcial | Cadastro de doca com marca de recebe e de expede. Sem agenda, check-in, fila ou ocupação ao vivo. |
| 23 | Gestão de transporte | Parcial no WMS, operando no TMS | O WMS gera rascunho de viagem a partir da carga. Romaneio, mapa, GPS do app e comprovante de entrega estão na torre e no app do motorista. Sem CT-e e sem MDF-e. |
| 24 | Gestão de avarias | Parcial | Baixa com motivo (avaria, vencido, perda, bonificação), documento e estorno. Sem foto, sem avaria por etapa e sem responsabilização. |
| 25 | Gestão de quebras | Parcial | A mesma baixa cobre perda. Sem apuração de furto, extravio ou consumo interno como processo separado. |
| 26 | Controle de validade | Parcial | Flags no produto, relatório de datas críticas, e-mail de vencimento, sugestão FEFO no picking e liberação de validade mínima no recebimento. A sugestão não consome o lote. Vencido não bloqueia a separação sozinho. |
| 27 | Controle de lotes | Parcial | Lote obrigatório na conferência quando o produto pede. Rastreio de origem e destino por lote, ponta a ponta, não fecha: a saída baixa o SKU. |
| 28 | Serialização | Ausente | “Série” no recebimento é a série da nota fiscal. Não há IMEI nem número de série do item. |
| 29 | Quarentena | Ausente | O endereço pode ser tipo `BLOQUEIO` ou `AVARIA`. Não há bloqueio de qualidade, fiscal, sanitário ou por cliente com fila de aprovação. |
| 30 | Kitting | Ausente | Sem montagem, desmontagem ou combo. |
| 31 | VAS | Ausente | Etiquetagem e acondicionamento existem como operação. Não há ordem de serviço cobrada (retrabalho, revisão, montagem). |
| 32 | Faturamento logístico | Parcial | Pico do snapshot diário × percentual do dono, mais valor das NF expedidas. CSV e tela. Sem preço por pallet, posição, m², m³, linha ou evento. |
| 33 | Billing automático | Parcial | Percentual no dono. Sem contrato versionado, tabela de tarifas, SLA nem título. Isso não é o Atlas Pay (o Pay cobra o uso da plataforma). |
| 34 | Torre de controle | Parcial | Painel do armazém com fila acionável (carga em montagem, picking pendente, expedição aberta). Torre de viagem, mapa e alertas estão no TMS. Sem três visões (operação, gerência, diretoria) do armazém. |
| 35 | KPIs | Parcial | Contadores do ciclo e relatórios (posição, movimento, shelf-life, demanda, divergência, saúde). Sem linhas/hora, OTIF, fill rate nem tempo de descarga. |
| 36 | Auditoria | Parcial | Usuário e data nos documentos, chave de idempotência, log de algumas alterações e auditoria de saúde do cadastro. Sem trilha antes/depois em todo campo. |
| 37 | Segurança | Parcial | Login, tenant, menu por atividade e permissões pontuais (liberar divergência, validade mínima, mistura de posição). Qualquer usuário do armazém alcança qualquer dono. Sem portal do depositante. |
| 38 | Integrações | Parcial | XML de arquivo, planilha de catálogo e TXT de pedido. Sem conector de ERP, marketplace ou hub de frete. |
| 39 | Automação | Ausente | Sem sorter, conveyor, shuttle, AGV, AMR, miniload ou robô. |
| 40 | Mobilidade | Parcial | Coletor em modo teclado nas telas de conferência, separação e coletor. App Android existente é o do motorista (TMS), não o do operador de armazém. |
| 41 | IA e avançados | Parcial | Sugestão de categoria de produto e sugestão de endereço no acondicionamento. Sem slotting, previsão de ocupação, previsão de ruptura ou balanceamento automático. |
| 42 | Funções avançadas de 3PL | Parcial | Multiempresa via tenant, vários donos, estoque no mesmo endereço, apuração diária por snapshot. Sem compliance Anvisa, MAPA, Suframa ou Receita como regra do WMS. |
| 43 | Rastreabilidade total | Parcial | Dá para responder dono, NF, produto, lote da entrada, operador do documento, carga e, pela ponte, a viagem. Não dá para responder doca, empilhadeira, endereço de cada unidade até a saída e o caminhão numa única consulta. |

## O que já é forte e o catálogo trata como detalhe

Estes pontos são o diferencial do Atlas para operador logístico. Evolução nova não os reescreve.

- **Dono separado do operador.** O tenant opera. O saldo é do dono. Emitente e destinatário ficam na nota. O CNPJ do destinatário pode sugerir o dono.
- **De-para em camadas.** Código do fornecedor na NF, código operacional com fator de conversão e código de estoque. O movimento grava sempre o produto de estoque.
- **NF-e como documento de entrada e de saída.** Chave única, conferência no JSON, encerrar gera saldo, reabrir tira da soma. A reabertura pede motivo e não apaga movimento posterior. Limitação aceita: o ledger ainda não aponta a NF de origem, então não dá para provar que uma saída consumiu aquela nota.
- **Separação com reserva.** Concluir o espelho reserva. Disponível = saldo − reserva. Há limpeza de reserva órfã.
- **Carga, divergência e ledger de saída.** Confirmar saída e estornar são append-only, com chave única por tenant.
- **Transferência de propriedade** entre donos, com estorno inverso.
- **Inventário que ajusta a diferença**, sem substituir o saldo no escuro.
- **Cross-dock como agrupamento operacional**, visível na posição, sem mudar a fórmula.
- **Galpão do tenant** (`WMS_DEPOSITO`) distinto do armazém cadastrado por dono. Dois donos no mesmo endereço. Ocupação com teto: quantidade alocada não passa do saldo oficial.
- **Palete com código estável**, mudança de endereço, ida para carga em montagem e sobra que volta à estrutura. Nada disso baixa o saldo oficial.
- **Cobrança do serviço separada da cobrança da plataforma.** Armazém apura o que o dono deve. Atlas Pay apura o que o tenant deve. As duas contas não se misturam.
- **Ponte com a torre.** Carga pode gerar rascunho de viagem com rota. Expedir carga não conclui viagem. Confirmar viagem não baixa estoque.
- **Multi-tenant.** Isolamento na aplicação, por sessão. Outro tenant não resolve produto, nota nem endereço.

## Detalhe dos blocos parciais que mais importam

### Cadastros (1)

Produto do dono hoje: código, nome, unidade, código de barras, NCM, peso, valor de referência, tipo de armazenagem (`SECO`, `REFRIGERADO`, `CONGELADO`), categoria, controle de lote, controle de validade, descartável.

Ainda sem campo de processo: peso líquido separado do bruto, cubagem, dimensões, fator de empilhamento, DUN, classe ABC, classe de risco, temperatura alvo, produto perigoso, shelf life em dias no cadastro (a validade entra na conferência).

Endereço hoje: depósito, código, setor, rua, módulo, nível, posição, tipo (`RECEBIMENTO`, `ARMAZENAGEM`, `PICKING`, `PULMAO`, `STAGING`, `EXPEDICAO`, `CROSSDOCK`, `AVARIA`, `BLOQUEIO`), situação, capacidade quantitativa, teto de peso e de volume (metadado, sem validação operacional no pacote de ocupação), monoproduto, monolote, código de barras e cena 3D.

Ainda sem: drive-in, flow rack, porta-palete e câmara fria como tipos próprios. Câmara fria cabe, se o cliente precisar, como tipo de armazenagem do produto mais endereço de pulmão ou armazenagem. Não criar tipo novo só para nomear.

### Recebimento e conferência (4 e 5)

O caminho diário é arquivo XML. O parser lê itens, CFOP, EAN e NCM. A conferência exige lote e validade quando o produto pede e a quantidade recebida é maior que zero. Encerrar não grava linha `ENTRADA_NF` no ledger. O saldo nasce do JSON encerrado.

Fora do caminho: agendamento, doca obrigatória, ASN, entrada sem nota como tipo, devolução e importação como fluxos próprios. Uma NF comum consegue representar esses casos só se alguém operar assim na prática. O sistema não distingue o tipo.

### Endereço, acondicionamento, putaway e palete (7, 8 e 12)

Estado em 08/12/2026, no código:

- Depósito e endereço do tenant.
- Ocupação por dono, produto, lote e quantidade. `sem_endereco = saldo oficial − alocado`.
- Acondicionamento lista o pendente da NF encerrada e confirma a alocação. A etiqueta nasce nessa confirmação.
- Sugestão de posição prefere endereço que já tem o mesmo produto e, em seguida, rua e capacidade livre. Com filtro, lista até 500. Sem filtro, até 5.
- Palete armazenado pode mudar de endereço, entrar em carga em montagem ou gerar sobra.

O que falta para o operador de empilhadeira trabalhar só no coletor:

- Tarefa com dono da tarefa, início, confirmação e idempotência (`WMS_TAREFA_ENDERECO` está desenhada e não implementada).
- Putaway que nasça sozinho ao encerrar a NF, em modo opcional.
- Movimentação interna como tarefa, não só como ação de palete na tela.
- Picking que leia o endereço e baixe a ocupação daquele lugar.
- Inventário cujo alvo seja o endereço.

Enquanto isso não existir, encerrar NF, reservar, expedir, baixar e transferir continuam válidos sem endereço. Quem não usa posição opera como antes.

### Cross-dock (14)

Operável como lote: criar, vincular pela chave, desvincular antes de embarcado, fase opcional em sequência, carga opcional, tela própria e classificação na posição.

Ainda em aberto, e é decisão de negócio antes de código: mercadoria de cross-dock direto **entra no saldo ou não**. Sem essa resposta, não se tira NF da fórmula. Híbrido (parte da quantidade armazena, parte expede) também espera essa decisão. A fase do lote não bloqueia separação nem expedição.

### Picking e expedição (15, 19, 20, 21)

O pedido entra por arquivo texto no layout que a operação já usa. Outro layout, quando existir amostra, vira adaptador para as mesmas tabelas. Não se cria um segundo picking.

A saída confirma por NF e por carga. Divergência bloqueante exige permissão `wms-expedicao-liberar-divergencia`. O rascunho de viagem só nasce se a rota da carga estiver calculada.

Packing no meio desse fluxo travaria quem expede por NF. Volume rastreável, se entrar, é documento opcional da carga. Confirmar saída segue válida sem volume.

### Validade e lote (26 e 27)

FEFO de verdade (a separação só sai do lote que vence antes) exige saldo por lote imutável. Hoje o shelf-life rateia o saldo do SKU. O serviço avisa que isso não substitui contagem física por lote. A sugestão no picking lista e não grava.

Próximo passo seguro, se o cliente pedir: continuar sugerindo. O passo que muda a operação (recusar lote vencido na separação, consumir lote no ledger) é decisão explícita, com colunas novas. Não se enfia lote na chave de idempotência que já existe.

### Cobrança (32 e 33)

O que apura hoje:

- Armazenagem: pico do valor de estoque no período × percentual do dono. Depende do snapshot diário.
- Expedição: valor das NF de saída expedidas no período.

O que o operador de mercado cobra e aqui não há tabela: pallet-dia, posição ocupada, m², m³, peso, volume, pedido, linha, recebimento, movimentação, picking. Serviço extra (VAS) também não gera linha.

Quando houver preço, a linha nova entra no mesmo serviço de apuração e no CSV. Não grava título no Atlas Pay. NFS-e do serviço fica fora até o comercial definir tomador, preço e sistema fiscal.

### Torre, KPI e rastreio (34, 35, 43)

O painel do WMS responde “o que está parado agora”: carga em montagem, espelho sem picking ligado a essa montagem, expedição iniciada e não confirmada.

Ainda não responde, em segundos, a pergunta completa do catálogo (doca, empilhadeira, endereço de cada unidade, caminhão e transportadora na mesma ficha). Parte da resposta já está espalhada: NF e conferente no recebimento, operador no documento, palete com endereço e NF, carga com viagem rascunho, app com GPS e comprovante. Falta a ficha única.

KPIs de produtividade (linhas por hora, pedidos por hora, tempo de descarga, OTIF, fill rate, acuracidade de inventário) não têm medição. Dá para nascer em cima dos horários que os documentos já gravam, sem hardware novo.

## O que fica de fora desta fila

Estes itens existem em WMS de mil funções. Não entram enquanto as três frentes da seção Veredito não andarem.

- RFID, OCR, voice picking, pick-to-light, put-to-light.
- Sorter, esteira, shuttle, AGV, AMR, miniload, robô.
- Portal do depositante e usuário limitado a um dono (só quando existir login de cliente).
- Marketplace e hub de frete.
- CT-e e MDF-e dentro do WMS. Emissão fiscal de transporte é outro produto. O TMS já cobre viagem, rastreio e comprovante.
- Anvisa, MAPA, Suframa e Receita como motor de bloqueio. Quando um cliente exigir, vira regra de quarentena da frente de lote, não um módulo solto.
- Classe de risco, produto perigoso e temperatura como estratégia de putaway. O tipo seco, refrigerado e congelado já existe no produto.

## Backlog de trabalho

Marque aqui. Uma onda por vez. Diff que mexe em saldo não mexe em cross-dock no mesmo pacote, e o contrário também.

Regra de cada entrega:

- O fluxo antigo continua válido sem preencher o campo novo.
- Script SQL idempotente em `backend/scripts/`, quando nascer tabela ou coluna.
- Teste que recusa o banco operacional.
- Tela no padrão atual do módulo (filtros, overlay com dois frames antes do fetch, dark mode sem fundo branco).

### Onda 0 — já no código, não refazer

- [x] De-para, recebimento XML, conferência, saldo por dono
- [x] Separação por arquivo, reserva, carga, expedição, divergência
- [x] Inventário geral e cíclico por SKU, baixa, transferência entre donos
- [x] Apuração de armazenagem e expedição
- [x] Cross-dock em lote, sem tirar NF do saldo
- [x] Coletor por teclado e sugestão FEFO sem consumo
- [x] Depósito, endereço, ocupação, acondicionamento, etiqueta e movimentação de palete
- [x] Rascunho de viagem a partir da carga

### Onda 1 — chão dirigido

Objetivo: o operador confirma tarefa no coletor e a ocupação acompanha, sem trocar a fórmula do saldo.

- [ ] Tarefa de endereço (quem, o quê, de onde, para onde, confirmação, repetir não duplica)
- [ ] Putaway opcional ao encerrar a NF, usando a sugestão que já existe
- [ ] Picking que lê endereço e quantidade e, depois da reserva oficial, reduz a ocupação daquele lugar
- [ ] Inventário cíclico com critério por endereço, ao lado dos critérios atuais
- [ ] Coletor em tela de uma mão, ainda como teclado. Câmera fica para o passo seguinte
- [ ] Ficha de rastreio só leitura: NF, lote, palete, endereço, operador, carga, viagem

Não fazer nesta onda: saldo oficial por endereço, consumo de lote no ledger, bloquear expedição sem palete.

### Onda 2 — contrato do operador

Objetivo: a apuração explicar a conta do jeito que o contrato comercial fala.

- [ ] Eventos contáveis em cima do que já acontece: NF encerrada, linha separada, palete-dia ou posição-dia a partir da ocupação, NF expedida
- [ ] Tabela de preço por dono, opt-in. Quem não tem tabela continua no percentual atual
- [ ] Linha de cross-dock no CSV, só se o contrato tiver preço
- [ ] VAS como evento manual com quantidade e tarifa, sem virar movimento de estoque

Não fazer nesta onda: boleto, NFS-e, lançamento no Atlas Pay.

### Onda 3 — pátio e doca

Objetivo: saber quem chega e em qual doca, sem impedir encerrar NF nem confirmar saída.

- [ ] Agenda ligada à doca já cadastrada e, se houver, à carga ou ao lote de cross-dock
- [ ] Check-in e check-out de veículo
- [ ] Atraso e reagendamento

Não fazer nesta onda: portaria com cancela, pesagem integrada, doca obrigatória no recebimento.

### Onda 4 — documento fiscal do 3PL

Objetivo: a NF deixar de ser “entrada genérica” e passar a ter tipo operacional.

Só começa com a lista fechada pelo comercial e pelo fiscal. CFOP gravado não vira regra sozinho.

- [ ] Tipo no documento: armazenagem comum, remessa para armazenagem, retorno, devolução, conta e ordem, consignação, industrialização, transferência entre filiais
- [ ] Efeito de cada tipo no saldo, escrito antes do código. O default do tipo “armazenagem comum” permanece o de hoje
- [ ] Cross-dock direto, se a decisão da Onda 0 em aberto for “não entra no saldo”, como marca na NF, nunca como mudança da fórmula das NF antigas

Decisão ainda aberta, herdada do plano mestre: mercadoria de cross-dock direto entra no saldo ou não. Sem resposta, a Onda 4 não mexe na fórmula.

### Onda 5 — lote que a separação obedece

Só com pedido explícito de FEFO operacional.

- [ ] Saldo por lote como detalhe oficial, conciliado com o saldo do SKU
- [ ] Separação sugere e, se o parâmetro do dono pedir, recusa lote vencido
- [ ] Reabertura de NF com rastro `ENTRADA_NF` só em encerramento novo, como na seção 13.5 do plano mestre

Não preencher o passado por FIFO imaginário. Movimento antigo continua sem NF de origem.

### Estacionado

- [ ] Packing e SSCC
- [ ] Kitting
- [ ] Serial e IMEI
- [ ] Quarentena com aprovação
- [ ] Reabastecimento mínimo e máximo
- [ ] Voice, luz, RFID, automação
- [ ] Portal do depositante
- [ ] Conector de ERP, marketplace e hub de frete
- [ ] CT-e e MDF-e
- [ ] NFS-e da armazenagem

## Mapa rápido: pergunta do depositante → onde está

| Pergunta | Onde responder hoje | Limite |
| --- | --- | --- |
| De quem é este estoque? | Posição de estoque, filtro do dono | Por SKU |
| Quanto entrou nesta NF? | Recebimento, conferência da nota | Enquanto a nota está encerrada |
| Qual lote e qual validade entraram? | Conferência e relatório de datas críticas | A saída não consome esse lote |
| Onde está fisicamente? | Endereços, ocupação, palete | Só o que foi acondicionado |
| O que está separado e ainda não saiu? | Reserva da separação e disponível na posição | Reserva é do espelho, não do endereço |
| O que já saiu? | Expedição e movimento `EXPEDICAO_SAIDA` | Por SKU e por carga, sem ponte para a NF de entrada |
| Quanto cobrar de armazenagem? | Cobrança operacional | Pico de valor × percentual |
| Em qual caminhão foi? | Carga e, se gerado, rascunho de viagem na torre | A viagem não baixa estoque |

## Como atualizar este arquivo

Quando uma onda entregar:

1. Mover o item para a Onda 0, com a data.
2. Ajustar a linha do quadro dos 43. Não subir o bloco inteiro para Operando se só uma função entrou.
3. Registrar o script SQL que o outro servidor precisa rodar.
4. Não apagar a fórmula do saldo desta página se ela não mudou.

Quando uma decisão de negócio fechar (cross-dock direto, FEFO que consome, preço por evento), escrever a decisão em uma linha na onda correspondente antes de implementar.
