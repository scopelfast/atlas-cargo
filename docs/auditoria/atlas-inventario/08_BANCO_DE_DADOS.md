# 08 — Banco de dados

## Como o schema chega no ambiente

| Artefato | Papel |
| --- | --- |
| `script_db_postgres.sql` | Base. **79** `CREATE TABLE IF NOT EXISTS` |
| `backend/scripts/*postgres.sql` | **179** arquivos incrementais. **74** creates, muitos repetidos |
| União de nomes | **137** tabelas distintas. **58** só nos incrementais (WMS, parte de SaaS, financeiro fino) |
| `script_db.sql` | Legado SQL Server. Não é o caminho do README |
| `docs/ESTRUTURA_BANCO_DOCUMENTACAO.md` | Explica o fluxo dos scripts; não é dicionário de colunas |
| `lib` gerado / Prisma | Não existe |

Não foi consultado um Postgres ao vivo. Este inventário é o SQL versionado. Um banco restaurado de dump pode estar à frente ou atrás dos scripts. **NÃO VERIFICADO** no servidor.

`CREATE TABLE IF NOT EXISTS` não altera tabela já criada. O relatório interno `docs/RELATORIO_AUDITORIA_PRE_HOMOLOGACAO_ATLAS.md` registra que constraints de financeiro não se reaplicam sozinhas. **Risco P2** de drift entre instalação antiga e script novo.

## Tenant, exclusão, auditoria

- Coluna padrão: `"TENANT_ID" varchar`, default `'default'`. Não se chama `organization_id`.
- `CONFIGURACAO` tem PK (`TENANT_ID`, `CHAVE`).
- Pay também usa `PAGADOR_TENANT_ID` e `BENEFICIARIO_TENANT_ID`.
- Parte das tabelas legadas ganhou tenant por `ALTER` (`adicionar_tenant_id_fase2_postgres.sql`), não no CREATE original.
- Soft delete: `FGACTIVE` / `FG_ATIVO`. Não há `DT_EXCLUSAO` nos scripts Postgres lidos.
- RLS: inexistente.
- Trilhas: `USUARIOLOGACESSO`, `FIN_COBRANCA_EVENTO`, `FIN_PERM_AUDIT`, `VIAGEM_DERIVACAO_AUDITORIA`, `REGRA_COMPATIVEL_AUDIT`, `RECUPERACAO_SENHA_LOG`, `LOG_ENVIO_WHATSAPP`. Não há uma tabela única de auditoria de CRUD.

## Unique e concorrência

| Regra | Onde | Risco se falhar |
| --- | --- | --- |
| `UK_CADASTROGERAL_TENANT_CGCCPF` | incremental | Documento repetido no tenant |
| UK antiga só em `CGCCPF` | base | Conflita com multi-tenant; a evolução troca a UK. Banco antigo **NÃO VERIFICADO** |
| `UK_MV_TENANT_CAD_PLACA_ATIVO` | veículos do motorista | Placa ativa duplicada |
| `IDX_VEICULO_PLACA` | não unique | Placa repetida em `EQUIPAMENTO` é possível |
| Celular | coluna `NRCELULAR`, **sem** unique no SQL lido | README diz celular único no sistema. **P1** se a aplicação falhar |
| `UK_FIN_FECH_TENANT_COMP` | fechamento | Duas competências |
| `WMS_MOVIMENTO_ESTOQUE (TENANT_ID, IDEMPOTENCY_KEY)` | ledger | Movimento duplicado na expedição/baixa |

Confirmação de viagem usa lock de linha (`FOR UPDATE` citado no doc do Pay). Não há fila. Dois Node na mesma base disputam o mesmo lock — o banco segura a confirmação; o rate limit em memória não.

## Tabelas por domínio (nomes vistos no SQL)

**Cadastro e geo:** `CADASTROGERAL`, `CADASTRO_TENANT_VINCULO`, `CADASTRO_ENDERECO_ENTREGA`, `CADASTRO_LOCAL_PREFERIDO`, `CIDADE`, `ESTADO`, `PAIS`, `MUNICIPIO`, `MESOREGIAO`, `MICROREGIAO`, `REGIAOATENDIMENTO`, `REGIAOCIDADE`, `REGIAOFISCAL`, `EMPRESA`, `FILIAL`, `USUARIO`, `USUARIOATIVIDADE`, `USUARIOEMPRESA`, `USUARIOFILIAL`, `TIPOATIVIDADE`, `MOTIVOREABERTURA`, `MOTIVORECUSA`, `CONFIGURACAO`.

