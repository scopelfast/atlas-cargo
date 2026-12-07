# 03 — TMS e operação de transporte

## Ciclo que o código implementa

```mermaid
flowchart TD
  A[Torre cria VIAGEMMESTRE] --> B[Roteiro e classes]
  B --> C[Lista compatíveis]
  C --> D[CONVOCACAO PENDENTE]
  D --> E[Switch Digital]
  E --> F{Motorista}
  F -->|App ou /convocacao| G[ACEITA ou RECUSADA]
  G --> H[Torre confirma]
  H --> I{Lote?}
  I -->|não| J[CONFIRMADA e lock da viagem]
  I -->|sim| K[viagem-lote-saldo cria filha]
  H --> L[Atlas Pay conexão se regra ativa]
  J --> M[GPS macro chat SOS]
  K --> M
  M --> N[POD delivery-proof]
  WMS[WMS_CARGA_PROGRAMADA] -->|viagem-rascunho| A
```

Evidência central: `backend/controllers/viagemmestre.controller.js`, `backend/routes/viagemmestre.routes.js`, `backend/routes/viagem-public.routes.js`, `backend/services/viagem-lote-saldo.service.js`, `backend/services/whatsapp-switch-digital.service.js`.

## Situação da viagem e da convocação

**Fato.** `SITUACAO_VIAGEM` no controller: `A` Aprovada, `C` Cancelada, `D` Preparação, `E` Final de rota, `F` Finalizada, `M` Emissão documentos, `P` Programada, `T` Em trânsito.

**Fato.** `CONVOCACAO.STATUS` usado no mesmo controller: `PENDENTE`, `ACEITA`, `RECUSADA`, `CONFIRMADA`, `ACEITA_DESCARTADA`.

**Fato.** Confirmação (`confirmarConvocacao`) exige status `ACEITA`. Viagem comum impede segunda `CONFIRMADA`. Lote chama `consumirECriarFilha`. Há `FOR UPDATE` citado na documentação do Pay para a confirmação da viagem comum — a proteção está descrita em `docs/ATLAS_PAY.md` e encadeada na confirmação. A leitura linha a linha do SQL de lock **não** foi refeita inteira neste relatório; o símbolo e o doc concordam.

**Fato.** `desistirLote` e `reativarConvocacao` (reativar só a partir de `CONFIRMADA`) cancelam cobrança de conexão aberta, segundo o inventário funcional e os testes D-01/D-02.

## Mapa de capacidades

| Capacidade | Situação | Evidência | Lacuna |
| --- | --- | --- | --- |
| Cadastro da demanda (viagem) | IMPLEMENTADO SEM VALIDAÇÃO | `listar`, `criar`, `atualizar`, `excluir` | Não é um pedido comercial com versão |
| Roteiro, pontos, mapa, distância | IMPLEMENTADO SEM VALIDAÇÃO | `roteiros.routes.js`, OSRM em `mapa-rota-fetch.service.js` | Servidor de rota é configuração, default público |
| Compatibilidade por classe de frota | IMPLEMENTADO SEM VALIDAÇÃO | `buscarMotoristasCompatíveis`, `REGRA_COMPATIVEL_AUDIT` | — |
| Convocação e rastro de envio | IMPLEMENTADO SEM VALIDAÇÃO | `criarConvocacoes`, `LOG_ENVIO_WHATSAPP`, `LOGSWEBHOOKMETA` | Sem retry HTTP no fetch do Switch |
| Aceite, recusa, motivo | IMPLEMENTADO SEM VALIDAÇÃO | app + `responderConvocacao` + `MOTIVORECUSA` | — |
| Desistência de lote | IMPLEMENTADO | `POST /convocacoes/:id/desistir-lote` | Teste existe, não reexecutado aqui |
| Reativação | IMPLEMENTADO SEM VALIDAÇÃO | `POST /convocacoes/:id/reativar` | — |
| Cancelamento da viagem | PARCIAL | situação `C` no catálogo | Fluxo de estorno financeiro operacional inexistente porque não há contas a receber |
| Viagem-filha | IMPLEMENTADO SEM VALIDAÇÃO | `VIAGEM_DERIVACAO_AUDITORIA`, `TIPO_SALDO` EMBARQUES/TONELADAS | — |
| Oferta / campanha | IMPLEMENTADO SEM VALIDAÇÃO | `OPORT_CAMPANHA`, link `oportunidades-publicas/:token` | Não é RFQ multi-transportadora com ranking de preço |
| Frete | PARCIAL | coluna `VLFRETE`; `vlFretePropostoMotorista` na divergência de placas | Sem tabela, faixa, pedágio, ICMS |
| Agenciamento | PARCIAL | campanha + bolsão | Sem contrato de comissão de agente |
| Documentos do motorista | IMPLEMENTADO SEM VALIDAÇÃO | CNH, validades, bloqueio por vencimento na ficha | Sem integração DETRAN |
| Transportador / agregado / terceiro | PARCIAL | papéis no `CADASTROGERAL` | Sem contrato de agregado nem RNTRC |
| Veículo e disponibilidade | PARCIAL | equipamento + veículo do motorista + viagem | Sem pátio, manutenção ou “disponível agora” como recurso |
| Conjunto cavalo + carretas | NÃO IMPLEMENTADO | — | — |
| Paradas | PARCIAL | pontos de roteiro e paradas da carga WMS | Parada TMS não é um WMS stop com janela e POD por parada comprovado de ponta a ponta. POD é por viagem |
| Ocorrências | IMPLEMENTADO SEM VALIDAÇÃO | `TIPOOCORRENCIA`, `VIAGEMOCORRENCIA`, macros | — |
| Coleta e entrega | PARCIAL | roteiro + POD final | Sem workflow distinto de coleta versus entrega com canhoto por NF |
| POD / canhoto | PARCIAL | `DELIVERY_PROOFS`, `POST /api/motorista/delivery-proof/` | Canhoto não é documento fiscal nem imagem indexada por NF |
| Rastreamento | IMPLEMENTADO SEM VALIDAÇÃO | GPS do app, `sincronizar-rastreamento`, mapa | Não há integração Samsara/Sascar/Omnilink |
| Torre | IMPLEMENTADO SEM VALIDAÇÃO | alertas, chat, SOS, mapa, ranking, logs | Alertas são regras do próprio Atlas, não torre multi-fonte |
| Adiantamento e acerto | NÃO IMPLEMENTADO | busca sem ocorrência em `*.js` | — |
| Comissão de motorista | NÃO IMPLEMENTADO | — | — |
| Custo e rentabilidade | NÃO IMPLEMENTADO | — | — |
| Duplicidade de convocação | PARCIAL | lock na confirmação da viagem comum; lote consome saldo | **NÃO VERIFICADO** se dois cliques simultâneos no aceite público são idempotentes |
| Bloqueio por inadimplência Pay | IMPLEMENTADO | `finInad.aplicarGate` no aceite e na criação | Política da plataforma, não do frete. Fail-open com warning |
| Bloqueio por documento vencido | PARCIAL | controle de validade no cadastro | Não foi medido se a convocação recusa CNH vencida em todos os caminhos |
| Fiscal | NÃO IMPLEMENTADO | situação `M` sem emissor | — |

