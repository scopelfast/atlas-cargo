# Entrada de uma carreta de crossdock

Tenant: **cleverson-scopel**.  
Pasta dos XML: `docs/xml-crossdock-entrada`.  
São 10 notas, NF 1 a 10, série 1. Emitente: Embarcador 01. Destinos: Destinatário 01, Destinatário 02 e Destinatário 03. Produtos: SKU 001 e SKU 002.

O SQL da volta da rua já rodou nesta base (`atlas_cargo_prd`): a coluna `TP_ENTRADA` existe. Esta entrada não usa essa coluna. Ela só entra a carreta.

## Antes de importar

1. Entre no sistema com o usuário do tenant **cleverson-scopel**. O cabeçalho tem que mostrar esse tenant. Se mostrar `default`, pare. A nota cairia na empresa errada.
2. Informe o embarcador na ficha da carga antes de importar. A importação marca o emitente no cadastro, mas não preenche a carga no lugar desse campo.
3. Informe o dono do estoque. Sem embarcador ou sem dono, **Importar e vincular** não envia os XML.

## Dar entrada

1. Abra **6.3.Crossdocking**.
2. Aba **Dados**. Crie o lote com o código `CARRETA-TESTE-01`.
3. Aba **Carga**. Selecione essa carreta. Grave placa `TST0A01`, modo **Separada por NF** e o embarcador marcado no passo anterior.
4. Em **Arquivo(s) XML**, escolha os 10 arquivos da pasta `docs/xml-crossdock-entrada`. Não escolha a pasta inteira: o campo pede os arquivos.
5. Clique em **Importar e vincular**.
6. A mensagem esperada é: **Importação concluída: 10 de 10 XML(s).**
7. A lista da carreta mostra as NF 1 a 10. O painel conta 10 importadas.

## As notas

| Arquivo | NF | Destinatário |
| --- | --- | --- |
| nfe-entrada-000001.xml | 1 | Destinatário 01 |
| nfe-entrada-000002.xml | 2 | Destinatário 02 |
| nfe-entrada-000003.xml | 3 | Destinatário 03 |
| nfe-entrada-000004.xml | 4 | Destinatário 01 |
| nfe-entrada-000005.xml | 5 | Destinatário 02 |
| nfe-entrada-000006.xml | 6 | Destinatário 03 |
| nfe-entrada-000007.xml | 7 | Destinatário 01 |
| nfe-entrada-000008.xml | 8 | Destinatário 02 |
| nfe-entrada-000009.xml | 9 | Destinatário 03 |
| nfe-entrada-000010.xml | 10 | Destinatário 01 |

Cada XML tem dois itens, SKU 001 e SKU 002, descrição Produto Teste 001 e Produto Teste 002.

Se uma nota já tiver sido importada nesse tenant, o sistema não duplica: vincula a nota existente nesta carreta e o resumo conta isso em "Já importadas e vinculadas".
