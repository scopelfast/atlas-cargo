# Bateria WMS — 08/12/2026

Documento para conferir o que foi executado nesta sessão. O número que vale é o da última rodada, no final deste arquivo.

## Resultado que vale

Data: 08/12/2026, por volta de 09:38 (UTC-3).

Comando, na pasta `backend`:

```powershell
$files = Get-ChildItem -Recurse -Filter *.test.js test | ForEach-Object { $_.FullName }
node --test @files
```

Saída do Node:

- testes: 109
- passaram: 109
- falharam: 0
- pulados: 0
- cancelados: 0
- código de saída: 0
- duração: 12,6 s

O 109 conta o bloco pai e cada caso dentro dele. São 15 arquivos. O banco de cada caso descartável é criado com nome `atlas_wms_*` e apagado no fim. O teste recusa DDL se o banco corrente for `atlas_cargo_prd`.

As linhas `ECONNREFUSED 127.0.0.1:1` são de propósito. O teste que não pode falar com o banco aponta a porta 1. Esses casos passaram.

## Como repetir e julgar

1. Abrir um PowerShell em `C:\atlas-cargo\backend`.
2. Rodar o comando acima.
3. No final do TAP, conferir `# tests 109`, `# pass 109`, `# fail 0` e código de saída 0.
4. Se o arquivo `backend/test/wms-fase5/ocupacao-banco-descartavel.test.js` perder a leitura de `adicionar_wms_endereco_cena3d_postgres.sql`, a ocupação volta a falhar com `coluna "COR_SITUACAO" não existe`. Essa alteração ainda não foi commitada.

Uma tentativa anterior, no mesmo dia, passou as pastas direto para o Node (`node --test test/wms-fase0 ...`). No Node 22 do Windows isso trata a pasta como módulo e falha com `MODULE_NOT_FOUND` antes de executar qualquer caso. Essa invocação foi descartada. Não é falha de regra de estoque.

## Caminho seguido

1. Primeira suíte do dia, os mesmos 15 arquivos: 109 testes, 101 passaram, 8 falharam. Os 8 estavam em `ocupacao-banco-descartavel.test.js`. O serviço grava `WMS_ENDERECO.COR_SITUACAO` ao ocupar ou retirar. O banco temporário daquele teste criava o endereço e a ocupação e não criava a coluna da cor.
2. O teste passou a aplicar, nesta ordem, `adicionar_wms_endereco_informativo_postgres.sql`, `adicionar_wms_endereco_cena3d_postgres.sql` e `adicionar_wms_ocupacao_endereco_postgres.sql` (este último duas vezes, como já fazia).
3. Suíte inteira de novo: 109 passaram, 0 falharam.
4. O script `adicionar_wms_endereco_cena3d_postgres.sql` foi executado no `atlas_cargo_prd` de localhost. Antes e depois, `COR_SITUACAO`, `LADO`, `COORD_X` e `FG_CAMINHAVEL` já existiam. O script é idempotente. Nenhum servidor remoto foi alcançado.
5. Conferência de estrutura no mesmo `atlas_cargo_prd`: as colunas e tabelas que a ocupação, o crossdock, o recebimento, a expedição, a baixa e o inventário usam estavam presentes. A tabela `SISTEMA_DEPLOY_SCRIPT` existe e tem 0 linhas. Isso indica que os scripts daqui foram aplicados fora do robô, não que a coluna falte.
6. Última suíte, a deste documento: 109 passaram, 0 falharam.

O olhar na tela, mais cedo, abriu o sistema em `http://localhost:8083` com o usuário admin, no tenant default, e viu registros que já estavam lá (recebimento, lotes de crossdock, cartões do painel). Não importou XML novo, não encerrou nota nova, não montou carga nova e não confirmou saída. O botão de imprimir saldo abriu uma aba em branco. Isso não entra nos 109.

Não rodei `backend/scripts/test_atlas_pay_*.js`, `backend/test_motivo.js` nem os `test_*.js` soltos da raiz. Eles escrevem no banco operacional.

`docs/WMS_ROTEIRO_APRESENTACAO.md` ainda diz 101 passaram e 8 falharam. Esse texto é de 06/12/2026 e não descreve a rodada deste arquivo.

## O que cada arquivo prova

Todos os casos abaixo passaram na última rodada.

### `backend/test/wms-fase0/protecao-unitaria.test.js`

Lê código e um executor falso. Não grava estoque.