## Perfis no fluxo

| Passo | Perfil |
| --- | --- |
| Abrir viagem, convocar, confirmar, reativar | Usuário da torre com atividade de viagem |
| Aceitar, GPS, macro, POD, SOS | Motorista (JWT `tipo: 'motorista'`, 7 dias) ou anônimo no link público de convocação |
| Ver funil | Relatório de convocações |
| Plataforma | Tenant `default` opera Switch e pedidos de acesso |

## Endpoints que sustentam o ciclo

Montados em `/api` e de novo em `/cargas/api`.

| Método | Caminho | Função |
| --- | --- | --- |
| GET/POST | `/api/viagens` | Lista e cria |
| PUT/DELETE | `/api/viagens/:id` | Atualiza e exclui |
| GET | `/api/viagens/:idViagem/motoristas-compativel` | Compatíveis |
| POST | `/api/convocacoes` | Cria convites |
| POST | `/api/convocacoes/:id/confirmar` | Torre confirma |
| POST | `/api/convocacoes/:id/desistir-lote` | Desistência |
| POST | `/api/convocacoes/:id/reativar` | Reabre |
| GET/POST | `/api/public/convocacao/:id` e `/responder` | Link público |
| POST | `/api/motorista/aceitar-convocacao/:id` | App |
| POST | `/api/motorista/recusar-convocacao/:id` | App |
| GET/POST | `/api/motorista/cargas-disponiveis`, `/aceitar-carga/:idviagem` | Oferta de viagem |
| POST | `/api/motorista/gps`, `/macro`, `/evento` | Execução |
| POST | `/api/motorista/delivery-proof/` | POD |
| POST | `/api/viagens/webhook/switch-digital` | Retorno do canal |
| GET/POST | `/api/oportunidades-campanhas` | Campanha |
| GET | `/api/relatorio-convocacoes/relatorio` | Funil |
| POST | `/api/wms/cargas/.../viagem-rascunho` | Ponte WMS |

Lista completa de chat, SOS e alertas está no relatório 07.

## Do que a “carga” é dona

| Nome na operação | Dono no sistema | Até onde vai |
| --- | --- | --- |
| Viagem | Torre / TMS | Convocação, execução, POD, valor de frete digitado |
| Carga programada | WMS | NF de saída, paradas, expedição, rascunho de viagem |
| Cobrança de conexão | Atlas Pay | Percentual do `VLFRETE` se a regra do contrato estiver ativa |
| Cobrança de armazenagem | WMS | Percentual sobre pico de valor e expedição, por dono de estoque |

**Recomendação.** Numa integração com ERP, “carga” não pode ser uma palavra só. Publicar eventos `ViagemConfirmada`, `PodRegistrado`, `CargaWmsExpedida` com ids diferentes.

## Prevenção de duplicidade — o que foi visto

- Confirmação de viagem comum: uma `CONFIRMADA`.
- Lote: consumo de saldo e auditoria `VIAGEM_DERIVACAO_AUDITORIA`.
- Placa ativa do motorista: índice `UK_MV_TENANT_CAD_PLACA_ATIVO`.
- Celular único “no sistema inteiro” é regra de produto no README. **Não** há UNIQUE em `NRCELULAR` nos scripts Postgres lidos. **Risco P1:** a unicidade pode estar só na aplicação.

## O que falta para um TMS de transportadora

Rating, accessorial, pedágio, CIOT, contrato de frete, conhecimento, manifesto, adiantamento, carta-frete, acerto, comissão, posto, manutenção e custo por km. Isso não está “escondido” numa tela: a busca em `backend/**/*.js` e SQL não achou esses domínios.
