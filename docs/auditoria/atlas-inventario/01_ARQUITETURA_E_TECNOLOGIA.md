# 01 — Arquitetura e tecnologia

**Tipo:** fato, salvo onde marcado inferência.  
**Data:** 02/12/2026.

## 1. Stack

| Camada | Tecnologia | Versão no repositório | Evidência |
| --- | --- | --- | --- |
| Runtime | Node.js | Dockerfile `20-alpine`; doc de instalação cita LTS 18+ | `backend/Dockerfile`, `README.md` |
| `engines` no package.json | — | **Ausente** | `backend/package.json` |
| HTTP | Express | `^4.21.1` | `backend/package.json` |
| Banco | PostgreSQL via `pg` | `^8.13.1`; doc pede PG 14+ (16 ou 18) | `package.json`, `README.md`, `backend/config/db.js` |
| ORM | Não há Prisma/Sequelize/TypeORM | — | SQL cru + wrapper estilo SQL Server |
| Auth | jsonwebtoken + bcrypt | `^9.0.2` / `^5.1.1` | `package.json`, `auth.controller.js` |
| Tempo real | socket.io | `^4.8.1` | só `server.js` (não no `server-https.js`) |
| HTTP security | helmet, cors, compression | `^8.0.0` / `^2.8.5` / `^1.8.1` | `app.js` |
| XML NF-e | fast-xml-parser | `^4.5.6` | WMS |
| Planilha | xlsx | `^0.18.5` | import cadastro / inventário |
| Upload | multer | `^2.1.1` | anexos, áudio, POD |
| E-mail | nodemailer | `^6.10.1` | `mailout-smtp.service.js` |
| IA | openai | `^6.27.0` | transcrição Whisper |
| HTTP cliente | axios | `^1.13.2` | chamadas externas |
| Front | HTML + JS + CSS estáticos | sem React/Vue/Angular no `package.json` | `backend/public/` |
| UI admin | AdminLTE (CSS) | arquivo `dashboard-adminlte.css` | casca do painel |
| Test runner | nenhum | devDependency só `nodemon ^3.1.10` | `package.json` |
| Nome npm | `sysscopel-backend` | versão **1.4.0** | `package.json` |

**Fato.** Há compatibilidade com SQL Server no histórico: `script_db.sql` na raiz e `convertSqlToPg` / `mssql-compat.js`. O caminho vivo documentado no README é PostgreSQL.

**Inferência.** A base nasceu em SQL Server e foi portada. Por isso os identificadores vão entre aspas (`"TENANT_ID"`) e o código ainda escreve `@param` e `[dbo]`.

## 2. Arquitetura

Monólito modular no mesmo processo Node:

- API REST em Express.
- Arquivos estáticos do painel e do PWA do motorista.
- Jobs no `listen` do `server.js` (alertas, vencimento WMS, ledger de expedição, reputação).
- WebSocket da torre no mesmo processo.

Não há barramento, fila externa (Redis/Rabbit) nem serviços separados de WMS e TMS. Cache de licença é em memória (~60 s) em `tenant-entitlements.service.js`. Rate limit de login é `Map` em memória (`security-hardening.middleware.js`) — em mais de um processo o limite não é global.

```mermaid
flowchart TB
  subgraph clientes
    Torre[Painel HTML dashboard.html]
    Mot[PWA /motorista]
    Pub[Links públicos convocação e cadastro]
  end
  subgraph processo [Processo Node]
    App[app.js]
    Sock[Socket.io]
    Jobs[Jobs in-process]
  end
  PG[(PostgreSQL um schema public)]
  Ext[Switch Digital ViaCEP BrasilAPI OSRM OpenAI SMTP]
  Torre --> App
  Mot --> App
  Pub --> App
  Torre --> Sock
  Mot --> Sock
  App --> PG
  Sock --> PG
  Jobs --> PG
  App --> Ext
```

Prefixos HTTP: rotas montadas em `/api` e espelhadas em `/cargas/api` (`backend/app.js`). Fallback `GET *` entrega `index.html`, exceto `/api`.

**Inconsistência de porta (fato).** App usa `PORT` ou **3001**. Dockerfile `EXPOSE 3000`. `docker-compose.yml` publica `8083:3000` sem fixar `PORT=3000`. **Risco operacional P2:** o compose pode publicar uma porta em que o processo não escuta.

## 3. Pastas e responsabilidade

| Caminho | Responsabilidade |
| --- | --- |
| `backend/app.js` | Composição HTTP, CORS, helmet, montagem de rotas |
| `backend/server.js` | HTTP + Socket.io + jobs |
| `backend/server-https.js` | HTTPS com PEM local; sem Socket.io |
| `backend/routes/` | Contrato HTTP |
| `backend/controllers/` | Orquestração; vários arquivos muito grandes |
| `backend/services/` | Regras (WMS, financeiro, WhatsApp, mapas) |
| `backend/middleware/` | Auth, tenant, módulo SaaS, hardening, Atlas Pay |
| `backend/models/` | Fino (ex.: usuário) |
| `backend/config/db.js` | Pool `pg` e tradução de SQL |
| `backend/public/` | UI torre, módulos, motorista, CSS |
| `backend/scripts/` | SQL incremental, jobs one-shot, testes manuais |
| `backend/jobs/` | Alertas de viagem e afins |
| `script_db_postgres.sql` | Schema base (79 `CREATE TABLE`) |
| `docs/` | Mistura de manual, plano, ata de piloto e venda |
| `tools/` | Robô PowerShell de atualização de produção |
| `backups/` | Dumps e instrução de restore — **não lidos** |

