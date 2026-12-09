# Auditoria funcional do WMS — Atlas Cargo

**Data:** 08/12/2026  
**Papel:** arquitetura de WMS para operador logístico, armazém geral e operação multicliente.  
**Escopo:** diagnóstico. Este documento não altera código, banco nem menu.  
**Evidência:** rotas em `backend/routes/wms-*.js`, serviços `backend/services/wms-*.js`, telas em `backend/public/modulos/estoque*`, scripts `backend/scripts/*wms*`, jobs carregados em `backend/server.js`, suíte descrita em `docs/WMS_BATERIA_TESTES_20261208.md` (109 testes, 109 passaram).  
**O que não foi feito nesta passagem:** contagem de linhas em produção, prova de cada script já aplicado em servidor remoto, teste de tela ponta a ponta. Onde o repositório não prova um fato de banco operacional, o texto diz isso.

Quadro de trabalho complementar, com caixas por onda: `docs/WMS_MAPA_GAP_ENTERPRISE.md`. Esta auditoria é o parecer. O mapa é a lista para executar depois.

---

## Visão geral

O Atlas Cargo é um monolito Node (Express) com telas HTML no mesmo processo e PostgreSQL. O WMS nasceu dentro da operação de um operador logístico e convive com um TMS (viagem, mapa, app do motorista, comprovante).

O produto que já funciona é este ciclo:

```text
XML de NF-e de entrada
  → conferência (quantidade, lote, validade, fator)
  → encerramento
  → saldo do dono
  → separação por arquivo de pedido, com reserva
  → carga programada e romaneio
  → expedição com ledger
  → baixa, transferência entre donos, inventário
  → apuração de armazenagem e de expedição
```

O tenant é o operador. `WMS_DONO_ESTOQUE` é o proprietário da mercadoria. Dois donos podem ocupar o mesmo endereço. O saldo não se mistura.

Saldo oficial, usado por posição, reserva, valor e cobrança:

```text
saldo(tenant, dono, produto) =
  soma de qtdConvertida da CONFERENCIA_JSON
  das NF-e com ST_RECEBIMENTO = 'ENCERRADA'
  + soma de QTD em WMS_MOVIMENTO_ESTOQUE
```

Função: `saldoPorCdProdutoRecebimentoEncerradoMaisMovimentos`.

Endereço, palete, lote, validade e cross-dock classificam ou distribuem esse número. Não são a fonte. Essa decisão é o que mantém a operação estável e, ao mesmo tempo, o principal limite para um WMS enterprise de endereço.

**Score desta auditoria: 1,7 em 4,0** (34 pontos em 80, vinte módulos). Leitura: o ciclo diário do 3PL funciona. O chão dirigido, o contrato comercial por evento e o desenho fiscal brasileiro ainda não estão no nível de um WMS de prateleira.

| Faixa | Leitura |
| --- | --- |
| 0 | Não existe |
| 1 | Existe em parte |
| 2 | Funciona no recorte que a operação usa |
| 3 | Maduro para o 3PL, com regra fechada e borda tratada |
| 4 | Enterprise (estratégia, contrato, fiscal, automação, portal) |

Nenhum módulo chegou a 4. Dois chegaram a 3: de-para e multiproprietário.

---

## Etapa 1 — Inventário de módulos

Menus WMS encontrados: Painel (`estoque`), Cadastros, Recebimento, Acondicionamento, Separação, Cargas, Expedição, Baixas, Relatórios, Inventário, Transferências, Valor, Cobrança, Crossdocking, Coletor, Endereços.

Autenticação: os routers WMS usam `towerAuthAndTenant`. A suíte da fase 0 confere isso nos treze routers daquele pacote. Endereço, ocupação e acondicionamento seguem o mesmo middleware nos arquivos de rota.

### Cadastros

| | |
| --- | --- |
| Status | Funciona para dono, produto, grupo, categoria, armazém, área, doca, depósito e endereço. |
| Cobertura | Cerca de metade do catálogo mestre enterprise. Falta árvore de embalagem, série, ABC cadastral, cubagem, DUN, classe de risco. |
| Telas | `estoque-cadastros-wms`, `estoque-enderecos` |
| APIs | `/api/wms/donos-estoque`, `armazens`, `areas`, `docas`, `grupos-produto`, `categorias-produto`, `produtos-dono`, `de-para-produto`, `produtos-operacionais`, `depositos`, `enderecos` |
| Entidades | `WMS_DONO_ESTOQUE`, `WMS_PRODUTO_DONO`, `WMS_GRUPO_PRODUTO`, `WMS_CATEGORIA_PRODUTO`, `WMS_ARMAZEM`, `WMS_AREA`, `WMS_DOCA`, `WMS_DEPOSITO`, `WMS_ENDERECO` |
| Riscos | Dois modelos de lugar: armazém preso ao dono e depósito do tenant. Área e doca não entram no putaway. |

Empresa, filial, transportadora e cadastro de cliente de entrega estão no cadastro geral e no TMS, fora do menu WMS.

### De-para

| | |
| --- | --- |
| Status | Operando. É um dos dois módulos maduros. |
| Cobertura | Código do fornecedor na NF, código operacional com fator, código interno de estoque. Vários códigos para o mesmo SKU. |
| Telas | Cadastros WMS |
| APIs | `/api/wms/de-para-produto`, `/api/wms/produtos-operacionais`, resolução em recebimento e inventário (`wms-resolver-codigo-estoque.service.js`) |
| Entidades | `WMS_DEPARA_PRODUTO`, `WMS_PRODUTO_OPERACIONAL`, `WMS_PRODUTO_DONO` |
| Riscos | Movimento sempre no produto de estoque. Código operacional sem fator certo desvia quantidade. Há scripts de unificação de SKU duplicado, sinal de que a importação já gerou duplicata. |

### Recebimento e conferência

| | |
| --- | --- |
| Status | Funciona para XML de NF-e, conferência e encerramento. |
| Cobertura | Entrada fiscal por arquivo XML. Sem agendamento, booking, ASN, portaria, pesagem, conferência cega como modo, inspeção, amostragem e quarentena. |
| Telas | `estoque-recebimento`, campo de coletor na conferência |
| APIs | `POST /api/wms/recebimento/importar-xml`, documentos, conferência, encerrar, reabrir, coletor-codigo, resolver-codigo |
| Entidades | `WMS_NFE_ENTRADA` (linhas em `LINHAS_JSON` e `CONFERENCIA_JSON`), `WMS_RECEBIMENTO_LIBERACAO_VALIDADE` |
| Riscos | Encerrar não grava ledger. Reabrir tira a quantidade da soma e não estorna movimento. O ledger não aponta a NF. Chave única por tenant evita nota duplicada. |

