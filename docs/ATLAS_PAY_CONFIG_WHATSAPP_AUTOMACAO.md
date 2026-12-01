# Atlas Pay — configurações WhatsApp / vencimento / automação

Atualizado em 30/11/2026.

Documento de **como configurar e o que implementar**.  
Plano completo e fluxos: `docs/ATLAS_PAY_PRE_PIX_OPERACAO.md`.  
Canvas: Atlas Pay pré-PIX automação.

---

## Regra de ouro (não misturar $$$)

| Modalidade | Quem cobra | Quem paga | Onde configura |
| --- | --- | --- | --- |
| **A · Conexão** | **Qualquer tenant** (agenciador da viagem) | Motorista | **Esse tenant** |
| **B · Uso** | **Somente `default`** | Agenciador | **Somente `default`** |

---

## Controle (obrigatório)

1. **Marcado S + Switch com token** → dispara WhatsApp e grava `FIN_WHATSAPP_LOG` (sucesso ou falha).  
2. **Desmarcado (N)** → **não** envia; grava `SKIP_CONFIG` no log; **baixa/confirmação financeira seguem**; UI avisa o gestor: *não há configuração ativa*.  
3. **Marcado S sem Switch** → **não** envia; log `SKIP_CONFIG` / falha; aviso ao gestor para configurar token ou desmarcar.  
4. Sem inventar telefone: destino vem do cadastro (motorista / cliente 9.5).

Baixa financeira **nunca** depende do WhatsApp.

---

## Onde fica na tela (separado de propósito)

| Aba | Conteúdo |
| --- | --- |
| **Switch / WhatsApp** | Canal: token, endpoint, teste. **Sem** regras de $$$ |
| **Atlas Pay** | 1 Vencimento · 2 Chave PIX · 3 Disparos S/N · 4 Textos · mapa de controle |

Contrato (valores) = módulo **9.7 Atlas Pay → Contratos**.

API automação: `GET|PUT /api/configuracoes/fin-wa-automacao`  
Checklist E2E: `docs/ATLAS_PAY_CONTROLE_E_TESTE_E2E.md`

---

## Já implementado

| Item | Chave / artefato | Nota |
| --- | --- | --- |
| Vencimento conexão | `fin_conexao_dias_vencimento` | Criação + N dias; `0` = mesmo dia; **por tenant** |
| Textos aviso / PIX / baixa | `fin_wa_tpl_*` | Por tenant; placeholders de viagem/contratador/central |
| Contato central | `fin_wa_contato_central` | `{{central_contato}}`; fallback Switch suporte |
| PIX na confirmação | `fin_wa_pix_na_confirmacao` | `S`/`N` — após GEROU (conexão) |
| PIX no gerar uso/mensalidade | `fin_wa_pix_no_gerar_uso` | `S`/`N` — **só `default`**; ao Gerar fechamento |
| Recibo WA na baixa (pagador) | `fin_wa_na_baixa_pagador` | `S`/`N` |
| Aviso WA na baixa (tenant) | `fin_wa_na_baixa_tenant` | `S`/`N` — telefone 9.5 |
| Textos baixa | `fin_wa_tpl_baixa_pagador`, `fin_wa_tpl_baixa_tenant` | Opcional |
| Chave PIX | `fin_pix_*` | UI ainda grava no **default** (débito) |
| PIX / aviso manuais | Botões na fatura | Independentes dos switches |
| Log decisão | `FIN_COBRANCA_DECISAO` | GEROU / NAO_GEROU / ERRO |
| Log WhatsApp | `FIN_WHATSAPP_LOG` | PIX, AVISO, PIX_CONFIRMACAO, BAIXA_*, SKIP_CONFIG |
| Aviso gestor na baixa | `whatsappControle` na API | Toast warning se SKIP/SEM_SWITCH |

Script: `backend/scripts/financeiro_atlas_pay_wa_automacao_controle_postgres.sql`

---

## A implementar (próximo)

### Régua (lembrete enquanto ABERTA)

| Chave | Função | Default sugerido |
| --- | --- | --- |
| `fin_wa_regua_ativa` | Liga job | `N` |
| `fin_wa_regua_tipo` | `AVISO` \| `PIX` \| `AMBOS` | `PIX` |
| `fin_wa_regua_inicio_dias` | 1º envio após criar (D+N) | `1` |
| `fin_wa_regua_intervalo_dias` | Espaçamento | `1` |
| `fin_wa_regua_max` | Teto por fatura | `5` |
| `fin_wa_regua_hora` | Horário `America/Sao_Paulo` | `09:00` |

### Demais

- `fin_uso_dias_vencimento` (só default)  
- Chave PIX **por tenant** (conexão)  
- Régua (conexão + uso)

---

## Como operar no dia a dia

1. Entrar no **tenant certo**.  
2. Switch / WhatsApp → token + marcar só o que deve enviar.  
3. Baixar fatura → se WA off, toast de controle; se on, envio + log.  
4. Acompanhar: **Cobranças** + **Log cobrança** + `FIN_WHATSAPP_LOG`.

---

## Fora deste escopo

Gateway, QR dinâmico, Pix Automático, boleto, split, baixa parcial com saldo.