**Frota:** `EQUIPAMENTO`, `EQUIPAMENTO_FICHA_TECNICA`, `CLASSEFROTA`, `CLASSEFROTA_CG`, `GRUPOEQUIPAMENTO`, `TIPOEQUIPAMENTO`, `MARCAEQUIPAMENTO`, `MODELOEQUIPAMENTO`, `MOTORISTA_COMPLEMENTO`, `MOTORISTA_VEICULO`, `MOTORISTAEQUIPAMENTO`, `MOTORISTARASTREAMENTO`, `CONTROLEVALIDADE`, `TIPOVALIDADE`, `DRIVER_REPUTATION`.

**Viagem:** `VIAGEMMESTRE`, `VIAGEMMOTORISTA`, `VIAGEMVEICULO`, `VIAGEMOCORRENCIA`, `VIAGEMRASTREAMENTO`, `VIAGEMRASTREAMENTO_INVALIDOS`, `VIAGEM_RASTREAMENTO`, `VIAGEMCHAT`, `VIAGEMCOMPROVANTE`, `VIAGEMEVENTO`, `VIAGEM_DERIVACAO_AUDITORIA`, `CONVOCACAO`, `CONVERSAS`, `MESSAGES`, `FEEDBACK`, `ROTEIRO`, `ROTEIRO_CG`, `ROTEIROPONTOS`, `SITUACAOVIAGEM`, `TIPOVIAGEM`, `TIPOOCORRENCIA`, `HISTORICOREABERTURA`, `DELIVERY_PROOFS`, `RANKING_DATA`, `REGRA_COMPATIVEL_AUDIT`.

**WMS:** `WMS_DONO_ESTOQUE`, `WMS_ARMAZEM`, `WMS_AREA`, `WMS_DOCA`, `WMS_GRUPO_PRODUTO`, `WMS_CATEGORIA_PRODUTO`, `WMS_PRODUTO_DONO`, `WMS_PRODUTO_OPERACIONAL`, `WMS_DEPARA_PRODUTO`, `WMS_MOVIMENTO_ESTOQUE`, `WMS_NFE_ENTRADA`, `WMS_NFE_SAIDA`, `WMS_EXPEDICAO_CARGA`, `WMS_CARGA_PROGRAMADA`, `WMS_CARGA_PROGRAMADA_NFE`, `WMS_CROSSDOCK_LOTE`, `WMS_CROSSDOCK_LOTE_NFE`, família `WMS_OPL_*`, `WMS_INVENTARIO*`, `WMS_BAIXA_ESTOQUE*`, `WMS_TRANSFERENCIA_DONO`, `WMS_ESTOQUE_SNAPSHOT_DIARIO`, `WMS_SEPARACAO_PEDIDO_ITEM`, `WMS_RESERVA_ESTOQUE_OPL`, `WMS_SHELF_APONTADO`, `WMS_MOTIVO_BAIXA` e logs de job.

**SaaS:** `SAAS_MODULO`, `SAAS_PLANO`, `SAAS_PLANO_MODULO`, `SAAS_CLIENTE_CONTRATANTE`, `SAAS_TENANT_MODULO`, `SAAS_PEDIDO_ACESSO`, `MODULO_PRODUTO`.

**Pay:** `FIN_CONTRATO`, `FIN_CONTRATO_COMPONENTE`, `FIN_COBRANCA`, `FIN_COBRANCA_EVENTO`, `FIN_FECHAMENTO_USO`, `FIN_FECHAMENTO_USO_EVENTO`, `FIN_COBRANCA_DECISAO`, `FIN_WHATSAPP_LOG`, `FIN_PERM_CATALOGO`, `FIN_PERFIL`, `FIN_PERFIL_PERMISSAO`, `FIN_USUARIO_PERFIL`, `FIN_USUARIO_PERMISSAO`, `FIN_PERM_AUDIT`.

**Operação de sistema:** `ALERT_CONFIG`, `ALERTS`, `ALERT_HISTORY`, `SOS_ALERTS`, `SOS_HISTORY`, `LOG_ENVIO_WHATSAPP`, `LOGSWEBHOOKMETA`, `USUARIOLOGACAO`, `USUARIOLOGACESSO`, `RECUPERACAO_SENHA_LOG`, `APOIO_WHATSAPP_LOG`, `SISTEMA_DEPLOY_SCRIPT`, `SISTEMA_NOVIDADE`.

## Núcleo — colunas que importam para integrar

