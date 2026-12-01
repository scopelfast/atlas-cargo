# Atlas Pay — controle de inadimplência (carência + avisos + lista)

Atualizado em 30/11/2026.

**Princípio:** controle é tudo. Bloquear sem tempo e sem aviso não é operação séria de $$$.

## Regra em camadas

```text
ABERTA (não vencida)     → ALERTA (se política ALERTA ou BLOQUEIO)
ABERTA vencida           → ALERTA forte / pré-bloqueio (carência)
ABERTA vencida + atraso ≥ N dias  → BLOQUEIO (só se política = BLOQUEIO)
PAGA / CANCELADA         → liberado
```

| Parâmetro | Onde | Default | Função |
| --- | --- | --- | --- |
| `POLITICA_INADIMPLENCIA` | Contrato | `ALERTA` | Só alertar **ou** chegar a bloquear |
| `DIAS_BLOQUEIO_APOS_VENCIMENTO` | Contrato | `3` | Carência após `DH_VENCIMENTO` antes do 403 |
| Vencimento da fatura | Cobrança | conexão: `fin_conexao_dias_vencimento` | Quando começa a contar atraso |

- `N = 0` → bloqueia assim que estiver vencida (comportamento antigo, agressivo).  
- `N = 3` → 3 dias de atraso com alerta; no 3º dia (ou a partir dele) bloqueia operações novas.  
- Tenant `default` (dívida contra si): **nunca** 403; no máximo alerta.

## Lista de faturas (obrigatório no gate)

Toda avaliação com débito devolve `cobrancas[]`:

- `id`, `valorCentavos`, `dhVencimento`, `diasAtraso`, `modalidade`, `idViagem`, `idConvocacao`

Motivo / toast / 403 deve citar **todas** (ou resumo + “ver Cobranças”), não só a contagem.

## Avisos (motorista · tenant · suporte)

Quando entrar em **pré-bloqueio** ou **bloqueio**:

| Destino | Fonte do número |
| --- | --- |
| Motorista | `CADASTROGERAL.NRCELULAR` (pagador conexão) |
| Tenant | `SAAS_CLIENTE_CONTRATANTE` (9.5) |
| Suporte | `fin_wa_contato_central` ou `whatsapp_destino_suporte` |

- Switch S/N por tipo de aviso (config Atlas Pay).  
- Dedup: no máximo **1 envio/dia** por pagador + tipo (`INAD_PRE` / `INAD_BLOQ`) em `FIN_WHATSAPP_LOG`.  
- Sem token Switch: operação financeira / gate segue; log `SKIP_CONFIG` e gestor informado.

## O que o bloqueio afeta

Somente **operações novas** (já na Fase 4): aceite, publicar convocação, confirmar, campanha.  
Não derruba sessão, mapa, viagem já confirmada.

## UI

**9.7 Atlas Pay → Publicar nova versão** (só Atlas / default):

- Se houver inadimplência: Alertar | Bloquear  
- **Dias após vencimento para bloquear** (visível quando Bloquear)

## Scripts

```text
backend/scripts/financeiro_atlas_pay_inad_carencia_postgres.sql
```
