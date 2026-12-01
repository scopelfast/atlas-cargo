# MVP — Painel “Cobranças em aberto” (torre)

**Objetivo:** ao logar na torre, quem tem fatura em aberto vê um aviso claro (estilo Novidades), com tom neutro e caminho para o Atlas Pay — **sem** linguagem de “inadimplente”, ameaça ou pressão indevida.

**Fora deste MVP:** app motorista, gerar PIX no drawer, bloqueio novo (usa a regra/carência já existente).

---

## 1) Quem vê

| Situação | Comportamento |
|----------|----------------|
| Tenant com ≥ 1 `FIN_COBRANCA.STATUS = ABERTA` **do próprio contexto** (pagador / tenant da sessão) | Mostra painel |
| Usuário **com** permissão `FIN_CONSULTAR` ou `FIN_COBRANCA_CONSULTAR` | Vê valores, vencimentos e lista |
| Usuário **sem** permissão FIN | Só mensagem genérica + “fale com o financeiro” (sem valores) **ou** não mostra o painel (preferência MVP: **não mostra**) |
| Sessão Atlas (`default`) no consolidado | **Não** usa este painel como “você deve”; Atlas continua no Dash Atlas / 9.7 |
| `centavos_abertos = 0` | Não abre, sem badge |

**Escopo da dívida:** cobranças em que o tenant da sessão é o **pagador** (ou `TENANT_ID` da operação, alinhado a `listarCobrancas` / `resumoTenant` já usados no Pay). Não misturar “conexão que eu recebo de motorista” com “uso que eu pago à Atlas” no mesmo tom — no MVP listar **todas ABERTA do tenant**, com coluna **Modalidade** (Conexão / Uso).

---

## 2) Onde puxa (já existe)

| Dado | Fonte |
|------|--------|
| Totais abertos / qtd | `GET /api/financeiro/resumo` → `centavos_abertos`, `abertas`, `abertas_conexao`, `abertas_uso`, … |
| Situação carência / alerta / bloqueio | mesmo `/resumo` → `inadimplencia` + `warning` (`financeiro-inadimplencia.service`) |
| Lista para o drawer | `GET /api/financeiro/cobrancas?status=ABERTA&limit=30` |
| Detalhe / baixa / PIX | continua no módulo **9.7 Atlas Pay** (não reinventar no drawer) |

**Endpoint novo (opcional no MVP+):** `GET /api/financeiro/cobrancas-abertas-resumo` agregando resumo + top N abertas + flags de UI — só se quisermos 1 round-trip; v1 pode ser 2 calls em paralelo no dashboard.

---

## 3) UX (espelho Novidades)

1. **No login / home:** se houver aberto e usuário com perm FIN → abre drawer à direita **uma vez por sessão** (ou até “Entendi”), igual novidades.
2. **Badge** no header (ícone carteira/recibo) com quantidade; **piscar** só se `inadimplencia.fase` ∈ `PRE_BLOQUEIO` \| `BLOQUEADO` ou houver vencida — não bipar em loop agressivo (1–2 bips no login basta).
3. **“Entendi”** → marca visto no `localStorage` por usuário+tenant+hash das IDs abertas (se nascer fatura nova, reabre).
4. CTA principal: **Abrir Atlas Pay → Cobranças** (já filtrado `ABERTA` se der).
5. CTA secundário: fechar. **Não** há “quitar aqui” no MVP.

Visual: mesmo padrão Pay (cards, tipografia, dark).

---

## 4) Copy (cuidado jurídico / tom)

**Título do drawer**  
`Cobranças em aberto`

**Subtítulo**  
`Há cobranças registradas no Atlas Pay que ainda não foram baixadas.`

**Evitar:** inadimplente, calote, “pague agora ou será bloqueado”, ameaça, juros inventados.

**Se só aberto e dentro da carência**  
`Nenhuma ação urgente: há cobrança(s) em aberto. Consulte vencimentos no Atlas Pay.`

**Se houver vencida / PRE_BLOQUEIO**  
`Existem cobranças com vencimento ultrapassado. Regularize pelo Atlas Pay para evitar restrição de uso conforme o contrato.`

**Se BLOQUEADO (só informação; bloqueio já é servidor)**  
`O uso de algumas funções pode estar restrito até a regularização das cobranças em aberto, conforme as regras do contrato.`

**Rodapé fixo**  
`Este aviso é informativo. Detalhes, valores e baixa constam no Atlas Pay. Em dúvida, fale com o responsável financeiro da sua empresa.`

**Lista (colunas):** Modalidade · Ref. (viagem/convocação se houver) · Vencimento · Valor · Situação (`Em aberto` / `Vencida` se `DH_VENCIMENTO < hoje`).

**Situação na UI:** nunca label “Inadimplente”; usar `Em aberto` / `Vencida`.

---

## 5) Regras de negócio (MVP)

1. Fonte de verdade = `FIN_COBRANCA` com `STATUS = 'ABERTA'`.
2. Bloqueio operacional **não muda** neste MVP — só comunica o que `avaliarPagador` / carência já fazem.
3. Fail-open da inadimplência: se `/resumo` vier sem `inadimplencia`, ainda assim mostrar lista se `abertas > 0`.
4. Tenant `default`: painel só para cobranças relevantes do contexto atual; não assustar operador Atlas com consolidado de clientes.
5. Sem perm FIN: não expor valores (MVP: painel omitido).
6. Log opcional (fase 2): gravar “usuário X viu aviso em T” — não no MVP.

---

## 6) Critérios de aceite

- [x] Login com fatura ABERTA + perm FIN → drawer abre com total e lista.
- [x] “Entendi” → não reabre na mesma sessão; reabre se surgir nova ABERTA.
- [x] Sem ABERTA → sem drawer / badge.
- [x] CTA leva ao Atlas Pay (aba Cobranças).
- [x] Copy sem termos pejorativos; dark mode ok.
- [x] Motorista/app **inalterados**.

**Implementado em:** dashboard (ícone carteira + drawer) + deep-link `atlas-pay` (`atlasPayTab` / `atlasPayStatus`).

---

## 7) Ordem de implementação sugerida

1. Hook no `dashboard.js` (paralelo às novidades): fetch `/resumo` + `/cobrancas?status=ABERTA`.
2. Drawer + badge + localStorage de “visto”.
3. Deep-link Pay `loadModuleContent('atlas-pay', { tab: 'cobrancas', status: 'ABERTA' })` (ajustar Pay se a aba ainda não aceitar param).
4. Polish copy por `inadimplencia.fase`.
5. (Depois) motorista: só mensagem de oferta indisponível — doc separado.

---

## 8) Relação com Novidades

| | Novidades | Cobranças em aberto |
|--|-----------|---------------------|
| Gatilho | Item novo publicado | `STATUS=ABERTA` |
| Admin | 9.8 Gerenciar Novidades | 9.7 Atlas Pay |
| OK | “já li o aviso de produto” | “vi que há cobrança; vou tratar no Pay” |
| Some sozinho? | Não (histórico) | Some quando baixar/cancelar no Pay |
