# Atualização produção — Atlas Pay (para o Marin)

**Objetivo:** subir o que já está no `main` sem restaurar dump por cima do banco vivo.  
**Quem sobe:** Marin. **Não precisa** recriar o banco.

Manual do dia a dia (depois): `docs/ATLAS_PAY_MANUAL_CONFIG_ADMIN_OPERACAO.md`.

---

## 1) Código

No servidor de produção (pasta do projeto):

```powershell
cd C:\caminho\do\atlas-cargo
git fetch origin
git checkout main
git pull origin main
cd backend
npm install
```

Reiniciar o Node (PM2 / serviço / como vocês já sobem o `server.js`).

**Não** copiar `.env` do Git — o `.env` de produção continua o mesmo.

---

## 2) Banco (PostgreSQL) — scripts idempotentes

Rodar **nesta ordem**, no banco `atlas_cargo_prd` (ajuste host/usuário se preciso):

```powershell
cd C:\caminho\do\atlas-cargo\backend

# Se psql não estiver no PATH, use o caminho completo do PostgreSQL, ex.:
# & "C:\Program Files\PostgreSQL\16\bin\psql.exe" ...

$env:PGPASSWORD = "SENHA_DO_POSTGRES"   # ou autenticação que já usam

psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_conexao_dias_vencimento_postgres.sql
psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_decisao_cobranca_postgres.sql
psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_decisao_backfill_postgres.sql
psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_templates_postgres.sql
psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_automacao_controle_postgres.sql
psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_tpl_padroes_seed_postgres.sql
psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_wa_pix_gerar_uso_postgres.sql
psql -h localhost -U postgres -d atlas_cargo_prd -v ON_ERROR_STOP=1 -f scripts/financeiro_atlas_pay_inad_carencia_postgres.sql
```

Todos são **idempotentes** (podem rodar de novo).  
O backfill de decisão só preenche log vazio a partir de eventos já existentes — não apaga operação.

---

## 3) Conferência rápida (2 minutos)

1. Abrir o sistema → **Ctrl+F5**.  
2. **9.4 Configurações → Atlas Pay:** vencimento, PIX, disparos, textos.  
3. **9.4 → Switch / WhatsApp:** token OK.  
4. **9.7 Atlas Pay → Cobranças** e **Log cobrança** abrem.  
5. **4.2 Chat:** conversa de viagem com fatura aberta mostra banner Atlas Pay (só com permissão FIN).  

Se algo falhar no `psql`, copiar a mensagem de erro e parar — não “seguir no escuro”.

---

## 4) O que este pacote entrega (resumo)

- Automação WA: PIX na confirmação; PIX no Gerar uso (só `default`); recibo/aviso na baixa; `SKIP_CONFIG` + aviso ao gestor.  
- Carência de bloqueio no contrato (`DIAS_BLOQUEIO_APOS_VENCIMENTO`).  
- Baixa opcional pelo chat da viagem.  
- Telas Atlas Pay mais legíveis + manuais em `docs/`.  

**Ainda não é gateway PIX** (baixa automática ao receber). Contrato futuro: `docs/ATLAS_PAY_FASE5_GATEWAY_PIX_CONTRATO.md`.

---

## 5) Depois de estável (opcional)

Configurar no tenant certo os switches S/N e publicar contrato com carência, conforme  
`docs/ATLAS_PAY_MANUAL_CONFIG_ADMIN_OPERACAO.md`.

---

## Contato se travar

Mandar: saída do `git pull`, saída do `psql` que falhou, e se o Node subiu na porta esperada.
