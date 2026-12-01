# Atualização produção — Atlas Pay (para o Marin)

**Preferência (a partir de dez/2026):** robô único — ver `docs/ATUALIZACAO_PRODUCAO_ROBO.md`  
(`tools/atualizar-producao.ps1` + agenda 12:00 / 23:59). Este arquivo permanece como **passo a passo manual** de emergência.

**Objetivo:** baixar código do `main`, aplicar banco, reiniciar Node — **sem** restaurar dump em cima do banco vivo.  
**Quem sobe:** Marin. **Não** recria o banco. **Não** mexe no `.env`.

Manual do dia a dia (depois): `docs/ATLAS_PAY_MANUAL_CONFIG_ADMIN_OPERACAO.md`.

---

## Ordem correta (não pule passo)

1. Git pull (`main`)  
2. Scripts SQL (8 arquivos, ordem fixa)  
3. `npm install` no `backend`  
4. Reiniciar o Node  
5. Conferência no browser (Ctrl+F5)

Se qualquer passo falhar → **parar** e mandar a mensagem de erro (não “seguir no escuro”).

---

## 1) Código

No servidor de produção (ajuste o caminho):

```powershell
cd C:\caminho\do\atlas-cargo
git fetch origin
git checkout main
git pull origin main
git log -1 --oneline
```

O `git log -1` deve mostrar um commit recente do Atlas Pay (ex.: `a4a048b` ou posterior).  
Se o pull falhar (conflito / sem rede) → **não** rode SQL.

**Não** copiar `.env` do Git — o `.env` de produção continua o mesmo.

---

## 2) Banco (PostgreSQL) — 8 scripts idempotentes

Rodar **nesta ordem**, no banco `atlas_cargo_prd`.

```powershell
cd C:\caminho\do\atlas-cargo\backend

# Se psql não estiver no PATH, use o caminho completo, ex.:
# $psql = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
# Senão:
$psql = "psql"

$env:PGPASSWORD = "SENHA_DO_POSTGRES"   # senha real do servidor

& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_conexao_dias_vencimento_postgres.sql
& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_decisao_cobranca_postgres.sql
& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_decisao_backfill_postgres.sql
& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_templates_postgres.sql
& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_automacao_controle_postgres.sql
& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_tpl_padroes_seed_postgres.sql
& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_pix_gerar_uso_postgres.sql
& $psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_inad_carencia_postgres.sql
```

Cada comando deve terminar sem erro (`ON_ERROR_STOP=1` aborta no primeiro problema).  
Todos são **idempotentes** (podem rodar de novo).  
O backfill de decisão só preenche log vazio — **não** apaga operação.

**Não** rode `pg_restore` / dump por cima do banco de produção.

---

## 3) Dependências Node + restart

```powershell
cd C:\caminho\do\atlas-cargo\backend
npm install
```

Reiniciar o Node **como vocês já sobem** (PM2 / serviço Windows / `node server.js`).  
Confirmar que a porta de produção responde (ex.: o mesmo host/porta que o dashboard usa).

---

## 4) Conferência rápida (2 minutos)

1. Abrir o sistema → **Ctrl+F5**.  
2. **9.4 Configurações → Atlas Pay:** vencimento, PIX, disparos, textos.  
3. **9.4 → Switch / WhatsApp:** token OK.  
4. **9.7 Atlas Pay → Cobranças** e **Log cobrança** abrem (sem barra horizontal na grid).  
5. **9.7 → Contratos → Histórico:** bolinha verde = vigente / regra ligada; vermelha = desligada.  
6. **4.2 Chat:** conversa de viagem com fatura aberta mostra banner Atlas Pay (só com permissão FIN).  

---

## 5) O que este pacote entrega (resumo)

- Automação WA: PIX na confirmação; PIX no Gerar uso (só `default`); recibo/aviso na baixa; `SKIP_CONFIG` + aviso ao gestor.  
- Carência de bloqueio no contrato (`DIAS_BLOQUEIO_APOS_VENCIMENTO`).  
- Baixa opcional pelo chat da viagem.  
- Telas Atlas Pay ajustadas (grids/modais) + manuais em `docs/`.  

**Ainda não é gateway PIX** (baixa automática ao receber). Contrato futuro: `docs/ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md`.

---

## 6) Depois de estável (opcional)

Configurar no tenant certo os switches S/N e publicar contrato com carência, conforme  
`docs/ATLAS_PAY_MANUAL_CONFIG_ADMIN_OPERACAO.md`.

---

## Contato se travar

Mandar: saída do `git pull` / `git log -1`, saída do `psql` que falhou, e se o Node subiu na porta esperada.