### Etiquetagem

| | |
| --- | --- |
| Status | Parcial. |
| Cobertura | CODE128 na conferência, etiqueta de saldo, etiqueta de palete com código `PLT` estável na reimpressão. Sem SSCC GS1, QR de processo e sem fila de impressora Zebra, Argox, Datamax ou TSC. |
| Telas | Recebimento, Acondicionamento, relatórios de saldo |
| APIs | `/api/wms/acondicionamento/etiquetas-palete`, `GET /api/wms/paletes/:codigo` |
| Entidades | `WMS_UNIDADE_LOGISTICA`, `CODIGO_BARRAS` em produto e em endereço |
| Riscos | Palete é rótulo da confirmação. A ocupação do endereço pode somar quantidade sem guardar qual palete. Os dois podem divergir se a operação misturar alocação direta e etiqueta. |

### Acondicionamento, endereço e putaway

| | |
| --- | --- |
| Status | Parcial. Cadastro e distribuição existem. Tarefa dirigida não. |
| Cobertura | Depósito, rua, módulo, nível, posição, tipo de endereço, capacidade quantitativa, sugestão (mesmo produto, depois rua e capacidade livre), alocar e retirar. Sem endereço fixo, ABC, peso como regra, compatibilidade, FIFO, LIFO e FEFO de guarda. |
| Telas | `estoque-enderecos` (inclui cena 3D), `estoque-acondicionamento`, `estoque-coletor` |
| APIs | `/api/wms/depositos`, `/api/wms/enderecos`, `/api/wms/ocupacao/*`, `/api/wms/acondicionamento/pendentes`, `/api/wms/paletes/mover`, `/api/wms/paletes/reacondicionar` |
| Entidades | `WMS_DEPOSITO`, `WMS_ENDERECO`, `WMS_PRODUTO_ENDERECO`, `WMS_OCUPACAO_ENDERECO`, `WMS_MOVIMENTO_ENDERECO`, `WMS_UNIDADE_LOGISTICA` |
| Riscos | `sem_endereco = saldo oficial − alocado`. Se o saldo cai e ninguém indica o endereço, a divergência fica visível e a ocupação não é apagada. Putaway não nasce sozinho ao encerrar a NF. Peso e volume máximos são metadado, sem validação operacional. |

### Estoque e multiproprietário

| | |
| --- | --- |
| Status | Multiproprietário maduro. Estoque físico por SKU funciona. Estoque por lote e por endereço não é oficial. |
| Cobertura | Saldo por tenant, dono e produto. Estoque de terceiro é o caso nativo. Estoque próprio, consignado e “do fornecedor” não são tipos. Segregação lógica sim. Segregação física é opcional, pelo endereço, sem trava de galpão por dono. |
| Telas | Relatórios (posição), Valor, Transferências |
| APIs | Posição, movimento, transferências, reservas |
| Entidades | `WMS_MOVIMENTO_ESTOQUE`, `WMS_ESTOQUE_SNAPSHOT_DIARIO`, `WMS_RESERVA_ESTOQUE_OPL`, `WMS_TRANSFERENCIA_DONO` |
| Riscos | Duas fontes: JSON encerrado e ledger. Entrada não passa pelo ledger. Reserva de picking não trava o saldo com `FOR UPDATE`. Baixa confirma a quantidade do preview. Transferência trava com advisory lock. |

### Inventário

| | |
| --- | --- |
| Status | Funciona no corte por SKU. |
| Cobertura | Ver seção de processo. Ajuste `INVENTARIO_AJUSTE` por produto. Contagem por lote fica em tabela de apoio. Endereço na linha antiga é texto. |
| Telas | `estoque-inventario` |
| APIs | `/api/wms/inventario`, lista cíclica, cíclico, importar CSV, encerrar, cancelar, reativar, recontar, aprovar, dividir linha |
| Entidades | `WMS_INVENTARIO`, `WMS_INVENTARIO_LINHA`, `WMS_INVENTARIO_SALDO_LOTE` |
| Riscos | Encerrar inventário não mexe na ocupação. Contagem física por endereço pode divergir do saldo oficial sem o sistema acusar o lugar. |

### Picking e separação

| | |
| --- | --- |
| Status | Funciona no modo discreto, por arquivo de pedido. |
| Cobertura | Um layout de arquivo vira espelho, item com quantidade coletada, reserva ao concluir. Sem batch, zona, onda, cluster, voice e luz. |
| Telas | `estoque-separacao` |
| APIs | `/api/wms/separacao/opl/importar`, picking, reservas, cobertura, romaneio, sugestão FEFO, coletor |
| Entidades | `WMS_OPL_ARQUIVO`, `WMS_OPL_PEDIDO`, `WMS_OPL_ITEM`, `WMS_RESERVA_ESTOQUE_OPL`, `WMS_OPL_LIBERACAO_COBERTURA` |
| Riscos | O formato é o da operação que já usa o arquivo. Outro cliente exige adaptador para as mesmas tabelas. FEFO lista e não consome. Liberar cobertura sem saldo pede permissão. |

### Cross-dock

| | |
| --- | --- |
| Status | Funciona como operação planejada em lote. Puro e híbrido não. |
| Cobertura | Lote, vínculo de NF, fase opcional, carga opcional, romaneio de cross-dock, conferência por SKU do lote, separação do romaneio, ligação com carga de saída. A NF encerrada continua no saldo. |
| Telas | `estoque-crossdock` e painel no recebimento |
| APIs | `/api/wms/recebimento/crossdock/lotes` e rotas de romaneio, SKU, separação e saída |
| Entidades | `WMS_CROSSDOCK_LOTE`, `WMS_CROSSDOCK_LOTE_NFE`, `WMS_CROSSDOCK_ROMANEIO`, `WMS_CROSSDOCK_ROMANEIO_NFE`, `WMS_CROSSDOCK_CONF_SKU`, `WMS_CROSSDOCK_SEPARACAO`, `WMS_CARGA_PROGRAMADA_ROMANEIO` |
| Riscos | Fase do lote não bloqueia separação nem expedição de estoque. Tratar cross-dock como “não entra no saldo” mudaria a fórmula. Essa decisão ainda está aberta. Há um segundo fluxo de separação, paralelo ao arquivo de pedido. |

