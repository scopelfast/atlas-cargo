# Atlas Pay — controle $$$ e teste E2E (viagem nova)

Atualizado em 30/11/2026.

## Transparência sobre testes

| Camada | Status | Quem valida |
| --- | --- | --- |
| API / serviços (fases 1–2, permissões, inadimplência…) | Scripts em `backend/scripts/test_atlas_pay_*.js` | Engenharia — **não** cobrem PIX automático na confirmação nem WA na baixa (código novo) |
| UI Configurações (aba Atlas Pay separada do Switch) | Entregue | Você (Ctrl+F5) |
| Fluxo completo viagem → cobrança → WhatsApp → baixa | **Homologação manual obrigatória** | Você + engenharia acompanhando |

**Não inventamos “passou E2E”.** Viagem nova com $$$ real/HML = você executa o checklist abaixo. Sem isso, não há garantia de fluxo sem erro de ponta a ponta.

---

## Onde configura (separação clara)

| Aba | O quê |
| --- | --- |
| **Switch / WhatsApp** | Só o **canal**: token, endpoint, fila, teste de envio |
| **Atlas Pay** | Regras $$$: vencimento, PIX, disparos S/N, textos |
| **9.7 Atlas Pay → Contratos** | Quanto cobra (fixo / % / componentes) e se a regra está ligada |

---

## Mapa quem paga / quem recebe

| Modalidade | Pagador | Beneficiário | Config |
| --- | --- | --- | --- |
| A · Conexão | Motorista | Agenciador (tenant da viagem) | Tenant do agenciador + contrato |
| B · Uso | Agenciador | Atlas (`default`) | Só `default` + fechamento |

Trilhas: `FIN_COBRANCA` + eventos · `FIN_COBRANCA_DECISAO` · `FIN_WHATSAPP_LOG`.

---

## Checklist — viagem nova (conexão)

Faça **nesta ordem**. Anote IDs (viagem, convocação, cobrança).

### Antes

1. [ ] Tenant certo no seletor (quem opera a oferta).  
2. [ ] **Contratos**: componente de conexão **ligado (S)** com valor conhecido.  
3. [ ] **Configurações → Atlas Pay**: vencimento, chave PIX, marcar só o que quer testar (ex.: PIX na confirmação = S).  
4. [ ] **Switch / WhatsApp**: token OK neste tenant.  
5. [ ] Motorista com celular válido no cadastro.  
6. [ ] Se for testar aviso ao tenant na baixa: telefone em **9.5 Clientes**.

### Fluxo

7. [ ] Criar viagem com frete (`VLFRETE`) conhecido.  
8. [ ] Disparar / aceitar / **confirmar** motorista.  
9. [ ] Esperado: WhatsApp “selecionado” (canal convocação).  
10. [ ] Esperado: fatura **ABERTA** em Atlas Pay → Cobranças; valor bate com contrato × frete.  
11. [ ] **Log cobrança**: linha **GEROU** com id da cobrança.  
12. [ ] Se PIX na confirmação = S + Switch OK: WhatsApp PIX + log `PIX_CONFIRMACAO`.  
13. [ ] Se PIX na confirmação = N: log `SKIP_CONFIG` (não envia; cobrança existe).  
14. [ ] Baixa manual com motivo.  
15. [ ] Se disparos de baixa = N: toast avisando gestor + `SKIP_CONFIG`; status **PAGA**.  
16. [ ] Se disparos = S: WA pagador/tenant + log `BAIXA_*`.  
17. [ ] Evento `BAIXA_MANUAL` na fatura.

### Se algo falhar

- Cobrança não gerou → Log cobrança (NAO_GEROU/ERRO) + contrato/regra.  
- Sem WhatsApp → Switch token? Celular? Disparo marcado?  
- Valor errado → Contratos / VLFRETE.  
- **Baixa sempre deve gravar** mesmo sem WA.

---

## Ainda não no controle completo (backlog $$$)

- Régua diária de cobrança em aberto.  
- Vencimento de **uso** parametrizado (`fin_uso_dias_vencimento`).  
- Chave PIX **por tenant** (hoje centralizada no default).  
- PIX automático no **gerar uso**.  
- Gateway / QR dinâmico (Fase 5).

Até isso entrar, o controle é: tela + log + baixa manual + switches S/N.
