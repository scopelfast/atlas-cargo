# Torre de controle — caminho do teste de 08/12/2026

Registro do que foi executado nesta sessão, na ordem, para conferência. Não é um roteiro para repetir o disparo. O WhatsApp da convocação **30** não deve ser reenviado: o Switch recusou porque o contato já está em outro atendimento.

Ambiente: API em `http://localhost:8083`, banco `atlas_cargo_prd`, tenant **default** (instalação padrão), usuário da torre `admin`. Os dois motoristas usados são o cadastro **1** e o cadastro **2** desse tenant. Os nomes de tela não entram aqui.

## Como ler o resultado

| Pergunta | Resposta |
| --- | --- |
| A viagem de teste existe e ficou programada? | Sim. Viagem **17**, situação `P` |
| Os dois motoristas foram convocados? | Sim. Convocações **29** e **30** |
| O aceite, a confirmação e o PIX fecharam? | Sim, só no cadastro **1** |
| A cobrança foi baixada? | Sim. Cobrança **18**, status `PAGA` |
| Os dois cadastros usam o mesmo telefone? | Não. Os dois têm número, e os números são diferentes |
| O segundo disparo falhou por bug do Atlas? | Não. O Switch recusou o contato porque ele já está em outro atendimento |
| Entrou no app do motorista? | A tela de login abriu. A senha não foi testada. O aceite usou o link público |

## Caminho percorrido

### 1. Viagem

Criada em 08/12/2026 às 09:40, observação `Teste torre e2e`.

| Campo | Valor gravado |
| --- | --- |
| Viagem | 17 |
| Tenant | default |
| Tipo | 1 (coleta) |
| Classe | 1 (GERAL) |
| Roteiro | 1 |
| Situação | `FGSITVIAGEM = P` (Programada). Antes da confirmação estava em preparação (`D`) |
| Frete | R$ 1.500,00 |
| Peso / cubagem | 10 t / 20 m³ |
| Rastreado | Não |
| Previsto | 09/12/2026 12:40 até 10/12/2026 12:40 |
| Distância na viagem | vazia em `DISTANCIAKM`. A página pública mostrou a distância do roteiro |

A rota vista na tela foi Curitiba → Cascavel.

### 2. Motoristas compatíveis e convocação

`GET /api/viagens/17/motoristas-compativel` devolveu os cadastros 1 e 2. As convocações foram criadas em seguida.

| Convocação | Cadastro | Status agora | Localização | Acesso ao link | Placas | Envio Switch (`DHENVIOMETA`) |
| --- | --- | --- | --- | --- | --- | --- |
| 29 | 1 | CONFIRMADA | sim | sim | `C` (confirmou) | sim |
| 30 | 2 | PENDENTE | não | não | sem registro | não |

O primeiro envio de teste saiu sem telefone no corpo e voltou “motorista sem número de WhatsApp válido”. Isso foi o script de prova, não a tela. A tela preenche o celular do cadastro antes de enviar. O envio foi repetido com o número do cadastro.

Resultado do Switch:

- Cadastro 1, convocação 29: mensagem enviada.
- Cadastro 2, convocação 30: HTTP 400, contato já em outro atendimento. Não houve nova tentativa e o ticket do outro atendente não foi fechado.

### 3. Aceite da carga

Feito na API pública, o mesmo caminho do link que o WhatsApp abre (`/convocacao/:id`), em localhost. Não foi pelo túnel configurado em `link_app_motorista`.

1. `POST /api/public/convocacao/29/atualizar-localizacao` com latitude `-25.4284` e longitude `-49.2733`.
2. `POST /api/public/convocacao/29/responder` com aceite e confirmação de placas.
3. Resposta 200, “Convocação aceita com sucesso!”.

A página `http://localhost:8083/convocacao/29` foi aberta depois e mostrou **CONFIRMADA**, placas confirmadas, viagem 17, tipo coleta, classe GERAL.

### 4. Confirmação na torre, PIX e baixa

`POST /api/convocacoes/29/confirmar` respondeu 200. A viagem passou a Programada e a cobrança nasceu na mesma transação.

| Campo | Valor conferido no banco agora |
| --- | --- |
| Decisão | `FIN_COBRANCA_DECISAO` resultado `GEROU`, motivo `OK`, viagem 17, convocação 29, cobrança 18 |
| Cobrança | 18, modalidade `CONEXAO`, status `PAGA` |
| Valor | 10000 centavos = R$ 100,00. É a conexão do contrato, não o frete de R$ 1.500,00 |
| Vínculo | viagem 17, convocação 29 |

Logs em `FIN_WHATSAPP_LOG` da cobrança 18:

| ID | Tipo | Resultado | Detalhe |
| --- | --- | --- | --- |
| 49 | `PIX_CONFIRMACAO` | S | enviado · R$ 100,00 |
| 50 | `BAIXA_PAGADOR` | S | enviado · R$ 100,00 |
| 51 | `BAIXA_TENANT` | N | Ticket em outro atendimento. Atendente: undefined - Fila: Atlas Cargo |

A baixa manual usou `POST /api/financeiro/cobrancas/18/baixa` com confirmação `BAIXAR`. A cobrança ficou paga. O aviso ao pagador (cadastro 1) saiu. O aviso ao telefone do tenant não saiu, pelo mesmo motivo do Switch: ticket já aberto com outro atendente. O texto “Atendente: undefined” ficou nesse log 51. A correção de texto vale para o próximo envio; o log antigo não foi reescrito.

### 5. Telas, depois do fluxo