### Carga, expedição e doca

| | |
| --- | --- |
| Status | Carga e expedição funcionam. Doca é cadastro. Packing não existe. |
| Cobertura | NF de saída por XML, montagem, validação NF × separação, divergência com supervisor, confirmar saída, estorno, romaneio, rota, rascunho de viagem. Sem cubagem de caminhão, foto, conferência cega e agenda de doca. |
| Telas | `estoque-cargas`, `estoque-expedicao` |
| APIs | `/api/wms/cargas/programadas`, validar, romaneio, rota, viagem-rascunho, paletes na carga; `/api/wms/expedicao/cargas/:id/iniciar`, `confirmar-saida`, `reabrir` |
| Entidades | `WMS_NFE_SAIDA`, `WMS_CARGA_PROGRAMADA`, `WMS_CARGA_PROGRAMADA_NFE`, `WMS_CARGA_VALIDACAO`, `WMS_CARGA_VALIDACAO_ITEM`, `WMS_SEPARACAO_PEDIDO_ITEM`, `WMS_EXPEDICAO_CARGA`, `WMS_EXPEDICAO_LIBERACAO_DIVERGENCIA`, `WMS_CARGA_ROTA_OPERACIONAL`, `WMS_CARGA_ROTA_PARADA`, `WMS_DOCA` |
| Riscos | Expedir carga não conclui viagem. Confirmar viagem não baixa estoque. Doca não é exigida. `WMS_DOCA` não aponta para `WMS_DEPOSITO`. |

### Avarias, quebras e qualidade

| | |
| --- | --- |
| Status | Baixa funciona. Quarentena como bloqueio não existe. |
| Cobertura | Motivos: vencido, avaria, perda, quebra, recall, consumo interno, furto, extravio, contaminação, cadeia de frio, embalagem violada, qualidade, segregado, doação, amostra, bonificação e outros. Documento, estorno e teto pelo saldo. Sem foto, sem inspeção e sem fila de aprovação. “Segregado” dá baixa. Não deixa o item bloqueado no estoque. |
| Telas | `estoque-baixas`, atalho no relatório de datas críticas |
| APIs | `/api/wms/baixas`, preview, confirmar, estorno, motivos |
| Entidades | `WMS_MOTIVO_BAIXA`, `WMS_BAIXA_ESTOQUE`, `WMS_BAIXA_ESTOQUE_LINHA` |
| Riscos | Catálogo de motivo é global, sem `TENANT_ID`. Ajuste de inventário é outro caminho. Os dois mexem no mesmo saldo por vias diferentes, o que é correto se a operação não usar um no lugar do outro sem critério. |

### Billing

| | |
| --- | --- |
| Status | Apuração parcial. Não é faturamento. |
| Cobertura | Pico do snapshot diário × percentual do dono, mais valor das NF expedidas. CSV. Sem pallet, posição, m², m³, peso, recebimento, movimentação, separação, SLA, contrato e NFS-e. |
| Telas | `estoque-valor`, `estoque-cobranca` |
| APIs | `/api/wms/dashboard/valor-estoque`, `cobranca-operacional` e CSV |
| Entidades | `WMS_ESTOQUE_SNAPSHOT_DIARIO`, percentual no dono. Sem tabela de tarifa. |
| Riscos | Misturar esta conta com Atlas Pay lança serviço logístico na cobrança da plataforma. O job de snapshot existe no `server.js`. Sem snapshot no período, a armazenagem sai zerada e a tela avisa. |

### Relatórios, painel e KPI

| | |
| --- | --- |
| Status | Relatórios do ciclo funcionam. KPI de produtividade não. |
| Cobertura | Posição, movimentação, separação, demonstrativo, datas críticas, conversão de embalagem, NF × separação, divergência de expedição, auditoria de saúde, demanda do dia. Painel com fila: carga em montagem, picking pendente dessa montagem, expedição aberta. BI de volume e cenário-base. Sem linhas/hora, OTIF, fill rate, ocupação percentual gerencial, giro e tempo de descarga. |
| Telas | `estoque`, `estoque-relatorios` |
| APIs | `/api/wms/relatorios/*`, `/api/wms/dashboard/resumo`, `/api/wms/auditoria-saude`, `/api/wms/bi/*` |
| Entidades | Leitura das tabelas operacionais. Log: `WMS_RELATORIO_VENCIMENTO_ENVIO`, `WMS_SHELF_APONTADO`, `WMS_CATEGORIA_SUGESTAO_JOB_LOG` |
| Riscos | Teto de linhas no movimento. Posição e fórmula oficial já foram alinhadas (quantidade zero e negativa da conferência entram). Impressão de saldo teve aba em branco numa olhada de tela em 08/12. Isso não entrou na suíte dos 109. |

### Segurança

| | |
| --- | --- |
| Status | Funciona para operador do armazém. |
| Cobertura | Login JWT, tenant da sessão, menu por atividade. Permissões extras: liberar divergência de expedição, reabrir expedição, liberar validade mínima, liberar cobertura de picking, liberar mistura de posição. Sem grupo de depositante, sem filtro obrigatório por dono e sem segregação por galpão. |
| Telas | Usuários e tipos de atividade (sistema), não um módulo de perfil WMS. |
| APIs | Middleware global e checagem pontual de programa. |
| Entidades | `TIPOATIVIDADE`, `USUARIOATIVIDADE` |
| Riscos | Qualquer usuário com o menu WMS alcança qualquer dono do tenant. Isolamento é de aplicação, sem RLS no Postgres. |

### Integrações e jobs

| | |
| --- | --- |
| Status | Arquivo e ponte interna. Sem conector de ERP. |
| Cobertura | XML NF-e entrada e saída, TXT de pedido, planilha de catálogo e de preço. TMS: `POST .../viagem-rascunho` cria rascunho em `VIAGEMMESTRE`. Sem SAP, Totvs, Senior, Dynamics, EDI, marketplace e hub de frete como adaptador nomeado. |
| Jobs no processo | Vencimento (e-mail), sugestão de categoria, snapshot de valor, sincronismo de ledger de expedição na subida. Também há scripts `npm run wms:*` manuais. |
| Riscos | O sincronismo de ledger existe porque a saída já precisou de reparo. É ferramenta de conciliação, não prova de que toda expedição antiga nasceu consistente. |

