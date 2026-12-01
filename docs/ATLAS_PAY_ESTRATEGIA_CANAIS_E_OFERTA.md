# Atlas Pay — canais, chat/APP e oferta (política)

**Status:** visão + MVP chat→baixa entregue. Portal embarcador ainda não.  
Manual operacional: `ATLAS_PAY_MANUAL_CONFIG_ADMIN_OPERACAO.md`.  
Não substitui: `ATLAS_PAY_PRE_PIX_OPERACAO.md`, `ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md`, `ATLAS_PAY_CONFIG_WHATSAPP_AUTOMACAO.md`.

---

## Política (não negociar depois)

1. **Núcleo obrigatório:** fatura + baixa em **Atlas Pay (9.7)**. Sempre funciona.  
2. **WhatsApp:** alcance (PIX / aviso / recibo) — switches S/N.  
3. **Chat (4.2) e APP motorista:** **opcionais**. Quem não usa não fica bloqueado.  
4. **Âncora da baixa:** `FIN_COBRANCA.ID`. Viagem = contexto (conexão). Uso/mensalidade ≠ chat de viagem.  
5. **Gateway (Fase 5):** baixa automática quando houver PSP — ver contrato F5. Até lá, baixa é humana.

---

## Dois fluxos (conexão: motorista → agenciador)

| | Sem chat | Com chat (controle máximo) |
| --- | --- | --- |
| Cobrança | WA / botão na fatura | Igual |
| Comprovante | Fora do Atlas ou anexo ad hoc | No chat da **viagem** |
| Baixa | Tela Cobranças | **Mesmo núcleo** de baixa, acionável no chat (**feito**) |
| Segurança | Operador acha a fatura | Fatura já amarrada à viagem/conversa |

Mensalidade (agenciador → Atlas): só `default` / fechamento — **fora** deste fio de chat.

---

## Oferta (quem vende o quê)

| Quem → quem | O que vende | Como Atlas fatura |
| --- | --- | --- |
| **Atlas → agenciador** | Torre + Pay + (opcional) pacote operação assistida (chat/APP/rastreio) | Uso / mensalidade + add-ons |
| **Agenciador → embarcador** | Contratação **e**, se quiser, acompanhamento (status, conversa, comprovantes) | Preço do agenciador; Atlas habilita capacidade |

Atlas não precisa operar o preço do embarcador; precisa **habilitar o serviço agregado** para o tenant revender confiança/controle.

---

## Ordem de entrega (assertiva)

| # | O quê | Quando |
| --- | --- | --- |
| 1 | Manter núcleo Pay + WA (já em curso) | Agora |
| 2 | MVP: no chat da viagem, badge fatura aberta + ação Baixar (some se sem perm/fatura) | **Feito** (opcional; núcleo Pay intacto) |
| 3 | Régua WA | Backlog pré-PIX |
| 4 | Gateway PIX dinâmico → baixa auto | Só com PSP (`ATLAS_PAY_FASE5_…`) |
| 5 | Embarcador ver acompanhamento | Depois do MVP chat; outra fatia comercial |

**Proibido neste momento:** obrigar chat, reescrever Atlas Pay em torno do chat, implementar gateway sem meio de cobrança.

---

## Pitch curto (demo)

> Confirma a carga → manda o PIX → motorista pode responder no chat da viagem → operador confere o comprovante e baixa ali. Sem chat, baixa continua na tela de cobranças. Depois, PIX dinâmico baixa sozinho.

---

## Próxima ação de produto

Item 2 entregue no 4.2 Chat (banner + Baixar via mesma API de baixa).  
Sem permissão FIN_* ou sem fatura aberta → banner não aparece; chat segue igual.