Entrou de novo no painel. O limite estava em 5 de 5 sessões; a sessão mais antiga foi encerrada para abrir vaga.

| Tela | O que apareceu |
| --- | --- |
| Gerenciar Viagens, filtro ID 17 | 1 registro, viagem 17 Programada, Curitiba → Cascavel |
| Convocações, filtro viagem 17 | 2 registros. 30 pendente, sem acesso. 29 confirmada, com acesso em 08/12/2026 09:42 |
| Contador da grade | `2 registro(s) encontrado(s)`. Antes da correção a mesma tela mostrava a chave `web.modulos.viagens.registrosEncontrados` |
| Atlas Pay → Cobranças, status Paga, busca 18 | cobrança 18, A · Conexão, Paga, R$ 100,00, viagem 17. O resumo ao lado ainda mostrava R$ 500,00 em conexão aberta de outras cobranças |
| Relatório de convocações | abriu com token. Totais na hora: 17 viagens, 32 convocações, 2 pendentes, 3 aceitas, 4 recusadas, 15 confirmadas, 6 aceitas descartadas, 29 com acesso, 28 com resposta, 0 divergência de placas |
| Mapa de viagem | filtros abriram, sem erro de carregamento |
| Alertas | 0 pendentes, 0 em análise, 0 tratados |
| Chat | 2 conversas, 0 não lidas |
| SOS | 0 ativos, 0 em tratamento, 0 resolvidos |
| Ranking | tela ainda é o aviso “Em desenvolvimento”. A API `GET /api/ranking` responde 200 com lista vazia |
| App do motorista `/motorista/` | tela de login (celular, CPF ou CNPJ). Os cadastros 1 e 2 têm senha gravada. A senha não foi digitada |

APIs conferidas com o token da torre, depois do ajuste do ranking:

| Chamada | HTTP |
| --- | --- |
| `GET /api/financeiro/cobrancas/18` | 200, status PAGA |
| `GET /api/ranking` e `/top10` | 200, vazio |
| `GET /api/ranking/graficos` | 500 antes da correção; 200 depois, com `top10`, `evolucaoMensal` e `distribuicaoPontuacao` |
| `GET /api/alertas` e `/contador` | 200 |
| `GET /api/chat/conversas` | 200, 2 conversas |
| `GET /api/sos/ativos` e `/contador` | 200 |
| `GET /api/public/convocacao/29` | 200 |
| `GET /api/relatorio-convocacoes/relatorio` | 200 |

## Erros encontrados e o que mudou no código

| O que quebrou | Causa | Correção |
| --- | --- | --- |
| Convocações e o relatório abriam “Erro ao carregar” / 401 | o `fetch` do módulo saía sem `Authorization` | `gerenciar-viagens/js/script.js` e `relatorio-convocacoes/js/script.js` passam o token em toda chamada do módulo |
| Contador “N web.modulos.viagens.registrosEncontrados” | a tradução não estava carregada na página solta do módulo | `textoRegistros()` usa “N registro(s) encontrado(s)” quando a chave não resolve. `i18n-web.js` entrou no `index.html` de Gerenciar Viagens |
| `GET /api/ranking` 500 | colunas de `RANKING_DATA` sem aspas iam para minúsculo no PostgreSQL | `reputation.controller.js`, listagem com colunas entre aspas |
| `GET /api/ranking/graficos` 500 | SQL ainda usava `FORMAT`, `DATEADD` e `GETDATE` | mesma controller: `to_char` e `CURRENT_TIMESTAMP - INTERVAL '12 months'`, colunas entre aspas |
| Texto “Atendente: undefined” | o Switch devolve esse texto e ele ia para o log | `whatsapp-switch-digital.service.js`, `limparTextoSwitch`, troca por “Atendente: não informado” no próximo envio |

A API foi reiniciada na porta 8083 para carregar a controller e o texto do Switch. O JavaScript da tela vale no próximo carregamento da página (`script.js?v=20261208-contagem`).

Nada disso alterou tabela, coluna ou menu. Não há script novo de banco.

## O que este teste não cobre

- Senha do app do motorista. A tela abre; o login autenticado não foi feito.
- O link público configurado no tenant (túnel Cloudflare). O aceite foi em `localhost:8083`.
- Reenvio da convocação 30 e novo aviso de baixa ao tenant. Os dois esbarram no ticket já aberto no Switch.
- Reescrita do log 51. Ele continua com “Atendente: undefined”.
- Tela de Ranking completa. A API lista e a de gráficos respondem; a página segue o aviso de módulo em construção, e não há pontuação calculada.
- Bateria de estoque (WMS). Esses scripts gravam movimento de estoque e ficam fora deste fluxo.
- Commit. Os arquivos alterados estão só na pasta de trabalho.

## Conferir em cinco minutos

1. Gerenciar Viagens → Filtros → ID Viagem `17` → Filtrar. A grade deve mostrar Programada.
2. Aba Convocações → viagem `17` → Carregar. Devem aparecer a 30 pendente e a 29 confirmada, com o texto `2 registro(s) encontrado(s)`.
3. Atlas Pay → Cobranças → status Paga → busca `18`. A linha 18 deve estar Paga, conexão, R$ 100,00, viagem 17.
4. Abrir `http://localhost:8083/convocacao/29`. O status deve ser CONFIRMADA.
5. Não disparar de novo a convocação 30.

Os scripts soltos usados só para a prova (`backend/scripts/_probe_*` e `_rodar_torre_*` desta sessão) foram apagados. Não fazem parte do sistema.
