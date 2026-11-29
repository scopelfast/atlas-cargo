# Atlas Pay — operação pré-PIX (manual + WhatsApp)

Atualizado em 28/11/2026.

Escopo **antes** da Fase 5 (gateway / Pix automático / webhook).  
Base: `docs/ATLAS_PAY.md`, `docs/ATLAS_PAY_EVOLUCAO_AGENTES.md`, `docs/PLANO_MODULO_FINANCEIRO.md`.

## Objetivo

Fechar o ciclo operacional sem banco automático:

1. Ajustar valor na **baixa manual** (desconto / acréscimo).
2. Enviar **chave PIX estática** da Atlas (ou do beneficiário) via **Switch WhatsApp**.
3. **Avisar** fatura em aberto pelo mesmo canal.
4. Dashboards (**Dash Atlas** / **Meu faturamento**) encontráveis e usáveis.

Pix dinâmico, QR gerado por gateway, webhook e conciliação automática ficam na Fase 5.

---

## 1. Desconto / acréscimo na baixa

### Regra

- `VALOR_CENTAVOS` da cobrança **permanece imutável** (P0).
- Na baixa, o operador informa **desconto** ou **acréscimo** (mutuamente exclusivos; um dos dois > 0, ou ambos 0 = baixa integral).
- `AJUSTE_CENTAVOS` = acréscimo − desconto (sinal: negativo = desconto).
- `VL_LIQUIDADO_CENTAVOS` = `VALOR_CENTAVOS` + `AJUSTE_CENTAVOS` (≥ 0).
- Status continua `PAGA` (quitação completa com ajuste). **Baixa parcial** (deixar saldo aberto) fica fora desta entrega.
- Motivo obrigatório (mín. 3 caracteres); evento `BAIXA_MANUAL` com detalhe contendo original / ajuste / liquidado.
- Reversão / cancelamento após paga zera `AJUSTE_CENTAVOS` e `VL_LIQUIDADO_CENTAVOS`.

### API

`POST /api/financeiro/cobrancas/:id/baixa`

```json
{
  "confirmacao": "BAIXAR",
  "motivo": "Negociação comercial nov/2026",
  "descontoCentavos": 500,
  "acrescimoCentavos": 0
}
```

Ou em reais na UI (`descontoReais` / `acrescimoReais`), convertidos no servidor.

Permissão: `FIN_COBRANCA_BAIXAR` (mesmo da baixa).

### UI

Modal da cobrança: campos Desconto (R$) e Acréscimo (R$), preview do valor liquidado, motivo, botão Baixa.

---

## 2. WhatsApp — chave PIX (manual)

### Configuração (tenant `default`)

Chaves em `CONFIGURACAO`:

| Chave | Uso |
| --- | --- |
| `fin_pix_chave` | Chave PIX (EVP/CPF/CNPJ/e-mail/telefone) |
| `fin_pix_tipo` | `EVP` \| `CPF` \| `CNPJ` \| `EMAIL` \| `TELEFONE` |
| `fin_pix_titular` | Nome exibido na mensagem |
| `fin_pix_cidade` | Opcional (texto) |

Canal: Switch Digital do `default` (mesmo padrão Apoio / recuperação de senha).

### Destino

| Modalidade | Destino |
| --- | --- |
| `USO_PLATAFORMA` | `SAAS_CLIENTE_CONTRATANTE.TELEFONE` (+ DDI) do **pagador** (agenciador) |
| `CONEXAO` | `CADASTROGERAL.NRCELULAR` do motorista (`PAGADOR_CDCADASTRO`) |

Sem telefone válido no cadastro → 422 com código claro; não inventar número.

### Ação

`POST /api/financeiro/cobrancas/:id/whatsapp-pix`  
`confirmacao: "ENVIAR_PIX"`  
Permissão: `FIN_COBRANCA_WHATSAPP` (Operador+).

Texto típico: identificação da fatura, valor (ou liquidado se já pago — só abertas), vencimento, titular, tipo, chave, pedido de comprovante.

Log: `FIN_WHATSAPP_LOG` (append-only; destino mascarado).

---

## 3. WhatsApp — aviso de fatura em aberto

`POST /api/financeiro/cobrancas/:id/whatsapp-aviso`  
`confirmacao: "AVISAR_ABERTA"`  
Mesmo destino e permissão do item 2.

Mensagem sem chave PIX (pode combinar: botão “Avisar” vs “Enviar PIX”).

Régua automática (D+1 / vencido) fica **opcional** numa segunda onda; nesta entrega o disparo é **manual** no detalhe da cobrança.

---

## 4. Dashboards (onde achar)

| Aba | Quem vê | Conteúdo |
| --- | --- | --- |
| **Dash Atlas** | Sessão `default` (Atlas) | KPIs conexão Atlas × clientes, uso SaaS, ranking por agenciador, top motoristas |
| **Meu faturamento** | Todos os tenants | Conexão que o tenant recebe + uso que paga à Atlas + top motoristas |

API: `GET /api/financeiro/dash/atlas`, `GET /api/financeiro/dash/meu`.

Na Visão geral há atalhos para abrir essas abas. Dash Atlas fica logo após Visão geral na barra de abas (só Atlas).

---

## 5. Backlog próximo (ainda pré-gateway)

| Item | Prioridade | Nota |
| --- | --- | --- |
| 2ª via / texto composição da fatura | Alta | Colar no WhatsApp/e-mail |
| Comprovante / ref. PIX na baixa | Alta | Campo livre até webhook |
| Régua automática WhatsApp | Média | Após piloto manual |
| Baixa parcial | Média | Novo status / saldo |
| Painel tenant só-leitura (etapa 3 evolução) | Alta | Contrato + abertas |
| Tabela comercial pacotes (etapa 1) | Negócio | Preencher valores reais |

Fora deste pacote: Asaas/gateway, QR dinâmico, Pix Automático, boleto, split.

---

## 6. Scripts de banco

```text
backend/scripts/financeiro_atlas_pay_pre_pix_operacao_postgres.sql
```

Idempotente: colunas de ajuste/liquidado, catálogo `FIN_COBRANCA_WHATSAPP`, perfis Operador/Gestor/Admin, `FIN_WHATSAPP_LOG`, seeds opcionais de chaves CONFIG (vazias).

Atualizar `script_db_postgres.sql` e dump em `backups/` no mesmo envio do código (regra do repositório).

---

## 7. Ordem de implementação

1. Documentação (este arquivo + ponte no roteiro de agentes).
2. Visibilidade dos dashes.
3. Baixa com desconto/acréscimo (+ SQL).
4. Config PIX + WhatsApp PIX + aviso.
5. Testes smoke + dump.