| Tabela | Chave | Fatos |
| --- | --- | --- |
| `CADASTROGERAL` | `CDCADASTRO` | Documento `CGCCPF`, `NRCELULAR`, `FGACTIVE`. UK por tenant+documento na evolução |
| `CADASTRO_TENANT_VINCULO` | (`TENANT_ID`, `CDCADASTRO`) | Bolsão e aprovação. FK **não** declarada no CREATE lido |
| `USUARIO` | `SGUSUARIO` | `TENANT_ID`, `CDCADASTRO` |
| `SAAS_CLIENTE_CONTRATANTE` | `TENANT_ID` | FK para `SAAS_PLANO` |
| `VIAGEMMESTRE` | `IDVIAGEM` | Tipo, situação, tenant, `VLFRETE`, saldo de lote. FK de tipo **não** vista no trecho base |
| `CONVOCACAO` | `IDCONVOCACAO` | Viagem, motorista, celular, status, tenant |
| `EQUIPAMENTO` | `IDEQUIPAMENTO` | Referência/placa, tenant |
| `FIN_CONTRATO` / `FIN_COBRANCA` | `ID` | Versão, modalidade, status, `IDVIAGEM` na conexão |
| `WMS_PRODUTO_DONO` | `CD_PRODUTO` | FK dono e categoria; UK tenant+dono+código |
| `WMS_MOVIMENTO_ESTOQUE` | — | Quantidade, tipo, idempotência |
| `WMS_NFE_ENTRADA` / `WMS_NFE_SAIDA` | chave da nota | Itens em JSON de conferência |

**Inferência.** Várias FKs de viagem e convocação não estão no CREATE antigo. A integridade referencial do TMS é mais fraca que a do WMS novo e a do Pay. Órfãos são possíveis se o código apagar cadastro e deixar viagem.

## Duplicidade e órfãs aparentes

| Achado | Leitura |
| --- | --- |
| `VIAGEMRASTREAMENTO` e `VIAGEM_RASTREAMENTO` | Dois nomes. Um pode ser legado. Uso de cada um **NÃO VERIFICADO** query a query |
| `MUNICIPIO` e `CIDADE` | Sobreposição geográfica possível |
| `MICROREGIAO`, `REGIAOATENDIMENTO`, `REGIAOFISCAL` | Existem no base. Menu atual não lista microregião nem região fiscal. **Candidatas a pouco uso** — não marcadas órfãs sem `grep` de cada nome no JS |
| `FEEDBACK` | Tabela existe. Tela dedicada não apareceu nos 45 módulos |
| `script_db.sql` × Postgres | Duas fontes históricas. A viva é Postgres |

## ERD conceitual (não é o físico completo)

```mermaid
erDiagram
  SAAS_CLIENTE_CONTRATANTE ||--o{ USUARIO : tenant
  SAAS_PLANO ||--o{ SAAS_CLIENTE_CONTRATANTE : plano
  SAAS_PLANO ||--o{ SAAS_PLANO_MODULO : modulos
  CADASTROGERAL ||--o{ CADASTRO_TENANT_VINCULO : bolsao
  CADASTROGERAL ||--o{ CONVOCACAO : motorista
  VIAGEMMESTRE ||--o{ CONVOCACAO : convites
  VIAGEMMESTRE ||--o{ VIAGEMMESTRE : filha
  VIAGEMMESTRE ||--o{ DELIVERY_PROOFS : pod
  VIAGEMMESTRE ||--o{ FIN_COBRANCA : conexao
  FIN_CONTRATO ||--o{ FIN_COBRANCA : gera
  FIN_FECHAMENTO_USO ||--o| FIN_COBRANCA : uso
  WMS_DONO_ESTOQUE ||--o{ WMS_PRODUTO_DONO : produtos
  WMS_DONO_ESTOQUE ||--o{ WMS_MOVIMENTO_ESTOQUE : ledger
  WMS_NFE_ENTRADA }o--|| WMS_DONO_ESTOQUE : entrada
  WMS_CARGA_PROGRAMADA ||--o{ WMS_NFE_SAIDA : notas
  WMS_CARGA_PROGRAMADA |o--o| VIAGEMMESTRE : rascunho
```

## Performance (estático)

- Relatório de movimentação corta em 15.000 linhas.
- Licença de módulo tem cache de ~60 s por processo.
- Índices únicos citados acima cobrem os hot paths conhecidos de documento, placa ativa, fechamento e idempotência de estoque.
- Índice de listagem de viagem por tenant+situação **NÃO VERIFICADO** um a um.
- JSON de itens de NF e de conferência cresce na linha. Consulta analítica por item depende de abrir JSON. **Inferência:** isso limita BI dentro do Postgres sem tabela de item normalizada.

## Recomendação de integração

Não replicar as 137 tabelas no AXON. Expor agregados: cadastro com documento, viagem com status e frete, convocação com status, POD, NF-e de entrada/saída já conferida, movimento de estoque, cobrança Pay. O `TENANT_ID` string precisa de um de-para para o id de empresa do AXON.
