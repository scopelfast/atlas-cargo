# Atlas Pay — Manual: configurar, administrar e operar

Manual único do dia a dia. Detalhes técnicos e backlog ficam nos docs citados no final — **não reescrevê-los aqui**.

Atualizado: 30/11/2026.

---

## 1. O que é (dois mundos)

| | **A · Conexão** | **B · Uso / mensalidade** |
| --- | --- | --- |
| Quem paga | Motorista | Agenciador (tenant) |
| Quem recebe | Agenciador (tenant da viagem) | Atlas (`default`) |
| Quando nasce a fatura | Confirmação do motorista na carga | Fechamento: Calcular → Aprovar → **Gerar** (só Atlas) |
| Onde opera | Tenant do agenciador | Sessão **default** |
| Chat da viagem | Opcional (baixa assistida) | Não se aplica |

**Núcleo sempre válido:** fatura + baixa em **9.7 Atlas Pay**. WhatsApp e chat são canais — não substituem a tela.

---

## 2. Configurar (uma vez por tenant)

### 2.1 Separação de telas

| Onde | Configura |
| --- | --- |
| **9.4 Configurações → Switch / WhatsApp** | Só o **canal**: token Switch, endpoint, teste de envio |
| **9.4 Configurações → Atlas Pay** | $$$ e textos: vencimento, chave PIX, disparos S/N, templates |
| **9.7 Atlas Pay → Contratos** | Quanto cobra (fixo / % / componentes) e se a regra está **ligada** |
| **9.5 Tenants (SaaS)** | Telefone do cliente (aviso baixa / PIX mensalidade) |

Entre no **tenant certo** antes de salvar. Conexão = config do agenciador. Mensalidade = config do `default`.

### 2.2 Checklist Atlas Pay (aba Configurações)

1. **Vencimento da conexão** — dias após criar a fatura (`0` = mesmo dia).  
2. **Chave PIX** — hoje gravada no `default` (estática; gateway depois).  
3. **Disparos automáticos (card 3)**  
   - **A · Conexão:** PIX ao motorista na confirmação da carga.  
   - **B · Uso / mensalidade** (só `default`): PIX ao agenciador ao **Gerar** cobrança de uso.  
   - **Baixa:** recibo ao pagador e/ou aviso ao beneficiário.  
   - Desmarcado = **não envia WA**, mas fatura/baixa **gravam**; gestor é avisado (`SKIP_CONFIG`).  
4. **Textos (card 4)** — modelos + variáveis (`{{id}}`, `{{valor}}`, viagem, etc.). Contato da central.  
5. **Switch** com token neste tenant — senão WA não sai.

### 2.3 Contrato (9.7)

- Componente de **conexão** ligado (S) no tenant que cobra o motorista.  
- Componente de **uso** só a Atlas edita / publica no fluxo de mensalidade.  
- **Política de inadimplência** + dias de carência: publicar **nova versão** do contrato para valer.

### 2.4 Permissões

Quem baixa (tela ou chat) precisa de permissão financeira de baixa (`FIN_COBRANCA_BAIXAR` / equivalentes do catálogo).  
Sem permissão: chat **não mostra** o banner Atlas Pay; tela Cobranças bloqueia a ação.

---

## 3. Administrar (Atlas e gestor do tenant)

### 3.1 Papéis

| Papel | Faz |
| --- | --- |
| **Atlas (`default`)** | Fecha uso, gera mensalidade, baixa o que o agenciador deve à Atlas, opera seletor de agentes no 9.7 |
| **Agenciador** | Cobrança de conexão, baixa o que o motorista deve a ele, chat da viagem, WA do próprio tenant |
| **Operador com FIN_*** | Consulta / baixa / WhatsApp conforme permissão |

### 3.2 Onde olhar controle

| Tela / trilha | Para quê |
| --- | --- |
| **9.7 → Cobranças** | Lista, filtros, quem → quem, pagador com nome, baixa, PIX/aviso manuais |
| **9.7 → Log cobrança** | GEROU / NAO_GEROU / ERRO na confirmação |
| **FIN_WHATSAPP_LOG** (via eventos / API) | Envio, `SKIP_CONFIG`, PIX_CONFIRMACAO, PIX_GERAR_USO, BAIXA_* |
| **9.7 → Fechamento de uso** | Prévia → aprovar → gerar (só Atlas) |
| **Inadimplência** | Carência + avisos + bloqueio conforme contrato |