- fórmula oficial do saldo permanece a conferência encerrada mais o ledger
- reabertura continua existindo e não apaga movimento
- teto da baixa: saldo zero ou negativo não libera quantidade; saldo positivo mantém o mínimo
- composição da fórmula em executor falso: encerrada + movimento, sem somar duas vezes
- os treze routers WMS exigem towerAuthAndTenant antes das rotas
- pedido sem Bearer ou com token inválido recebe 401 e não segue o handler
- tenant da requisição vem do usuário autenticado, não de query ou header

Os treze arquivos dessa checagem são: cadastro, recebimento, separação, carga, expedição, relatórios, inventário, dashboard, baixa, transferência de dono, reservas OPL, diagnóstico de SKU e auditoria de saúde. A checagem só vê se o middleware está antes da primeira rota. Não chama importar XML, encerrar nota, montar carga, expedir, inventariar, cobrar nem imprimir.

### `backend/test/wms-fase0/transferencia-banco-descartavel.test.js`

Banco temporário.

- fórmula: NF aberta não entra, encerrada entra uma vez, outro tenant não entra
- fórmula: reabrir tira a quantidade da NF e movimento posterior continua na soma
- duas transferências concorrentes não consomem o mesmo saldo
- a mesma chave não grava a transferência duas vezes
- cancelar gera o par inverso uma vez e a repetição não duplica
- dono de outro tenant não é alcançado pela transferência
- conferência com quantidade zero não aumenta o saldo e preview coincide com a gravação
- conferência com quantidade negativa reduz o saldo oficial e não libera transferência
- conferência com quantidade positiva: preview e gravação usam o saldo arredondado
- linhas positivas, zero e negativas: preview e gravação batem com a soma oficial
- quantidade negativa não é descartada no arredondamento: preview não fica acima da gravação
- transferência superior ao saldo disponível é recusada na pré-validação e na gravação

### `backend/test/wms-fase1/crossdock-banco-descartavel.test.js`

- crossdock fase 1 no banco descartável
  - duplicidade antiga impede o índice e a aplicação recusa vínculo novo
  - criação, listagem e lote sem carga
  - vínculo por chave e por CD_NFE, desvínculo e saldo intacto
  - segunda vinculação em lote ativo falha; lote encerrado libera a NF sem apagá-la
  - desvínculo bloqueado em EMBARCADO e ENCERRADO
  - carga do mesmo tenant associa sem expedir; carga de outro tenant é recusada; lote sem carga segue
  - sequência só vale quando o lote pede; lote antigo continua livre
  - NF sem lote continua na fórmula e a expedição sem vínculo não muda

### `backend/test/wms-fase1/crossdock-unitaria.test.js`

Lê código, menu e script. Não opera a tela.

- sequência de fase é opcional e só avança um passo quando ligada
- crossdock não grava movimento, conferência, carga nem expedição
- encerrar, reabrir, expedição e a fórmula oficial não passaram a ler crossdock
- rotas novas ficam atrás de towerAuthAndTenant e o painel existente foi religado
- o menu do cross-dock libera só o admin e a tela traz memorial nos dois temas
- script da fase 1 é aditivo e não apaga estrutura

### `backend/test/wms-fase2/posicao-crossdock-banco-descartavel.test.js`

- classificação de cross-dock na posição, banco descartável
  - 1. NF encerrada sem cross-dock permanece na posição anterior
  - 2 e 12. NF encerrada vinculada entra na classificação e o saldo oficial não muda
  - 3 e 13. lote encerrado continua identificado e a NF não conta duas vezes
  - 4. desvincular tira a classificação e não mexe no saldo
  - 5. mudar a fase não cria movimento nem muda disponível
  - 6. associar carga não confirma expedição
  - 7. reserva reduz o disponível e o cross-dock não reduz de novo
  - 8. sem reserva o disponível é o saldo
  - 9. dois proprietários não compartilham quantidade nem lote
  - 10. outro tenant não aparece na consulta
  - 11. o mesmo SKU em lotes diferentes não soma a quantidade duas vezes
  - expedição registrada aparece à parte e não aumenta o cross-dock
  - NF aberta vinculada não cria saldo nem classificação

### `backend/test/wms-fase2/posicao-crossdock-unitaria.test.js`

- a fórmula oficial de saldo não conhece cross-dock
- a consulta da posição soma a conferência numérica e mantém saldo e reserva
- a mesma NF em dois lotes conta a quantidade uma vez
- dois donos e o mesmo SKU não se misturam
- o mesmo SKU em lotes de validade diferentes guarda o lote de cross-dock de cada linha
- quantidade zero ou negativa da conferência não vira cross-dock
- HTML e CSV mostram a classificação sem trocar o saldo
- sem cross-dock o HTML não inventa lote

### `backend/test/wms-fase3/coletor-fefo-banco-descartavel.test.js`