---

## Etapa 2 — Banco

O esquema WMS não nasce inteiro em `script_db_postgres.sql`. Nasce em dezenas de scripts idempotentes em `backend/scripts/`. O arquivo base só complementa colunas de endereço quando as tabelas já existem. A bateria de 08/12 viu, no `atlas_cargo_prd` local, as colunas de ocupação, cross-dock, recebimento, expedição, baixa e inventário. `SISTEMA_DEPLOY_SCRIPT` estava vazia: os scripts foram aplicados fora do robô de deploy. Isso não prova o mesmo estado em outro servidor.

Não há tabela WMS órfã no sentido de “criada e nunca lida”. Há tabelas só cadastrais e pares que se sobrepõem.

### Mapa por grupo

| Tabela | Objetivo | Relacionamentos | Problema | Melhoria |
| --- | --- | --- | --- | --- |
| `WMS_DONO_ESTOQUE` | Proprietário da mercadoria | Pai de produto, armazém, NF, movimento | Percentual de cobrança mora aqui, sem contrato | Tabela de contrato quando houver preço |
| `WMS_ARMAZEM` | Armazém do dono | FK obrigatória para dono. Área e doca penduram aqui | Galpão compartilhado não cabe neste modelo | Manter. Lugar físico novo fica em `WMS_DEPOSITO` |
| `WMS_AREA` | Área com código e nome | FK armazém | Não classifica recebimento, pulmão, picking | Tipo opcional, sem reclassificar o que já existe |
| `WMS_DOCA` | Doca, recebe e expede | FK armazém | Sem agenda e sem ligação com depósito | Agenda em tabela nova, FK opcional |
| `WMS_GRUPO_PRODUTO` | Grupo | Pai da categoria | — | Manter |
| `WMS_CATEGORIA_PRODUTO` | Categoria hierárquica | FK grupo. Produto aponta categoria | Sugestão de categoria é job, não governança | Manter |
| `WMS_PRODUTO_DONO` | SKU de estoque | FK dono e categoria. Único por tenant, dono e código | Sem cubagem, ABC, série, DUN, shelf life em dias. Peso único | Coluna só quando uma regra for usá-la |
| `WMS_PRODUTO_OPERACIONAL` | Código operacional e fator | FK produto de estoque | Não é árvore UN–CX–PAL com saldo em cada nível | Manter como de-para de unidade |
| `WMS_DEPARA_PRODUTO` | Código externo → SKU | Dono e produto | Duplicata histórica de SKU exigiu script de unificação | Índice de chave já previsto. Rodar auditoria antes de novo import |
| `WMS_DEPOSITO` | Galpão do tenant | Pai do endereço | Convive com `WMS_ARMAZEM` sem ponte | Documentar os dois papéis na tela |
| `WMS_ENDERECO` | Posição: setor, rua, módulo, nível, posição, tipo, capacidade | FK depósito | Peso e volume máximos não bloqueiam alocação | Validar teto só quando a operação passar a informar peso real |
| `WMS_PRODUTO_ENDERECO` | Onde o SKU pode ficar | FK endereço e produto. Sem quantidade | Parece saldo e não é | Manter como cadastro de endereço permitido |
| `WMS_OCUPACAO_ENDERECO` | Quantidade no endereço | Dono, produto, lote, endereço | Não é saldo oficial. Pode ficar acima do saldo se a saída não indicar o lugar | Painel da divergência `sem_endereco` |
| `WMS_MOVIMENTO_ENDERECO` | Histórico da ocupação | Chave de idempotência | Não substitui o ledger oficial | Manter separado |
| `WMS_UNIDADE_LOGISTICA` | Palete, caixa ou volume | Dono, produto, endereço, NF, carga | Caixa e volume existem no check. A estação de packing não | Não usar caixa como packing enquanto não houver processo |
| `WMS_NFE_ENTRADA` | NF-e de entrada | FK dono. Itens em JSONB | Saldo nasce do JSON. Sem tipo fiscal (remessa, retorno, conta e ordem) | Tipo de documento opt-in, sem mudar a fórmula das notas atuais |
| `WMS_RECEBIMENTO_LIBERACAO_VALIDADE` | Supervisor libera validade curta | NF | — | Manter |
| `WMS_MOVIMENTO_ESTOQUE` | Ledger append-only | FK dono. `CD_PRODUTO` sem FK no script inicial. Sem lote, validade, endereço e NF | Entrada não entra aqui. Reabrir NF não estorna | `ENTRADA_NF` só em encerramento novo, depois de conciliação só leitura |
| `WMS_ESTOQUE_SNAPSHOT_DIARIO` | Foto diária para valor | Dono e produto | Cobrança depende desta foto | Job já sobe com o servidor. Monitorar dia sem foto |
| `WMS_RESERVA_ESTOQUE_OPL` | Reserva do espelho | Arquivo de separação | Sem lock no saldo. Há rota de reserva órfã | Lock na mesma chave da transferência, em pacote próprio |
| `WMS_OPL_ARQUIVO`, `WMS_OPL_PEDIDO`, `WMS_OPL_ITEM` | Espelho do arquivo de pedido | Hierarquia arquivo → pedido → item | Um layout | Adaptador grava as mesmas tabelas |
| `WMS_OPL_LIBERACAO_COBERTURA` | Supervisor libera picking sem cobertura | Espelho | — | Manter |
| `WMS_NFE_SAIDA` | NF-e de saída | Linhas em JSONB | CFOP gravado, sem efeito de tipo | Igual à entrada: tipo opt-in |
| `WMS_CARGA_PROGRAMADA`, `WMS_CARGA_PROGRAMADA_NFE` | Carga e notas | NF de saída | — | Manter |
| `WMS_SEPARACAO_PEDIDO_ITEM` | Itens usados na validação da carga | Carga | Segunda visão da separação, ao lado do espelho | Não criar uma terceira |
| `WMS_CARGA_VALIDACAO`, `WMS_CARGA_VALIDACAO_ITEM` | Foto da validação | Carga | — | Manter |
| `WMS_EXPEDICAO_CARGA` | Estado da expedição | Carga | — | Manter |
| `WMS_EXPEDICAO_LIBERACAO_DIVERGENCIA` | Quem liberou divergência | Carga | — | Manter |
| `WMS_CARGA_ROTA_OPERACIONAL`, `WMS_CARGA_ROTA_PARADA` | Rota da carga | Carga | Não é TMS completo | Ponte continua sendo rascunho de viagem |
| `WMS_CROSSDOCK_LOTE`, `WMS_CROSSDOCK_LOTE_NFE` | Agrupamento de NF | Carga opcional, sem FK | NF encerrada no lote continua no saldo | Decisão de negócio antes de filtrar a fórmula |
| `WMS_CROSSDOCK_ROMANEIO` e filhas, `WMS_CROSSDOCK_CONF_SKU`, `WMS_CROSSDOCK_SEPARACAO`, `WMS_CARGA_PROGRAMADA_ROMANEIO` | Romaneio e separação do cross-dock | Lote e carga | Fluxo paralelo ao picking por arquivo | Não unificar no escuro |
| `WMS_INVENTARIO`, `WMS_INVENTARIO_LINHA` | Corte e linhas | Ajuste no ledger por SKU | `ENDERECO` texto, sem `CD_ENDERECO` | Critério novo opt-in quando a posição estiver estável |
| `WMS_INVENTARIO_SALDO_LOTE` | Última contagem por lote | Produto | Não é saldo | Não promover a fonte sem conciliação |
| `WMS_MOTIVO_BAIXA` | Catálogo de perda | Sem tenant | Global. Um motivo novo vale para todos os operadores | Aceitável enquanto o catálogo for padrão. Se um tenant precisar de motivo próprio, aí entra `TENANT_ID` |
| `WMS_BAIXA_ESTOQUE`, `WMS_BAIXA_ESTOQUE_LINHA` | Documento de baixa | Motivo, dono, ledger | Confirmação não relê o saldo dentro da transação | Alinhar ao lock da transferência |
| `WMS_TRANSFERENCIA_DONO` | Troca de propriedade | Dois donos, par de movimentos | Pode negativar se a flag explícita permitir | Manter a flag explícita |
| `WMS_SHELF_APONTADO`, `WMS_RELATORIO_VENCIMENTO_ENVIO`, `WMS_CATEGORIA_SUGESTAO_JOB_LOG` | Apoio de relatório e job | — | — | Manter |

