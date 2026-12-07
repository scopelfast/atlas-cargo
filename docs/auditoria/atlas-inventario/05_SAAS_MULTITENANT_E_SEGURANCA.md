# 05 — SaaS, multi-tenant e segurança

## Modelo comercial que o código sustenta

Uma instalação, vários tenants, um banco. O tenant `default` é a plataforma: libera acesso, guarda o canal WhatsApp e o registro de recuperação de senha (`README.md`, `pedido-acesso.service.js`, `recuperacao-senha-log.service.js`).

Cada cliente é linha em `SAAS_CLIENTE_CONTRATANTE` (`TENANT_ID` PK, plano, ativo). Módulos: `SAAS_MODULO`, `SAAS_PLANO`, `SAAS_PLANO_MODULO`, `SAAS_TENANT_MODULO`. Pedido de conta: `SAAS_PEDIDO_ACESSO` + página pública.

**Divergência.** `docs/SAAS_MODULOS_LICENCA.md` ainda ensina que a licença mora só em `CONFIGURACAO.SAAS_MODULOS_JSON` e lista cinco chaves (`alertas`, `ranking`, `sos`, `chat`, `mapa_viagem`). O serviço `tenant-entitlements.service.js` diz que a fonte da verdade é o catálogo `SAAS_MODULO`, com JSON como espelho legado. Chave omitida ou linha inexistente continua **habilitada** (comportamento legado). **Risco P2:** documento operacional desliga menos módulos do que o código novo.

Portas de acesso, as duas ao mesmo tempo (fato no README e no menu):

1. Plano / módulos do tenant (`requireTenantModule`, 403 `saas.moduloNaoDisponivel`).
2. Tipo de atividade do usuário (`USUARIOATIVIDADE` → `TIPOATIVIDADE.DSPROGRAMA`) e produto (Base, Torre, Estoque).

Atlas Pay acrescenta uma terceira porta: `FIN_*` em modo STRICT depois do bootstrap.

## De onde vem o tenant

| Caminho | Regra | Arquivo |
| --- | --- | --- |
| API torre | Claim `tenantId` ou `tenant_id` do JWT. Senão `DEFAULT_TENANT_ID` (env, default `default`) | `tenant.middleware.js` |
| Query | Filtro `"TENANT_ID"` escrito pela aplicação | vários services |
| Atlas Pay | Sessão = JWT. Header `X-Atlas-Pay-Tenant` só se a sessão é `default` e o tenant existe | `financeiro-tenant-alvo.js` |
| Socket.io | Token no handshake. Token ausente ou inválido → tenant **default** | `socket-tenant.service.js` |
| Postgres | **Sem** `ENABLE ROW LEVEL SECURITY` / `CREATE POLICY` em `*.sql` | busca vazia |

**Risco P0.** Isolamento é convenção de código. Uma query esquecida, o endpoint `executar-query` (bloqueado só quando `NODE_ENV=production`) ou o socket sem token enxergam outro tenant. O pool usa um usuário de banco com acesso amplo (`DB_USER`). Não há papel de banco por tenant.

**Risco P1.** `socketTenantId` devolve o default quando o segredo falta ou o token é inválido, em vez de recusar a conexão. Salas `torre:all-viagens:{tid}` e `chat-dashboard:{tid}` ficam corretas só depois que o token é válido. `join-viagem` consulta `TENANT_ID` no SQL (`server.js`) — esse caminho específico foi descrito como checado; a entrada sem token não.

## Provisionamento

| Passo | Situação | Evidência |
| --- | --- | --- |
| Empresa pede acesso | IMPLEMENTADO | `/cadastro-empresa.html`, `pedido-acesso.routes.js` |
| Fila aprovar/recusar | IMPLEMENTADO | módulo `gerenciar-tenants-saas` |
| Aviso WhatsApp da empresa e do responsável do `default` | IMPLEMENTADO no serviço | `pedido-acesso.service.js` |
| Nasce tenant + usuário | IMPLEMENTADO | fluxo de liberar |
| Catálogo, plano, override | IMPLEMENTADO | `saas-admin.routes.js` (~25 rotas) |
| Limpeza de teste da operação | IMPLEMENTADO | `limpeza-teste.service.js` — README: não apaga pessoas, veículos, usuários, plano, cidade |
| Excluir tenant inteiro | IMPLEMENTADO no serviço | `excluir-tenant.service.js` |
| Trial com relógio próprio | NÃO VERIFICADO | não há máquina de estado “trial → suspenso” separada do Pay |
| Cobrança da assinatura | PARCIAL | Atlas Pay é a cobrança da plataforma, manual/pré-Pix. Não há Stripe |

Limites na UI de cliente: `newClienteMaxAssentos`, `newClienteMaxSessoes` (`gerenciar-tenants-saas/index.html`). Sessão concorrente da torre: `tenant-concurrent-sessions.service.js`, TTL default 8 h (`TOWER_SESSION_TTL_HOURS`). Teto de cargas, motoristas ou NF: **NÃO VERIFICADO** como bloqueio.

Quem administra a plataforma: usuário do `default` com atividade `gerenciar-tenants-saas` (`saas-admin.middleware.js`). Não é um claim `is_platform_admin` no JWT. **Inferência:** quem copia esse `DSPROGRAMA` para outro tenant ganha a tela se a rota não revalidar o tenant da sessão. A rota de Pay restringe o seletor de agentes à sessão `default`. O equivalente em todas as rotas `saas-admin` **não** foi lido linha a linha. **Risco P1 NÃO VERIFICADO por completo:** elevação se a atividade de plataforma for concedida fora do `default`.

## Autenticação