- código de barras, código digitado e de-para respeitam tenant e dono
- sugestão FEFO lê o lote do SKU e não altera saldo, NF nem movimento

### `backend/test/wms-fase3/coletor-fefo-unitaria.test.js`

- a leitura escolhe o item e não devolve quantidade para gravar
- leitura repetida no mesmo código não é aceita de novo
- FEFO sugere a validade mais curta com lote e saldo, e recusa dado incompleto
- código de barras ambíguo não escolhe produto e código desconhecido não grava
- a fase 3 não grava estoque e não entra na fórmula oficial
- o menu do coletor libera só o admin e a tela segue o padrão dos módulos

### `backend/test/wms-fase3/carga-crossdock-unitaria.test.js`

Lê o serviço. Não monta carga na tela e não confirma saída no banco.

- uma carreta não troca de modo depois que já tem nota
- a carga não cria expedição nem cadastro novo
- confirmar saída marca SAIU e reabrir devolve, sem expedição nova

### `backend/test/wms-fase4/endereco-banco-descartavel.test.js`

- endereço informativo no banco descartável
  - cadastro, edição, inativação e código duplicado
  - vários endereços por SKU, consulta dos dois lados e donos separados
  - endereço inativo continua visível e não aceita associação nova
  - outro tenant não vê nem associa
  - associar endereço não muda saldo físico nem disponível

### `backend/test/wms-fase4/endereco-unitaria.test.js`

- endereço informativo recusa quantidade e lote
- rótulo junta depósito, código e marca inativo
- o serviço de endereço não lê saldo, ledger nem conferência
- a consulta de saldo da posição não junta endereço
- a fórmula oficial de saldo não foi alterada para endereço
- o script de endereço é aditivo e o controller usa o tenant da sessão
- a grade em massa numera ímpar à direita e par à esquerda

### `backend/test/wms-fase5/acondicionamento-unitaria.test.js`

Lê chave, rotas e montagem da cena. Não confirma palete no banco.

- a chave do acondicionamento é NF, item, endereço e lote
- as rotas novas passam pelo tenant e não gravam saldo
- a cena 3D leva lote, validade e as duas datas

### `backend/test/wms-fase5/ocupacao-banco-descartavel.test.js`

Este arquivo aplica o script da cor no banco temporário. Foi o único que falhou na primeira rodada do dia.

- ocupação distribui o saldo oficial sem alterá-lo
  - alocar não altera o saldo e a soma das ocupações fecha sem endereço
  - alocação acima do saldo retorna 409 e não grava
  - divergência negativa aparece na posição e bloqueia alocação nova
  - dois donos do mesmo tenant permanecem isolados
  - dois tenants permanecem isolados e o corpo não escolhe o tenant
  - endereço inativo ou bloqueado não aceita alocação
  - capacidade, monoproduto e monolote são respeitados
  - a mesma chave não duplica e a retirada não mexe no saldo nem no histórico
  - entradas positiva, zero e negativa continuam na fórmula e o estoque antigo fica sem endereço

### `backend/test/wms-fase5/ocupacao-unitaria.test.js`

- a fórmula oficial não passa a citar endereço nem ocupação
- a consulta da posição não soma ocupação no saldo
- o selo mostra endereçada, sem endereço e divergência sem esconder o saldo
- o script de ocupação é aditivo e a rota usa o tenant da sessão

### `backend/test/wms-posicao-consistencia/posicao-saldo-oficial-banco-descartavel.test.js`

- posição e fórmula oficial
  - quantidade positiva
  - quantidade zero
  - quantidade negativa
  - positivas e negativas na mesma conferência
  - movimentos de entrada e saída no ledger
  - arredondamento já usado pelo sistema
  - dois donos com o mesmo SKU
  - dois tenants
  - NF aberta não entra e NF encerrada entra
  - reserva OPL não muda o saldo físico
  - classificação de cross-dock permanece e o saldo físico segue a fórmula

## O que esta bateria não faz

Não há arquivo de teste para estas funções. O middleware delas, quando existe, só foi visto na lista dos treze routers.

- Recebimento: importar XML, conferir e encerrar na tela
- Cadastros WMS
- Separação OPL: importar espelho, reservar, coletar
- Cargas: montar, validar, distribuir nota
- Expedição: confirmar saída na tela
- Inventário
- Baixas na tela (o teto da quantidade está só no teste unitário da fase 0)
- Valor de estoque e cobrança
- Relatórios impressos e HTML aberto pelo operador
- Painel do estoque
- Visão 3D clicada
- Acondicionamento gravando palete no banco
- Coletor clicado na tela

Nenhum caso desta bateria percorre o ciclo inteiro: XML, conferência, encerramento, separação, carga, expedição e saldo depois da saída.