### Duplicidades de modelo

1. **Saldo.** JSON da conferência encerrada mais ledger. Relatórios não são fonte.
2. **Lugar.** `WMS_ARMAZEM` (do dono) e `WMS_DEPOSITO` (do tenant).
3. **Onde o produto fica.** `WMS_PRODUTO_ENDERECO` (permissão) e `WMS_OCUPACAO_ENDERECO` (quantidade).
4. **Separação.** Espelho de arquivo e separação do romaneio de cross-dock.
5. **Saída que não é venda.** Baixa com motivo e ajuste de inventário.
6. **Itens de nota.** JSONB na NF de entrada e na NF de saída, em vez de tabela de item com FK para o produto. O de-para resolve na conferência. Consulta por item no SQL fica pesada e sem integridade referencial na linha.

### Campos e vínculos frouxos

- `WMS_MOVIMENTO_ESTOQUE.CD_PRODUTO` nasce sem FK no script lido.
- `REF_CD_CARGA`, `REF_CD_OPL_ARQUIVO` e referências de cross-dock para carga são ponteiros. Vários sem FK.
- Lote e validade vivem no JSON, na ocupação, no palete e na contagem. O ledger oficial ignora os quatro.
- Índice forte já existente: chave de NF por tenant, idempotência do ledger `(TENANT_ID, IDEMPOTENCY_KEY)`, código de palete por tenant, endereço único no depósito.

Nada disso pede uma reescrita do banco agora. Pede disciplina: tabela nova só com script idempotente, e ponte nova sem virar segunda fonte de saldo.

---

## Etapa 3 — Processos contra um WMS enterprise

Percentual abaixo é cobertura do catálogo pedido, não nota de qualidade do que já existe. “100%” de um item significa que o processo pedido está no sistema. Item parcial entra como meio.

### Cadastros

| Item | Situação |
| --- | --- |
| Depositante / proprietário | Existe. É o dono do estoque. |
| Cliente e fornecedor | Existem como emitente, destinatário e cadastro geral. Não são mestres WMS com papel fiscal próprio. |
| Transportadora | Existe no TMS e na carga, não como malha do WMS. |
| Produto | Existe, com NCM, EAN, peso, unidade, tipo seco/refrigerado/congelado, lote e validade. |
| Embalagem e conversão | Fator no produto operacional e relatório de conversão. Sem hierarquia de embalagem com saldo. |
| Lote e validade | Na conferência e na contagem. Sem saldo oficial por lote. |
| Série | Ausente. Série da tela de recebimento é a série da nota. |

Cobertura do bloco: **cerca de 45%**.

### Recebimento

| Item | Situação |
| --- | --- |
| Agendamento, booking, doca na chegada | Ausente |
| ASN | Ausente |
| NF-e e XML | Existe, por arquivo |
| Recebimento manual sem nota | Ausente como tipo |
| Conferência assistida | Existe |
| Conferência cega | Ausente como modo |
| Divergência de recebimento | Quantidade conferida pode diferir. Não há workflow de inspeção |
| Inspeção, qualidade, quarentena | Ausente. Motivo de baixa “segregado” retira o saldo |

Cobertura do bloco: **cerca de 25%**.

### Etiquetagem

Etiqueta de palete e código de barras: sim. Etiqueta de volume, QR de processo, SSCC e driver de impressora industrial: não. Cobertura: **cerca de 30%**.

### Armazenagem

Estrutura rua / módulo / nível / posição: sim. Putaway como tarefa e estratégias ABC, FIFO, FEFO, LIFO e restrição de peso: não. A sugestão atual prefere posição que já tem o mesmo produto. Cobertura: **cerca de 35%**.

### Multiproprietário

Múltiplos donos, saldo segregado, mesmo endereço físico: sim. Tipo estoque próprio, terceiro e consignado: não. Portal do dono: não. Cobertura do que o 3PL precisa para não misturar mercadoria: **alta no núcleo (nível 3)**. Cobertura do catálogo comercial completo: **cerca de 60%**.

### De-para

Fornecedor, código interno, vários códigos no mesmo SKU, fator de unidade: sim. Exemplo real do desenho: código ABC123 de um fornecedor e XPTO900 de outro apontam para SKU001 do dono, desde que o de-para esteja gravado. Cobertura: **cerca de 80%**.

