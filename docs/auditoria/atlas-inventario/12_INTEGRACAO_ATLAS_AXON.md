# 12 — Integração Atlas × AXON (proposta, sem implementar)

## Princípio

Um dado mestre tem um dono. O outro sistema guarda o id externo e não edita o campo por conta própria. O Atlas não deve ganhar razão contábil, CT-e nem contas a pagar para “encontrar” o AXON. O AXON não deve reimplementar convocação, OPL e validade de estoque de terceiro.

## Quem é dono

| Dado | Dono proposto | Motivo |
| --- | --- | --- |
| Empresa do grupo, filial, plano de contas, centro de custo | AXON | ERP |
| Cliente comercial e contrato de frete / tabela | AXON | Não existe tabela no Atlas; `VLFRETE` é instância |
| Fornecedor, título a pagar, banco, Pix Cob, boleto, CNAB | AXON | Ausente no Atlas |
| CT-e, MDF-e, NFS-e, obrigação fiscal | AXON | Situação `M` do Atlas não emite |
| Tenant de software, plano, Atlas Pay, inadimplência da **assinatura** | Atlas | Já versionado e testado. Não é o contas a receber do embarcador |
| Motorista operacional, CNH, veículo da viagem, bolsão | Atlas, com espelho somente leitura no AXON | O celular e a aprovação nascem na torre e no app |
| Viagem, convocação, aceite, GPS, macro, POD, SOS | Atlas | Núcleo vivo |
| Dono de estoque, produto logístico, lote, validade, OPL, endereço futuro | Atlas | WMS de 3PL |
| Produto contábil, NCM fiscal mestre, estoque valorado na contabilidade | AXON | O valor WMS do Atlas é gerencial |
| Usuário da torre e do armazém | Atlas | Menu por atividade |
| Usuário do financeiro e do fiscal | AXON | Outro RBAC |

Cadastro de pessoa é o ponto de atrito. `CADASTROGERAL` mistura motorista, transportador, cliente e contratante. **Recomendação:** o AXON é dono de cliente e fornecedor com CNPJ; o Atlas é dono de motorista e de veículo operacional. O vínculo é `documento + papel`, não uma tabela única sincronizada nos dois sentidos.

## O que permanece só no Atlas

- App do motorista, link `/convocacao`, Switch Digital, campanha.
- Compatibilidade por classe de frota e bolsão.
- Torre: mapa, chat, alerta, SOS, ranking operacional.
- WMS: recebimento XML, conferência, picking OPL, expedição, inventário, transferência de dono, cross-dock.
- Atlas Pay (cobrança do **software**).
- Multi-tenant da instalação logística.

## O que nasce no AXON

- Plano de contas, lançamento, contas a pagar e a receber, tesouraria.
- Tabela de frete, cotação, contrato comercial, CIOT, pedágio, adiantamento e acerto.
- Emissão e armazenamento fiscal.
- NFS-e do serviço de armazém, consumindo a **apuração** que o Atlas já calcula (`wms-cobranca-operacional`), não recalculando lote e validade.
- Compras, manutenção e combustível, se o AXON for também da frota própria.
- Identidade corporativa (SSO) se um dia os dois tiverem o mesmo usuário humano. Até lá, contas separadas com id externo.

## O que é compartilhado por integração

| Evento Atlas → AXON | Quando | Payload mínimo |
| --- | --- | --- |
| `cadastro.aprovado` | Motorista ou transportador aprovado | id Atlas, documento, papel, tenant |
| `viagem.confirmada` | Torre confirma convocação | id viagem, motorista, veículo, `VLFRETE`, origem, destino, tenant |
| `viagem.finalizada` | Situação `F` | id, datas, POD id |
| `pod.registrado` | Foto gravada | id viagem, id proof, hash, instante |
| `wms.nfe_entrada.encerrada` | Conferência fechada | chave NF-e, dono, quantidades conferidas |
| `wms.carga.expedida` | Saída confirmada | id carga, chaves de saída, divergência |
| `wms.cobranca.apurada` | Fechamento do serviço de armazém | dono, competência, valor armazenagem, valor expedição |
| `wms.movimento` | Baixa, transferência, ajuste de inventário | tipo, quantidade, lote, validade, idempotency key |

| Comando AXON → Atlas | Quando | Efeito |
| --- | --- | --- |
| `frete.autorizado` | Cotação aceita no ERP | Cria ou atualiza viagem com valor e referência do pedido AXON. A torre continua convocando |
| `cliente.atualizado` | Cadastro mestre | Atualiza o papel cliente no Atlas, não o motorista |
| `bloqueio.comercial` | Inadimplência **do frete** no AXON | Flag na viagem. Não usar o gate do Atlas Pay, que é inadimplência da assinatura |

## Como integrar sem acoplar tabela

O Atlas não tem outbox. **Recomendação:** tabela `INTEGRACAO_OUTBOX` no Postgres do Atlas (dona: Atlas), gravada na mesma transação da confirmação, da expedição e do encerramento de NF. Um worker publica HTTP assinado e marca enviado. Retentativa com a mesma chave. O AXON persiste `idempotency_key` único.

Não começar por sincronizar as 137 tabelas. Não dar ao AXON o usuário `DB_USER` do Atlas.

Identidade entre sistemas: cada lado emite o próprio JWT. A chamada servidor-servidor usa um token de integração com `tenant` explícito e audiência, não o JWT de um usuário da torre copiado. O header `X-Atlas-Pay-Tenant` **não** serve de modelo para o AXON: ele existe para o operador do `default` agir em nome de um cliente do Pay.

Rastreio: todo evento carrega `tenant_id` Atlas, `empresa_id` AXON (de-para), `correlation_id` e a chave de idempotência já usada no ledger WMS quando houver movimento.

## O que não fazer

- Lançar o `VLFRETE` direto na contabilidade sem documento fiscal e sem conta.
- Fazer o AXON ler `FIN_COBRANCA` como se fosse fatura de frete.
- Fazer o Atlas Pay bloquear viagem porque o cliente do embarcador está inadimplente no AXON, ou o contrário.
- Duplicar produto: o código logístico (de-para, fator, validade) fica no Atlas; o item fiscal fica no AXON; a ponte é código externo.
- Copiar Trenova, ERPNext ou HaulSync para dentro do AXON sem auditoria de licença.

## Sequência sugerida (só desenho)

1. De-para tenant Atlas ↔ empresa AXON.
2. Outbox e um evento: `viagem.confirmada`.
3. AXON grava um “embarque” somente leitura.
4. Evento `wms.cobranca.apurada` vira pré-fatura no AXON, onde nasce a NFS-e.
5. Comando `frete.autorizado` na volta, quando o AXON tiver tabela de frete.
6. SSO por último.

Nada disso foi implementado.