## 4. Padrões de código

1. Rota → middleware `towerAuthAndTenant` (`requireAuth` + `attachTenantContext`) na maior parte das APIs de torre.
2. `organization` do produto é `TENANT_ID` (varchar 64), default `'default'`.
3. SQL parametrizado via `.input().query()`, não concatenação como regra — **não auditado em 100% das queries**.
4. Permissão de menu: `TIPOATIVIDADE.DSPROGRAMA` ligado a `USUARIOATIVIDADE`, filtrado ainda pela licença do tenant.
5. Atlas Pay tem um segundo RBAC (`FIN_*`) além do menu.
6. Idempotência explícita aparece no ledger WMS (`WMS_MOVIMENTO_ESTOQUE.IDEMPOTENCY_KEY`). Não é padrão de toda a API.
7. Logs: `console.*`. Sem Winston, Pino ou Sentry no `package.json`.
8. Idioma do código e da UI: português. Há plano de espanhol (`PENDENCIAS_I18N_WEB_E_APP.md`) — cobertura **NÃO VERIFICADA** tela a tela.

## 5. Como sobe, build e deploy

| Ambiente | Como a documentação descreve | Evidência |
| --- | --- | --- |
| Local | Node + `backend/.env` + PostgreSQL; `npm start` / `nodemon` | `README.md`, scripts `start`/`dev` |
| HTTPS local | `npm run https` | `server-https.js` |
| Docker | Compose mínimo, **sem** Postgres no compose | `backend/docker-compose.yml` |
| Outro servidor | `INSTALACAO_OUTRO_SERVIDOR.md` + restore de dump | README |
| Produção | `tools/atualizar-producao.ps1`: git pull, SQL do manifest, npm, restart. Agendamento em `agendar-atualizacao-producao.ps1` | tools + `docs/ATUALIZACAO_PRODUCAO_ROBO.md` |
| CI | **Não existe** `.github/workflows` | glob |
| Rollback | Não há pipeline. Restore é `pg_restore` / scripts `restaurar-backup-db.*` | `backups/README_RESTORE.md` |

**Fato.** `docs/ATLAS_PAY.md` (26/11/2026) diz produção externa do Pay **não autorizada**. Ao mesmo tempo existem docs e script de atualização de produção (Marin, robô 12h/23:59). **NÃO VERIFICADO** qual revisão está em qual servidor.

Variáveis obrigatórias no boot (`server.js`, nomes apenas): `DB_SERVER`, `DB_DATABASE`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`. Se `JWT_SECRET` tem menos de 32 caracteres, o processo **substitui por chave de desenvolvimento** e segue. **Risco P1** se um ambiente de produção subir com segredo curto.

## 6. Dependências

Não foi executado `npm audit` (exigiria ambiente e pode tocar `node_modules`). Leitura do manifesto:

| Pacote | Observação |
| --- | --- |
| `xlsx@0.18.5` | Pacote SheetJS community com histórico público de CVEs e sem correção no branch community. **Risco P2** em import de planilha não confiável. Não revalidado com advisory ao vivo. |
| `express` 4, `jsonwebtoken` 9, `bcrypt` 5, `multer` 2 | Linha atual, sem pin exato de patch (caret). |
| Duplicidade | Dois stacks de SQL (nomes SQL Server no código + Postgres). Dois jeitos de licença SaaS (JSON legado e tabelas `SAAS_*`) — ver relatório 05. |
| Obsoleto | `blockExecutarInitSqlInProduction` marcado deprecated no middleware, ainda exportado. |

**NÃO VERIFICADO:** árvore transitiva e CVEs atuais (audit não rodou).

## 7. Git (somente leitura)

| Item | Estado medido |
| --- | --- |
| Branch | `main` tracking `origin/main` |
| SHA curto | `4c74c5a` |
| Ahead/behind | nenhum no status curto |
| Arquivos rastreados | limpos |
| Untracked | `backend/scripts/_homolog_*`, `_p0_*`, dumps/txt em `backups/` |

Commits recentes citados pela inspeção: novidades no painel, UI Atlas Pay, robô de produção, constraints de WhatsApp. Mensagens completas **não** foram copiadas para este relatório.

Remotos citados em documentação: `github.com/scopelfast/atlas-cargo` e menção a `Scopel2022/atlas-cargo`. `git remote -v` **NÃO VERIFICADO** nesta redação (a inspeção de arquitetura não gravou a saída do remote).

## 8. Convenções que um integrador precisa respeitar

- Tenant vem do JWT (`tenantId` ou `tenant_id`), nunca do body como fonte de confiança — esse é o desenho de `attachTenantContext`. Exceção consciente: header `X-Atlas-Pay-Tenant` só com sessão do tenant `default` (`financeiro-tenant-alvo.js`).
- Datas de fechamento Atlas Pay usam fuso de São Paulo (`financeiro-fuso-sp.js`).
- Confirmação destrutiva de Pay exige string (`BAIXAR`, `CANCELAR`, `APROVAR`, `GERAR_COBRANCA`).
- Menu numérico (1.0, 3.0, 5.2, 9.5, 9.7) é código de programa (`DSPROGRAMA`), não permissão de banco.