### Inventário

| Modo | Cobertura |
| --- | --- |
| Geral | Sim |
| Anual | O geral serve. Não há calendário anual |
| Cíclico | Sim, por SKU |
| Rotativo | O cíclico cobre o conceito. Sem agenda |
| Por cliente (dono) | Sim, o corte é por dono |
| Por lote | A contagem grava lote. O ajuste oficial é por SKU |
| Por endereço | Não |

Sete modos, três completos e três pela metade: **cerca de 65%** do catálogo. O ajuste que muda saldo é 100% por SKU.

Critérios do cíclico já no serviço: ABC, vencimento, mais antigos, mais movimentados, aleatório, conservação.

### Movimentação interna

Transferência de endereço do palete: sim, sem mudar saldo. Transferência entre donos: sim, muda saldo. Reabastecimento, compactação e reorganização de rua: não. Cobertura: **cerca de 35%**.

### Cross-dock

| Modo | Situação |
| --- | --- |
| Planejado | Parcial. Lote, romaneio e carga. A mercadoria segue no saldo |
| Puro (recebe e expede sem estoque) | Ausente |
| Híbrido (parte armazena, parte expede) | Ausente |

Cobertura: **cerca de 30%**.

### Picking

Discreto por arquivo: sim. Batch, zona, onda, cluster: não. Um de cinco: **20%**.

### Expedição

Conferência por divergência NF × separação, romaneio, carregamento como carga, rascunho de rastreio no TMS: sim. Packing, cubagem, doca operacional, foto: não. Cobertura: **cerca de 50%** do bloco pedido.

### Fiscais do 3PL

| Processo | Situação |
| --- | --- |
| Remessa para armazenagem | CFOP pode estar no XML. Não há tipo nem efeito |
| Retorno de armazenagem | Idem |
| Nota do fornecedor e nota do proprietário | Entrada e saída existem como NF-e. Sem regra de estoque de fornecedor |
| Conta e ordem | Ausente |
| Consignação | Ausente |
| Industrialização | Ausente |
| Transferência entre filiais | Transferência de dono existe dentro do armazém. Não é documento fiscal entre filiais |
| Devolução | Motivo de baixa. Não é fluxo de NF de devolução |

Cobertura como regra: **cerca de 10%**. O documento entra. O significado fiscal não dirige o estoque.

### Rastreabilidade

| Pergunta | Resposta hoje |
| --- | --- |
| NF e item de entrada | Sim, no JSON |
| Lote e validade de entrada | Sim, na conferência |
| Operador | Sim, usuário do documento |
| Endereço | Só do que foi acondicionado ou alocado |
| Movimentação de saldo | Sim, por SKU, sem lote |
| Pedido | Sim, no espelho e no `xPed` da NF de saída |
| Transportadora e caminhão | Parcial, pela carga e pelo rascunho de viagem |
| Doca e empilhadeira | Não |
| Qual entrada abasteceu qual saída | Não. O ledger não aponta a NF |

Cobertura da pergunta completa (“tudo em segundos”): **cerca de 40%**, espalhada em várias telas.

### Qualidade

Quarentena, bloqueio com estoque parado, inspeção e aprovação: **0%**. Endereço pode ser tipo `BLOQUEIO` ou `AVARIA`. Isso não segura quantidade.

### Avarias e quebras

Perda, quebra, avaria, consumo interno, furto, extravio, recall e ajuste por inventário: o documento existe. Evidência fotográfica e responsabilização: não. Cobertura: **cerca de 60%** do registro, **0%** da evidência.

### Billing

Dos nove eixos pedidos (pallet, posição, m², m³, peso, movimentação, recebimento, separação, expedição), a apuração cobre valor de estoque no pico e valor de NF expedida. **Cerca de 20%**.

### Relatórios

Existentes e úteis: posição, movimento, shelf-life, separação, conversão, comparativo NF × separação, divergência, demanda, saúde cadastral, ata de inventário, romaneio, comprovante de transferência, cobrança CSV.

Faltantes para enterprise: ocupação do galpão, produtividade por operador, acuracidade de inventário, OTIF, aging de doca, conta por evento.

Redundantes de propósito, não lixo: posição também é chamada a partir do recebimento; divergência tem HTML, CSV e CSV por SKU; vencimento tem relatório e job de envio. São saídas do mesmo dado. Não remover.

### Dashboards

| Visão | Situação |
| --- | --- |
| Operacional | Parcial. Fila de carga, picking e expedição |
| Recebimento, armazenagem, picking e expedição em painéis próprios | Não |
| Gerencial: ocupação, produtividade, SLA | Não. Ocupação existe como consulta de endereço, não como KPI |
| Executivo: faturamento, rentabilidade, crescimento | A cobrança mostra apuração. Rentabilidade e crescimento do armazém não |

### Segurança

Usuário, atividade de menu e permissão pontual: sim. Grupo de perfil WMS, segregação por cliente e por armazém: não.

### Integrações

XML e TXT: sim. API interna do próprio WMS: sim. ERP nomeado, EDI e TMS fiscal (CT-e, MDF-e): não. A ponte com o TMS de viagem: sim, como rascunho.

### KPIs

| Indicador | Situação |
| --- | --- |
| Volume ou pallet por hora no recebimento | Não medido. Há data de importação e de encerramento |
| Ocupação % e giro | Ocupação por endereço existe. Percentual de galpão e giro não são KPI |
| Linhas e pedidos por hora | Não |
| Acuracidade de inventário | A ata tem diferença. Não há indicador acumulado |
| OTIF e SLA de expedição | Não |

O painel atual mede fila, não produtividade. Dá para calcular tempo entre marcos já gravados sem hardware novo. Isso ainda não é um indicador publicado.

---

## Etapa 4 — Matriz de maturidade

Vinte módulos. Nota máxima 4. Total possível 80.