| Superfície | Mecanismo | Expiração | Observação |
| --- | --- | --- | --- |
| Torre | `POST /api/auth/login` e-mail ou `SGUSUARIO` + senha | JWT `${ttlH}h` (default 8) | Token no JSON. Sem cookie |
| Transporte do token | `Authorization: Bearer`, senão header `x-token`, senão `req.query.token` | — | **P1** vazamento em log, histórico e Referer |
| Sessão torre | `logAcessoId` precisa continuar aberto | — | `verifyTowerSessionNotRevoked` |
| Senha torre | bcrypt se hash `$2a/$2b/$2y$`; senão comparação em **texto puro** | — | **P0** legado |
| Motorista | JWT `tipo: 'motorista'` | 7 dias | `isCurrentToken` em memória — não escala em dois processos |
| Motorista sem senha gravada | Aceita **qualquer** senha no login e na troca | — | `motorista-app.controller.js` por volta das linhas 599–620 e 4233. Comentário diz “modo desenvolvimento”. Não está atrás de `NODE_ENV`. **P0** |
| Recuperação | Código 6 dígitos, 15 min, WhatsApp | — | README: código e senha nova não ficam em `RECUPERACAO_SENHA_LOG` |
| Rate limit | Login e SOS, memória, por IP | janela default 15 min, máx. 40 | Sem limite no restante da API |

## RBAC

Não é uma matriz de permissão atômica (criar viagem ≠ editar frete). É “esta pessoa vê este programa”. Exceções mais finas:

- WMS: liberar validade e liberar divergência de expedição (mencionado no inventário funcional; símbolos de supervisor em `wms-supervisor-auth.js`).
- Pay: 14 códigos em `constants/financeiro-permissoes.js`: `FIN_CONSULTAR`, `FIN_CONSULTAR_RELATORIOS`, `FIN_CONTRATO_CONSULTAR`, `FIN_CONTRATO_CRIAR`, `FIN_CONTRATO_EDITAR`, `FIN_CONTRATO_CANCELAR`, `FIN_CONTRATO_VERSIONAR`, `FIN_COBRANCA_CONSULTAR`, `FIN_COBRANCA_GERAR`, `FIN_COBRANCA_CANCELAR`, `FIN_COBRANCA_BAIXAR`, `FIN_COBRANCA_WHATSAPP`, `FIN_CONFIGURAR`, `FIN_GERENCIAR_PERMISSOES`.

Override de Pay: efeito conceder ou revogar, com `FIN_PERM_AUDIT`.

## Controles HTTP

| Controle | Estado |
| --- | --- |
| Helmet + CSP | Ligado. CSP permite `unsafe-inline` e `unsafe-eval` |
| CORS | `credentials: true`. Produção sem `CORS_ORIGINS` aceita qualquer origem (aviso no `app.js`) |
| CSRF | Ausente. Mitigado em parte porque o token não é cookie. Quem roubar o Bearer no `localStorage` (padrão típico deste front — **NÃO VERIFICADO** o ponto exato de gravação em todos os módulos) não precisa de CSRF |
| SQL injection | Parâmetros na maior parte. Endpoints `executar-query` / `executar-init-sql` / `debug-rotas` existem e só recebem 403 se `NODE_ENV=production` |
| XSS | Front monta HTML em módulos legados. **NÃO VERIFICADO** escaping sistemático |
| Upload | multer em POD, anexos, áudio, XML, planilha. Política de tipo e tamanho **NÃO VERIFICADA** arquivo a arquivo |
| Segredos | `.env` fora do Git (`.env.example` existe). Switch e OpenAI também podem viver em `CONFIGURACAO` (token no banco). **P1** se backup vaza |
| Logs | `console` pode imprimir CPF no aviso de senha vazia do motorista (`CGCCPF` no `console.warn`). **P2** LGPD |
| LGPD | Sem módulo de titular, retenção ou anonimização. Cadastro guarda documento, celular, CNH |

## Riscos

| ID | Sev. | Risco | Evidência |
| --- | --- | --- | --- |
| S1 | P0 | Login de motorista sem senha aceita qualquer senha, em qualquer ambiente | `motorista-app.controller.js` |
| S2 | P0 | Senha de torre ainda comparada em claro se não for hash bcrypt | `auth.controller.js` |
| S3 | P0 | Sem RLS; vazamento = um WHERE esquecido | SQL sem `ROW LEVEL SECURITY` |
| S4 | P1 | JWT em query string | `auth.middleware.js` |
| S5 | P1 | Socket sem token entra no tenant default | `socket-tenant.service.js` |
| S6 | P1 | `JWT_SECRET` curto é trocado por chave de dev e o processo sobe | `server.js` |
| S7 | P1 | SQL ad-hoc liberado fora de production | `security-hardening.middleware.js` |
| S8 | P1 | CORS aberto se a allowlist estiver vazia | `app.js` |
| S9 | P1 | Token/chave de WhatsApp e OpenAI na tabela `CONFIGURACAO` | `whatsapp-switch-digital`, `openai-config` |
| S10 | P2 | Rate limit só em login/SOS e só na memória do processo | middleware |
| S11 | P2 | Dois processos não compartilham “token atual” do motorista | memória |
| S12 | P2 | Documento de licença desatualizado em relação ao catálogo | `SAAS_MODULOS_LICENCA.md` × service |
| S13 | P2 | CPF em log de console | login motorista |
| S14 | P3 | CSP com `unsafe-eval` | helmet em `app.js` |
| S15 | P1 | Quatro routers WMS sem `towerAuthAndTenant` local | ver relatório 04 — confirmar em runtime |

Não foram feitos testes invasivos nem acesso a produção.

## Nota

Multi-tenant de produto: **3**. Segurança para expor na internet sem endurecer S1–S3: **2**.