### 3.3 Regras de ouro

- Não inventar telefone: sem número válido → log de falha/skip, não dispara.  
- Baixa **humana** até existir gateway (Fase 5).  
- Chat e APP são **opcionais**: quem não usa continua em Cobranças + WhatsApp.  
- Âncora da baixa = **ID da fatura** (`FIN_COBRANCA`). Viagem = contexto.

---

## 4. Operar — conexão (motorista → agenciador)

### 4.1 Dia a dia (caminho mínimo)

1. Contrato e disparos já configurados no tenant.  
2. Confirmar motorista na carga → sistema tenta gerar fatura.  
3. Se **PIX na confirmação = S** e Switch OK → WhatsApp com chave ao motorista.  
4. Motorista paga (PIX estático hoje).  
5. **Baixa** (escolha um):  
   - **9.7 Cobranças** → abrir fatura → Baixar, **ou**  
   - **4.2 Chat** da viagem → banner amarelo com `#fatura` → conferir comprovante → **Baixar**.  
6. Se recibo WA na baixa = S → mensagem automática; senão toast de controle.

### 4.2 Se o motorista / agenciador não usa chat

Nada muda: opere só em **Cobranças** + WhatsApp. O banner do chat simplesmente não entra no fluxo.

### 4.3 Baixa pelo chat (MVP)

- Aparece só com fatura **CONEXAO** **ABERTA** daquela viagem **e** permissão financeira.  
- Confirmação obrigatória antes de baixar.  
- Mesma API da baixa do 9.7 (motivo: “Baixa pelo chat da viagem”).  
- Após baixar, o banner some / atualiza.

### 4.4 Homologar viagem nova

Checklist passo a passo: `docs/ATLAS_PAY_CONTROLE_E_TESTE_E2E.md`.

---

## 5. Operar — uso / mensalidade (agenciador → Atlas)

1. Login **default**.  
2. 9.7 → Fechamento de uso do tenant → Calcular → Aprovar → **Gerar**.  
3. Se **PIX no Gerar uso = S** (card 3, bloco azul) → WhatsApp ao telefone do tenant (9.5).  
4. Baixa **só a Atlas** na tela de Cobranças (modalidade uso).  
5. Chat de viagem **não** participa deste fluxo.

---

## 6. Inadimplência (resumo operacional)

- Contrato com política de bloqueio + **dias de carência** após vencimento.  
- Publicar versão nova do contrato.  
- Sistema lista faturas em aberto; avisa motorista / tenant / suporte conforme fase; bloqueia só depois da carência.  
- Detalhe: `docs/ATLAS_PAY_INADIMPLENCIA_CONTROLE.md`.

---

## 7. O que ainda não é automático

| Item | Situação |
| --- | --- |
| Régua (lembrete diário WA) | Backlog |
| PIX dinâmico + baixa ao receber | Fase 5 — precisa PSP (`ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md`) |
| Chave PIX por tenant (conexão) | Backlog (hoje chave no `default`) |
| Portal do embarcador | Futuro comercial |

---

## 8. Atalhos de tela

| Objetivo | Caminho |
| --- | --- |
| Token WhatsApp | 9.4 → Switch / WhatsApp |
| Ligar PIX automático / textos | 9.4 → Atlas Pay |
| Ver / baixar faturas | 9.7 → Cobranças |
| Baixar com comprovante na viagem | 4.2 Chat → conversa da viagem |
| Mensalidade | 9.7 → Fechamento (default) |
| Telefone do agenciador | 9.5 Clientes |

---

## 9. Docs relacionados (não duplicar)

| Doc | Conteúdo |
| --- | --- |
| `ATLAS_PAY_PRE_PIX_OPERACAO.md` | Regras pré-gateway, parâmetros |
| `ATLAS_PAY_CONFIG_WHATSAPP_AUTOMACAO.md` | Chaves `fin_wa_*` |
| `ATLAS_PAY_CONTROLE_E_TESTE_E2E.md` | Checklist viagem nova |
| `ATLAS_PAY_ESTRATEGIA_CANAIS_E_OFERTA.md` | Política chat opcional + oferta |
| `ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md` | Contrato futuro PIX dinâmico |
| `ATLAS_PAY_INADIMPLENCIA_CONTROLE.md` | Carência e bloqueio |