| Módulo | Nível | Por quê |
| --- | --- | --- |
| Cadastros mestres | 2 | Dono, produto, lugar e doca operam. Falta embalagem, série e atributos de risco. |
| De-para | 3 | Três camadas, fator, uso em recebimento e inventário. |
| Recebimento NF-e | 2 | XML, chave única, encerrar e reabrir. Sem pátio e sem ASN. |
| Conferência | 2 | Quantidade, lote, validade e coletor opcional. Sem modo cego e sem qualidade. |
| Etiquetagem | 1 | Barra e palete. Sem SSCC e sem impressora industrial. |
| Endereço e putaway | 1 | Posição, ocupação e sugestão. Sem tarefa. |
| Multiproprietário | 3 | Saldo por dono, endereço compartilhado, tenant = operador. |
| Estoque e ledger | 2 | Fecha o dia. Entrada fora do ledger e sem lote. |
| Inventário | 2 | Geral e cíclico por SKU, com ajuste idempotente. |
| Movimentação interna | 1 | Palete e transferência de dono. Sem reabastecimento. |
| Cross-dock | 2 | Lote, romaneio e carga. Sem puro e sem híbrido. |
| Picking | 2 | Discreto, com reserva, no layout em uso. |
| Expedição e carga | 2 | Validação, divergência, saída, romaneio, rota. |
| Fiscal do 3PL | 1 | NF-e entra e sai. Tipo fiscal não dirige regra. |
| Qualidade e quarentena | 0 | Sem bloqueio com estoque parado. |
| Avarias e quebras | 2 | Motivos, documento, estorno, teto de saldo. |
| Billing logístico | 1 | Apuração de duas bases. Sem tarifa. |
| Relatórios e painel | 2 | Ciclo coberto. Sem KPI de produtividade. |
| Segurança | 2 | Tenant, menu e exceções de supervisor. |
| Integrações | 1 | Arquivo e ponte de viagem. Sem ERP. |

**Soma: 34 / 80. Média: 1,7 / 4,0.**

Leitura para negócio: não é um WMS vazio e não é um WMS de mil funções. É um WMS de operador que já expede e apura, com o chão de armazém ainda opt-in e o fiscal brasileiro ainda documental.

Prova automática cobre fórmula, transferência, cross-dock de lote, posição, coletor, endereço e ocupação. Não cobre, na mesma suíte, importar XML real, encerrar nota de produção, montar carga e confirmar saída na tela. A bateria de 08/12 registra isso.

---

## Etapa 5 — Gap analysis

### O que existe e deve permanecer

- Ciclo NF-e → conferência → saldo do dono → separação → carga → expedição.
- De-para e produto operacional com fator.
- Reserva, divergência com permissão, ledger de saída, baixa e transferência com estorno.
- Inventário que lança a diferença.
- Apuração separada do Atlas Pay.
- Cross-dock em lote sem filtrar a fórmula.
- Depósito, endereço, ocupação com teto `alocado ≤ saldo`, palete e sugestão de posição.
- Ponte de rascunho de viagem.
- Isolamento por tenant na aplicação.

### O que está incompleto

- Entrada fora do ledger e reabertura sem vínculo com a saída.
- Lote e validade sem consumo.
- Endereço sem tarefa e sem efeito na separação.
- Cross-dock que não tira mercadoria do estoque.
- Cobrança sem eventos do contrato.
- Doca sem agenda.
- Rastreio quebrado em várias telas.
- KPI de fila sem produtividade.
- Permissão sem corte por dono.
- Dois modelos de armazém convivendo sem explicação na tela.

### O que precisa de refatoração (cirúrgica, não de reescrita)

- Confirmação de baixa e reserva de picking alinhadas ao lock que a transferência já usa.
- FK de produto no ledger e ponteiros de carga, quando um script puder nascer sem quebrar histórico.
- Itens de NF em JSON: não migrar o passado numa tacada. Nota nova pode ganhar linha relacional só depois de a fórmula continuar lendo o JSON.
- `ENTRADA_NF` apenas para encerramento futuro, com conciliação só leitura antes de qualquer troca de fonte.
- Documentos de auditoria antigos (`docs/auditoria/atlas-inventario/04_WMS_E_ARMAZEM.md`) descrevem coletor e endereço como ausentes. Estão desatualizados. O parecer vigente é este arquivo.

### O que precisa ser criado

Ordem de valor para o 3PL, não ordem de catálogo:

1. Tarefa de endereço e putaway opcional.
2. Picking que confirma endereço e reduz ocupação depois da reserva oficial.
3. Inventário com critério de endereço.
4. Ficha única de rastreio, só leitura.
5. Tarifa por dono e eventos em cima de fatos que já acontecem.
6. Tipo fiscal da NF, com efeito escrito antes do código.
7. Agenda de doca que não bloqueia encerrar nota nem confirmar saída.
8. Saldo por lote, só com decisão de FEFO operacional.

### O que pode ser removido

Nada de tabela em produção nesta auditoria. Candidatos a não evoluir, e a esconder da operação se ninguém usa:

- Tipo `CAIXA` e `VOLUME` na unidade logística, enquanto não houver packing.
- Segunda chamada de posição dentro do recebimento, se a tela de relatórios já atender.
- Scripts de correção pontual de nota e de SKU em `backend/scripts/wms_fix_*` e `wms_cadastrar_*`. São operação passada, não produto. Não apagar o histórico do Git. Não tratar como função do WMS.

`WMS_AREA` permanece. Está fraca, e o cadastro já gravou nela.

### Riscos críticos

| Risco | Efeito |
| --- | --- |
| Reabrir NF depois de saída do mesmo SKU | A quantidade sai da soma e o movimento de saída continua. O saldo pode ficar menor do que a operação espera, sem apontar a nota. |
| Duas reservas ou duas baixas simultâneas | A transferência trava. A reserva e a confirmação da baixa, no desenho conhecido, não travam do mesmo jeito. |
| Promover endereço ou lote a saldo oficial sem conciliação | Dobra estoque ou perde a conta que já fatura. |
| Cross-dock “fora do estoque” aplicado à fórmula inteira | Nota que hoje entra no saldo deixa de entrar. |
| Cobrança do armazém gravada no Atlas Pay | Mistura o que o dono da mercadoria deve com o que o tenant deve pela plataforma. |

### Riscos operacionais

- Operador expede sem endereço. O sistema permite, de propósito. O galpão fica sem posição confiável.
- Sugestão FEFO não impede separar lote vencido.
- Palete e ocupação podem divergir.
- Coletor não grava sozinho. Quem esquece o botão de salvar não registrou a conferência.
- Job de snapshot parado zera a base de armazenagem do período.
- Menu novo historicamente nasceu só para `admin`. Outro usuário fica sem a tela até alguém liberar a atividade.

### Riscos fiscais

