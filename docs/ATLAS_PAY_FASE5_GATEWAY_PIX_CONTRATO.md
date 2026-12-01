# Atlas Pay — Fase 5: contrato interno (gateway / PIX dinâmico)

**Status:** registrado para não se perder — **não implementar** até existir meio de cobrança (PSP/gateway) escolhido e sandbox.  
**Pré-requisito operacional:** pacote pré-PIX + WA (confirmação, gerar uso, baixa, régua quando existir).  
Relacionados: `docs/ATLAS_PAY_PRE_PIX_OPERACAO.md`, `docs/ATLAS_PAY_CONFIG_WHATSAPP_AUTOMACAO.md`, `docs/ATLAS_PAY_ESTRATEGIA_CANAIS_E_OFERTA.md` (chat opcional; baixa humana até F5).

---

## Decisão de produto (agora)

| Fazer agora | Deixar para depois (com PSP na mão) |
| --- | --- |
| Este contrato interno (1–2 páginas) | Adapter do provedor, QR, webhook, telas de conciliação |
| Critérios ao escolher PSP | Código de integração |
| Manter baixa manual + PIX estático / WA | Baixa automática por pagamento confirmado |

**Motivo:** sem PSP, detalhe de API/QR/webhook vira chute. A base já existe: `FIN_COBRANCA`, switches WA, log, baixa manual, carência.

---

## Visão-alvo (quando tiver o meio)

1. Fatura `ABERTA` nasce (conexão na confirmação **ou** uso no Gerar).  
2. Sistema pede ao PSP um **PIX de cobrança** daquela fatura (valor + vencimento).  
3. PSP devolve **QR / copia-e-cola + `txid` (ou equivalente)**.  
4. WhatsApp envia esse PIX (mesmos gatilhos de hoje: confirmação / gerar uso / régua / botão manual).  
5. Pagador paga → PSP notifica (**webhook**).  
6. Atlas Pay identifica a fatura pelo vínculo `txid` ↔ `FIN_COBRANCA.ID` → **baixa automática**.  
7. Se `fin_wa_na_baixa_*=S` → recibo/aviso WA (mesmo fluxo de controle atual).

Sem gateway, o sistema **não sabe** que o PIX caiu — por isso a baixa continua humana até a Fase 5.

---

## Contrato interno (independente do PSP)

### Identidade

| Conceito | Regra |
| --- | --- |
| Cobrança Atlas | `FIN_COBRANCA.ID` (já existe) |
| Cobrança no PSP | id externo do provedor (guardar) |
| Conciliação | `txid` (ou campo equivalente do PSP) **único** ligado a uma fatura |
| Valor a cobrar | líquido esperado na emissão (respeitar imutabilidade de `VALOR_CENTAVOS`; ajustes só no modelo já usado na baixa) |

### Estados

| Evento | Efeito em `FIN_COBRANCA` |
| --- | --- |
| PIX dinâmico emitido | Registrar vínculo + status de cobrança PSP (ex.: `AGUARDANDO_PAGAMENTO`) em tabela/colunas de Fase 5 — **sem** mudar `STATUS` da fatura enquanto não pagar |
| Webhook “pago” (confirmado) | `ABERTA` → `PAGA` via serviço de baixa (mesmo caminho auditável da baixa manual: evento + memória) |
| Webhook duplicado | **Idempotente**: segunda entrega não rebaixa / não duplica evento financeiro |
| Webhook “expirado/cancelado” | Só cancela cobrança PSP se fatura ainda `ABERTA` e política permitir; não inventa `PAGA` |
| Baixa manual enquanto aguarda PIX | Continua válida; reconciliar com PSP (cancelar cobrança aberta no provedor se aplicável) |

### Quem recebe o $$$

| Modalidade | Beneficiário | Emissão PIX |
| --- | --- | --- |
| **A · Conexão** | Tenant agenciador | Conta/PSP **desse** tenant (ou subconta) — alinhado à evolução “chave por tenant” |
| **B · Uso / mensalidade** | Atlas (`default`) | Conta/PSP do **`default`** |

WA continua no Switch do tenant que cobra (já é a regra atual).

### Não fazer na Fase 5 (escopo explícito)

- Pix Automático recorrente sem fatura Atlas Pay.  
- Boleto, split complexo, baixa parcial com saldo aberto (salvo desenho futuro).  
- Inventar telefone / destino WhatsApp.  
- Quebrar append-only de eventos financeiros (P0).

---

## Critérios mínimos do provedor

Ao escolher o meio de cobrança, exigir:

1. **PIX cobrança** (QR ou copia-e-cola) com valor e vencimento.  
2. **Identificador estável** (`txid` / id) retornável e presente no webhook.  
3. **Webhook** de pagamento confirmado (e idealmente expiração/cancelamento) com assinatura/validação.  
4. Sandbox + chaves **fora do Git** (`.env`).  
5. Suporte a **dois mundos** (conta Atlas +, se possível, conta/subconta por agenciador) — senão, Fase 5 começa só no `default` (uso) e conexão fica estático até multi-conta.

---

## Encaixe com o que já existe

| Já entregue | Papel na Fase 5 |
| --- | --- |
| `fin_wa_pix_na_confirmacao` | Dispara WA com PIX **dinâmico** em vez do estático |
| `fin_wa_pix_no_gerar_uso` | Idem no Gerar mensalidade (`default`) |
| Régua (quando implementada) | Reenvia o mesmo PIX/txid da fatura, não gera cobrança nova no PSP a cada lembrete (salvo expirado) |
| Baixa manual + `whatsappControle` | Continua; baixa automática chama o **mesmo** núcleo de quitação |
| `FIN_WHATSAPP_LOG` / `FIN_COBRANCA_EVENTO` | Auditoria de envio e de pagamento |
| Chave PIX estática (`fin_pix_*`) | Fallback / transição até 100% dinâmico |

---

## Ordem sugerida quando o PSP existir

1. Desenho fino do adapter (1 PSP) + tabela de vínculo `cobranca_id ↔ txid/psp_id`.  
2. Emitir PIX no criar/gerar fatura (feature flag).  
3. Webhook idempotente → baixa.  
4. Trocar montagem do texto WA para QR/txid dinâmico.  
5. Multi-tenant / subcontas (conexão), se o provedor permitir.

---

## Fora deste registro

Implementação, escolha de marca (Asaas, etc.), credenciais, scripts de banco da F5.

**Lembrete:** código do gateway **só** com meio de cobrança e sandbox definidos.
