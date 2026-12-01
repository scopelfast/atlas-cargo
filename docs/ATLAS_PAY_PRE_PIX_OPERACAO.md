# Atlas Pay — operação pré-PIX (manual + WhatsApp + automação)

Atualizado em 30/11/2026.

Escopo **antes** da Fase 5 (gateway / Pix dinâmico / webhook).  
Base: `docs/ATLAS_PAY.md`, `docs/ATLAS_PAY_EVOLUCAO_AGENTES.md`, `docs/PLANO_MODULO_FINANCEIRO.md`.

## Princípio ($$$$)

Sem trilha não opera dinheiro. Toda tentativa de gerar cobrança e todo WhatsApp financeiro
ficam em log append-only. Parâmetros são **por tenant** — **sem misturar** quem cobra quem.

### Quem cobra quem (não misturar)

| Modalidade | Quem cobra | Quem paga | Quem configura PIX / régua / vencimento |
| --- | --- | --- | --- |
| **A · Conexão** | **Qualquer tenant** cadastrado (agenciador da viagem), **incluindo** `default` se ele operar a oferta | Motorista | O **tenant beneficiário** (quem recebe) |
| **B · Uso** | **Somente `default` (Atlas)** | Agenciador (tenant cliente) | **Somente `default`** |

- Conexão: cada agenciador cobra o motorista dele.  
- Uso: só a Atlas fatura o agenciador. Tenant cliente **não** gera cobrança de uso.  
- WhatsApp de conexão usa textos/chave/régua do **tenant que cobrou**.  
- WhatsApp de uso usa textos/chave/régua do **`default`**.

| Trilha | Tabela / tela | O quê |
| --- | --- | --- |
| Decisão | `FIN_COBRANCA_DECISAO` · aba **Log cobrança** | GEROU / NAO_GEROU / ERRO |
| Fatura | `FIN_COBRANCA` + `FIN_COBRANCA_EVENTO` | Criada, baixa, cancelamento |
| WhatsApp | `FIN_WHATSAPP_LOG` | PIX, aviso, régua (destino mascarado) |

---

## Objetivo deste pacote

1. Baixa manual com desconto/acréscimo (`VALOR_CENTAVOS` imutável).
2. PIX estático + aviso via Switch (manual **e** automático parametrizado).
3. Vencimento configurável (conexão já; uso a espelhar).
4. Régua de lembrete enquanto fatura `ABERTA`.
5. Dashboards e logs para acompanhar $$$.

Pix dinâmico / gateway / conciliação automática = **Fase 5** (contrato interno registrado em `docs/ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md` — **não implementar** até ter PSP).

---

## Dois mundos

### A · Conexão — motorista → agenciador

**Quem cobra:** qualquer tenant da viagem (não só Atlas).

| Momento | Fato |
| --- | --- |
| **Nascimento da fatura** | Confirmação do motorista na carga (torre) |
| **Vencimento** | `DH_CRIACAO` + `fin_conexao_dias_vencimento` do **tenant beneficiário**. **0 = mesmo dia.** |
| **WhatsApp confirmação** | Já existe (“você foi selecionado”) |
| **WhatsApp PIX** | Manual na fatura. Automático na confirmação se `fin_wa_pix_na_confirmacao=S` **nesse tenant** **e** decisão GEROU (**feito**) |
| **WhatsApp na baixa** | Se `fin_wa_na_baixa_pagador` / `fin_wa_na_baixa_tenant` = `S` → envia + log. Se `N` → baixa OK + aviso ao gestor + `SKIP_CONFIG` (**feito**) |
| **Régua** | Enquanto `ABERTA`, job + params do **mesmo tenant** (a implementar) |
| **Chave / textos** | Do tenant que cobra. Hoje chave ainda centrada no `default` — **obrigatório** evoluir para por tenant (senão mistura $$$) |

### B · Uso — agenciador → Atlas

**Quem cobra:** **somente `default`**. Cliente nunca gera/aprova/gera cobrança de uso.

| Momento | Fato |
| --- | --- |
| **Nascimento da fatura** | Fechamento: Calcular → Aprovar → **Gerar** (só sessão Atlas / `default`) |
| **Vencimento** | Hoje: aprovação + 10 dias (D5 fixo). Alvo: geração + `fin_uso_dias_vencimento` **só no `default`** |
| **WhatsApp PIX** | Manual na fatura. Automático no Gerar se `fin_wa_pix_no_gerar_uso=S` **no `default`** (**feito**) |
| **Régua** | Mesma máquina, escopo `USO`, params **só do `default`** |
| **Chave / textos** | **Somente** tenant `default` |

---

## Sequência conexão (confirmação)

1. Torre confirma motorista.  
2. Sistema tenta gerar `FIN_COBRANCA` + `DH_VENCIMENTO` (criação + N).  
3. Grava `FIN_COBRANCA_DECISAO` (GEROU / NAO_GEROU / ERRO).  
4. WhatsApp “selecionado” (já).  
5. **Se GEROU** e `fin_wa_pix_na_confirmacao=S` + Switch OK → WhatsApp PIX; senão `SKIP_CONFIG` + aviso gestor.  
6. Régua periódica enquanto `ABERTA` (a implementar; para ao baixar/cancelar).  
7. Baixa manual → `PAGA` + WhatsApp se marcado; se não marcado, **informa o gestor** que não há config ativa (controle).

Se NAO_GEROU (regra off / sem componente): **não** manda PIX; o log explica.

---

