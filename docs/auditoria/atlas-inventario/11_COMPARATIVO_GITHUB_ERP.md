# 11 — Comparativo com referências

## Limite desta comparação

Consulta pública em 02/12/2026 (páginas de projeto e descrições de README). Os repositórios **não foram clonados**. Licença de cada um **não foi auditada arquivo a arquivo**. Nada foi copiado. HaulSync aparece em anúncio do próprio produto (março/abril 2026) como pré-release; isso não foi confirmado lendo o código do GitHub. OCA `stock-logistics-transport` não devolveu README útil nesta busca — a comparação OCA fica **conceitual e marcada como parcial**.

| Projeto | O que a fonte pública diz | Licença citada na fonte | Uso para o Atlas |
| --- | --- | --- | --- |
| [HaulSync](https://github.com/shafeehhecker/HaulSync) e [HaulSync-FTL](https://github.com/shafeehhecker/HaulSync-FTL) | FTL: indent, RFQ, rateio L1/L2, GPS de muitos fornecedores, POD com e-assinatura, LR/e-way bill, billing até pagamento. Node, React, Postgres. Pré-release | **NÃO VERIFICADA** | Ideias de rating e torre multi-fonte. Não reutilizar código sem licença |
| [OCA/stock-logistics-transport](https://github.com/OCA/stock-logistics-transport) | Módulos Odoo que ligam picking de estoque a transporte | OCA em geral é AGPL/LGPL — **confirmar no repo** | O Atlas já faz a ponte carga→viagem. Odoo não é a stack |
| [frappe/erpnext](https://github.com/frappe/erpnext) | ERP: estoque contábil, compras, vendas, razão, fiscal conforme localização | GPL-3.0 | Referência do que é ERP e o Atlas não é |
| [emoss08/Trenova](https://github.com/emoss08/Trenova) | TMS de transportadora nos EUA: embarque, dispatch, rating, GL, acerto de motorista, HOS, EDI, combustível. Beta fechada. Self-host | Functional Source License (não é licença permissiva) | Fronteira “o que um TMS de frota própria tem” |
| [infiniteoo/wms](https://github.com/infiniteoo/wms) | WMS “warehouse in a box”: inbound/outbound, coletor, doca, agenda, etiqueta, incidente. Next.js, Supabase | **NÃO VERIFICADA** nesta passagem | Endereço, doca viva, código de barras |

## O que o Atlas já faz melhor do que essas referências, no recorte brasileiro

Fatos do Atlas, não avaliação de maturidade dos outros:

- Convocação por WhatsApp com link público e rastro (`LOG_ENVIO_WHATSAPP`), no mesmo produto do WMS.
- Bolsão de motorista entre torres sem segundo login (`cadastro-bolsao.service.js`).
- Estoque de terceiro com dono, de-para de código, lote, validade, OPL, inventário por corte e transferência entre donos — mais próximo de operador logístico de alimentos do que o WMS genérico de prateleira do infiniteoo (que, em troca, tem coletor e doca).
- Multi-tenant de instalação única com pedido de acesso, plano e Atlas Pay.
- Viagem-filha por saldo de embarques ou toneladas.
- NF-e de entrada por XML (o fluxo fiscal brasileiro de *leitura*), que Trenova e HaulSync descrevem no vocabulário americano/indiano (BOL, LR, e-way), não em NF-e.

## O que falta no Atlas e aparece nas referências

| Ideia | Quem mostra | No Atlas |
| --- | --- | --- |
| Tabela de frete, accessorial, fuel surcharge | Trenova, HaulSync | Ausente. Só `VLFRETE` |
| RFQ para várias transportadoras com ranking de preço | HaulSync | Campanha é aviso a motoristas, não tomada de preço |
| GPS de rastreador embarcado | HaulSync, Trenova | Só GPS do celular |
| Acerto de motorista e adiantamento | Trenova, frotas ERPNext | Ausente |
| Razão contábil e contas a receber | ERPNext, Trenova | Ausente. Pay é assinatura |
| EDI | Trenova | Ausente |
| CT-e / MDF-e / CIOT (equivalente local do “documento de transporte”) | obrigação BR, não desses repos | Ausente |
| Endereço, coletor, etiqueta, porta de doca | infiniteoo/wms | Doca é cadastro. Sem RF |
| Manutenção e combustível | apps de frota no ERPNext | Ausente |
| Ordem de venda / compra ligando estoque contábil | ERPNext, OCA | WMS não é estoque contábil. Entrada não gera movimento contábil |

## O que não vale copiar

- Stack Odoo/Frappe: outro runtime, outra licença copyleft, outro modelo de módulo.
- Trenova: licença Functional Source e domínio EUA (IFTA, FMCSA, EDI X12). Serve de checklist, não de código.
- HaulSync: pré-release anunciado pelo autor. Integrar 60 GPS não é o buraco mais caro do Atlas; o buraco caro é fiscal e financeiro operacional, e isso o AXON deve ter.
- infiniteoo: Supabase+Clerk. O Atlas já tem auth e Postgres próprios. Vale o desenho de doca e etiqueta, não o backend.

## Síntese para a decisão AXON

O Atlas está no quadrante **execução** (torre + armazém de terceiro + canal WhatsApp). Os ERPs de referência estão no quadrante **registro comercial e contábil**. TMS de transportadora (Trenova) está no quadrante **receita da frota**. O AXON, se for ERP enterprise, deve ocupar o quadrante que o Atlas não ocupa, e consumir eventos do quadrante que o Atlas já opera. Detalhe em `12_INTEGRACAO_ATLAS_AXON.md`.