- CFOP armazenado não distingue remessa, retorno, conta e ordem, consignação e industrialização.
- Devolução como baixa não gera o documento fiscal de devolução.
- Transferência entre donos não é transferência entre filiais.
- NFS-e do serviço logístico não existe. A apuração em CSV não é título.
- Reabertura de NF muda saldo sem evento fiscal correspondente no ledger.

### Riscos de escalabilidade

- Item de nota em JSONB dificulta índice, integridade e relatório por item quando o volume de notas crescer.
- Posição recalcula conferência encerrada mais ledger. Com muitos donos e SKUs, essa conta pede leitura contínua do desenho, não um segundo estoque.
- Isolamento só na aplicação. Um filtro esquecido enxerga outro tenant. A suíte cobre os caminhos testados. Não cobre RLS.
- Um layout de pedido só. O segundo cliente grande exige adaptador, ou a separação vira projeto.
- Scripts SQL fora de uma esteira única. Outro servidor pode estar atrás do código.

---

## Etapa 6 — Roadmap

Calendário a partir de 08/12/2026. Cada entrega deixa o fluxo antigo válido sem o campo novo. Script novo em `backend/scripts/`, idempotente. Teste que recusa o banco operacional.

### 30 dias — quick wins

Não construir módulo novo de enterprise neste mês.

1. Publicar esta auditoria como parecer e aposentar, na conversa do time, o diagnóstico que ainda diz que coletor e endereço não existem.
2. Fechar por escrito a decisão do cross-dock direto: entra no saldo ou não. Sem frase fechada, ninguém mexe na fórmula.
3. Ficha só leitura de rastreio com o que já está gravado: dono, NF, lote da entrada, palete, endereço, usuário, carga, viagem rascunho.
4. Indicadores de tempo entre marcos já gravados: importação até encerramento, espelho até picking salvo, carga confirmada até saída. Publicar no painel que já existe.
5. Painel da conta `sem_endereco` para o supervisor ver SKU com ocupação acima ou abaixo do saldo.
6. Conferir no servidor que vai operar se os scripts de endereço, ocupação, palete e menus novos já rodaram. A esteira `SISTEMA_DEPLOY_SCRIPT` local estava vazia.

### 90 dias — evolução que muda o chão

1. Tarefa de endereço: quem, origem, destino, confirmação, repetir não duplica.
2. Putaway opcional no encerramento da NF, usando a sugestão atual.
3. Picking opcional por endereço, reduzindo ocupação só depois da reserva oficial commitada.
4. Critério de inventário por endereço ao lado dos critérios atuais.
5. Lock da baixa e da reserva no mesmo padrão da transferência.
6. Tarifa opt-in por dono: recebimento por NF encerrada, posição ou palete-dia a partir da ocupação, expedição que já é apurada. Quem não tem tarifa continua no percentual.

### 6 a 12 meses — caminho enterprise

Só com cliente ou contrato que pague o tema.

1. Tipo fiscal da NF e efeito no saldo, default igual ao de hoje para armazenagem comum.
2. Saldo por lote conciliado com o SKU, e FEFO que a separação obedece, se o dono pedir.
3. `ENTRADA_NF` em encerramento novo e reabertura rastreável. Sem inventar vínculo no passado.
4. Agenda de doca.
5. Portal do depositante com usuário limitado ao próprio dono.
6. Packing e SSCC, se o volume precisar de licença de embarque.
7. Adaptadores de pedido além do arquivo atual, gravando o mesmo espelho.
8. Quarentena de verdade: quantidade bloqueada, não baixada, com motivo e liberação.

Ficam fora dos 12 meses, salvo contrato específico: voice, pick-to-light, RFID, sorter, AGV, CT-e, MDF-e, NFS-e e conector certificado de ERP.

---

## Arquitetura recomendada

Manter o monolito, o PostgreSQL e as telas atuais. Um segundo serviço de estoque criaria a terceira fonte de saldo.

Regras de desenho para o que vier depois:

1. A fórmula oficial só muda com conciliação só leitura e com nota antiga explicitamente de fora.
2. Endereço, palete e lote continuam distribuição ou detalhe até o dia em que a conciliação fechar.
3. Tarefa de armazém confirma fato. Quem grava saldo continua sendo encerramento, expedição, baixa, transferência e inventário.
4. Cross-dock e picking por arquivo convivem. Unificar é projeto, não limpeza.
5. Cobrança logística continua no serviço de apuração. Atlas Pay continua cobrança da plataforma.
6. Integração nova é adaptador que grava documento que já existe (NF, espelho, de-para). Não é um WMS paralelo.
7. Tenant segue na sessão. Dono é filtro. Portal de cliente, quando existir, é o mesmo filtro tornado obrigatório para aquele perfil.
8. Script de banco idempotente no mesmo envio do código. O schema base precisa passar a conhecer as tabelas WMS, ou a esteira precisa registrar o script aplicado. O estado “arquivo SQL solto e `SISTEMA_DEPLOY_SCRIPT` vazio” é a dívida de deploy.

Não recomendado agora: microsserviço de estoque, troca do JSON histórico por tabela sem dual-read, RLS como projeto isolado antes do corte por dono na aplicação, e app nativo de coletor antes da tarefa existir na API.

---

## Prioridades de negócio

| Ordem | Prioridade | Motivo |
| --- | --- | --- |
| 1 | Não quebrar o saldo que já fatura e já expede | É a conta do dono e a saída do caminhão. |
| 2 | Decidir cross-dock direto | É a única mudança de fórmula já desenhada e ainda aberta. |
| 3 | Tornar o endereço confiável com tarefa | Sem isso o galpão continua opcional e a rastreabilidade para no SKU. |
| 4 | Cobrar do jeito que o contrato fala | Percentual sobre valor não explica pallet, posição e picking. |
| 5 | Dar tipo à NF | Remessa, retorno, conta e ordem e consignação são o que separa operador logístico de estoque simples. |
| 6 | Medir produtividade com os horários que já existem | Barato e visível para a torre. |
| 7 | Portal, automação e fiscal de transporte | Depois que o chão e o contrato estiverem estáveis. |

---

## Fecho

O WMS do Atlas cobre a espinha do operador logístico e deixa em aberto o que faz um WMS de mercado parecer ter mil funções: tarefa de endereço, lote que a separação obedece, tarifa por evento, tipo fiscal brasileiro, pátio e automação.

Score **1,7 / 4,0**. O número não pede reescrita. Pede a ordem da seção de prioridades, um pacote por vez, com o saldo oficial intocado até a conciliação existir.