## Parâmetros (`CONFIGURACAO`)

Tela: **Configurações → aba Atlas Pay** (canal Switch fica na aba Switch / WhatsApp).  
Checklist viagem nova: `docs/ATLAS_PAY_CONTROLE_E_TESTE_E2E.md`.

| Chave | Escopo | Função | Default sugerido |
| --- | --- | --- | --- |
| `fin_conexao_dias_vencimento` | Cada tenant | Dias após **criação** da fatura de conexão | `0` ou `1` (**já**) |
| `fin_uso_dias_vencimento` | Só `default` | Dias após **gerar** fatura de uso | `10` (hoje fixo no código) |
| `fin_pix_chave` / `tipo` / `titular` / `cidade` | Hoje `default`; alvo por tenant | Chave PIX estática | UI já existe |
| `fin_wa_tpl_aviso` / `fin_wa_tpl_pix` | Por tenant | Textos WhatsApp | UI já existe |
| `fin_wa_pix_na_confirmacao` | Cada tenant | `S`/`N` — PIX na confirmação do motorista | `N` (**feito**) |
| `fin_wa_na_baixa_pagador` | Cada tenant | `S`/`N` — recibo WA ao pagador na baixa | `N` (**feito**) |
| `fin_wa_na_baixa_tenant` | Cada tenant | `S`/`N` — aviso WA ao beneficiário na baixa | `N` (**feito**) |
| `fin_wa_pix_no_gerar_uso` | `default` | `S`/`N` — PIX ao gerar cobrança de uso/mensalidade | `N` (**feito**) |
| `fin_wa_regua_ativa` | Por tenant | Liga job de lembrete | `N` |
| `fin_wa_regua_tipo` | Por tenant | `AVISO` \| `PIX` \| `AMBOS` | `PIX` |
| `fin_wa_regua_inicio_dias` | Por tenant | 1º lembrete após criar (D+N) | `1` |
| `fin_wa_regua_intervalo_dias` | Por tenant | Espaçamento entre lembretes | `1` (= diário) |
| `fin_wa_regua_max` | Por tenant | Teto de envios por fatura | `5` |
| `fin_wa_regua_hora` | Por tenant | Horário `America/Sao_Paulo` | `09:00` |

Régua: só `STATUS=ABERTA`; sem telefone válido → log ERRO, não inventa número; cada disparo em `FIN_WHATSAPP_LOG`.

---

## Já entregue (pré-PIX)

1. Desconto/acréscimo na baixa + auditoria no evento.  
2. WhatsApp PIX e aviso **manuais** na fatura.  
3. Templates WhatsApp por tenant.  
4. Chave PIX (UI no `default`).  
5. Vencimento da **conexão** por tenant (`fin_conexao_dias_vencimento`).  
6. `FIN_COBRANCA_DECISAO` + aba **Log cobrança**.  
7. Dash Atlas / Meu faturamento.  
8. Automação WA: PIX na confirmação + recibo/aviso na baixa + `SKIP_CONFIG` + aviso ao gestor.

### Baixa (resumo)

- `VALOR_CENTAVOS` imutável.  
- `AJUSTE_CENTAVOS` / `VL_LIQUIDADO_CENTAVOS`.  
- `POST /api/financeiro/cobrancas/:id/baixa` com `confirmacao: "BAIXAR"`.

### WhatsApp manual

- PIX: `POST .../whatsapp-pix` (`ENVIAR_PIX`).  
- Aviso: `POST .../whatsapp-aviso` (`AVISAR_ABERTA`).  
- Destino: motorista (`CADASTROGERAL`) ou agenciador (`SAAS_CLIENTE_CONTRATANTE`).

---

## Ordem de implementação (próximo)

| # | Entrega | Por quê |
| --- | --- | --- |
| **1** | ~~PIX na confirmação + WA na baixa + aviso gestor~~ | **Feito** (controle S/N + log) |
| **2** | Régua (job + params) para conexão; depois uso | Não depende de lembrar |
| **3** | `fin_uso_dias_vencimento` no default | Mesma lógica da conexão no SaaS |
| **4** | Chave PIX **por tenant** (agenciador) | Cada um recebe no próprio PIX |
| **5** | ~~PIX no gerar uso~~ + régua uso | PIX no Gerar **feito**; falta régua |
| **6** | Gateway / QR dinâmico + baixa automática | Fase 5 — ver `ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md` |

---

## Scripts de banco (relevantes)

```text
backend/scripts/financeiro_atlas_pay_pre_pix_operacao_postgres.sql
backend/scripts/financeiro_atlas_pay_wa_templates_postgres.sql
backend/scripts/financeiro_atlas_pay_conexao_dias_vencimento_postgres.sql
backend/scripts/financeiro_atlas_pay_decisao_cobranca_postgres.sql
backend/scripts/financeiro_atlas_pay_wa_automacao_controle_postgres.sql
```

Atualizar `script_db_postgres.sql` e dump em `backups/` no mesmo envio do código (regra do repositório).

---

## Fora deste pacote

Asaas/gateway, QR dinâmico, Pix Automático, boleto, split, baixa parcial com saldo aberto.  
Contrato Fase 5 (só desenho): `docs/ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md`.  
Canais chat/APP + oferta (política): `docs/ATLAS_PAY_ESTRATEGIA_CANAIS_E_OFERTA.md`.  
Manual configurar / administrar / operar: `docs/ATLAS_PAY_MANUAL_CONFIG_ADMIN_OPERACAO.md`.
