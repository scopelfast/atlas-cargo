# 07 — Integrações e APIs

Critério: **implementada** = código chama o sistema; **configurada** = há variável ou chave em `CONFIGURACAO`; **ativa** = depende do ambiente (não medido); **testada** = só se há suíte. Nesta auditoria nenhuma integração externa foi chamada.

## Integrações externas

| Integração | Fornecedor | Direção | Finalidade | Onde | Autenticação (nome, sem valor) | Falha | Situação |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WhatsApp operacional | Switch Digital | Saída HTTP e webhook de retorno | Convocação, campanha, senha, pedido de acesso, apoio, aviso Pay, alerta | `whatsapp-switch-digital.service.js`, `financeiro-whatsapp.service.js`, `apoio-whatsapp.service.js`, `alert-notification-service.js` | Chaves em `CONFIGURACAO`: `switch_digital_token`, `switch_digital_endpoint`, `switch_digital_user_id`, `switch_digital_queue_id`. Env `TELEFONE_SUPORTE` | Um `fetch`, sem retry. Campanha tem coluna `RETRY_MAX` | IMPLEMENTADA. Teste real do provedor **NÃO VERIFICADO**. Log em `LOG_ENVIO_WHATSAPP` e `LOGSWEBHOOKMETA` |
| Webhook Switch / Meta | Switch | Entrada | Atualizar envio da convocação | `POST /api/viagens/webhook/switch-digital`, `POST /api/webhook-meta-callback` | **NÃO VERIFICADO** se o webhook valida HMAC ou só um segredo de caminho | — | IMPLEMENTADA a rota. Robustez do autenticador **NÃO VERIFICADA** linha a linha |
| CNPJ | BrasilAPI | Saída | Preencher razão e endereço | `consulta-publica.service.js` | Nenhuma chave | Trata 403/429; sem retry em loop | IMPLEMENTADA |
| CEP | BrasilAPI e, se falhar, ViaCEP | Saída | Endereço | mesmo serviço | Nenhuma | Fallback, sem retry | IMPLEMENTADA |
| Receita Federal / SERPRO | — | — | — | — | — | — | NÃO IMPLEMENTADO (não é consulta oficial) |
| Roteirização | OSRM | Saída | Distância e geometria | `mapa-rota-fetch.service.js` | `CONFIGURACAO.router_server`. Default público citado no CSP | `Promise.any` entre mirrors | IMPLEMENTADA |
| Geocodificação | Nominatim | Saída | Endereço → coordenada | config + serviço de mapa | `nominatim_server` | idem | IMPLEMENTADA |
| Google Maps / Mapbox | — | — | Link no chat, sem API key de mapa no backend | `public/modulos/chat/js/script.js` | — | — | SOMENTE LINK |
| Telemetria (Sascar, Omnilink, Samsara etc.) | — | — | — | — | — | — | NÃO IMPLEMENTADO. GPS é o do aparelho |
| SEFAZ / CT-e / MDF-e / NFS-e | — | — | NF-e entra como **arquivo XML** já emitido | `wms-nfe-xml-parse.service.js` | — | — | PARCIAL: parse local. Sem autorização, cancelamento ou DFe |
| ANTT / RNTRC / CIOT / vale-pedágio | — | — | Texto de ajuda na tela de tipo de equipamento | — | — | — | NÃO IMPLEMENTADO |
| E-mail | SMTP genérico | Saída | Job de vencimento WMS | `mailout-smtp.service.js` | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` ou `SMTP_PASSWORD`, `SMTP_FROM`, `WMS_VENCIMENTO_JOB_EMAIL_TO` | Uma tentativa | IMPLEMENTADA |
| OpenAI Whisper | OpenAI | Saída | Transcrever áudio do chat | `transcricao.service.js` | `OPENAI_API_KEY` ou `CONFIGURACAO.openai_api_key` | Tenta modelos em sequência | IMPLEMENTADA se houver chave. Sem chave, o chat de áudio segue sem texto |
| Pix / banco / CNAB | — | — | Chave Pix estática enviada por WhatsApp | `fin_pix_*` em configuração | sem PSP | — | PARCIAL (mensagem). Gateway DOCUMENTADO MAS NÃO IMPLEMENTADO |
| ERP / AXON | — | — | — | — | — | — | NÃO IMPLEMENTADO |

## APIs internas (superfície)

- 55 arquivos em `backend/routes/`.
- Cerca de **678** registros `router.get|post|put|patch|delete`.
- Cada router de `app.js` entra em `/api` e de novo em `/cargas/api`.
- Alguns routers entram duas vezes com alias (`/alerts` e `/alertas`, `/messages` e `/chat`, `/reputation` e `/ranking`).

Grupos:

| Prefixo | Arquivo | Papel |
| --- | --- | --- |
| `/api/auth` | `auth.routes.js` | Login torre, senha |
| `/api/publico` | `pedido-acesso.routes.js` | Pedido de empresa |
| `/api/public/convocacao` | `viagem-public.routes.js` | Resposta sem app |
| `/api/motorista` | `motorista-app.routes.js` + `delivery-proof` | App |
| `/api/viagens`, `/api/convocacoes` | `viagemmestre.routes.js` | TMS |
| `/api/wms/*` | 14 arquivos `wms-*` | Armazém |
| `/api/financeiro` | `financeiro.routes.js` | Atlas Pay |
| `/api/saas` | `saas-admin.routes.js` | Plataforma |
| `/api/sistema` | `sistema-novidades.routes.js` | Novidades |
| `/api/apoio` | `apoio.routes.js` | Ajuda por WhatsApp |
| `/api/configuracoes` (via `config.routes.js` montado em `/api`) | Switch, mapa, Pix, OpenAI | Config |
| Catálogos | marcas, grupos, frota, empresa, filial, usuário, geo | CRUD |

Contrato de erro **não** é único. Há `{ error, code }`, `{ success: false }` e texto solto. Não há OpenAPI no repositório (glob não mostrou `openapi.yaml`).

## Webhooks, filas, eventos

| Mecanismo | Existe? |
| --- | --- |
| Fila externa (Redis, Rabbit, SQS) | Não |
| Outbox | Não |
| Jobs no processo | Sim: alertas de viagem, vencimento WMS, categoria, snapshot, ledger, reputação 24 h (`server.js`) |
| Webhook de entrada | Switch / Meta |
| Webhook de saída para ERP | Não |
| Socket.io | Sim, torre e chat, CORS `origin: "*"` no servidor Socket |

Retry de negócio: campanha de oportunidades tem `RETRY_MAX`. Envio Switch unitário não reenvia sozinho. Job de ledger tem script `--dry-run` (`wms:sync-ledger-dry`).

## APIs públicas (sem JWT de torre)

Confirmadas pela montagem e pelos nomes:

- `POST /api/auth/login` (rate limit)
- `POST /api/motorista/login`, cadastro, recuperar senha
- `GET/POST /api/public/convocacao/:id...`
- `GET /api/oportunidades-publicas/:token`
- `POST /api/publico/...` pedido de acesso
- Webhooks Switch

**NÃO VERIFICADO:** se o webhook exige assinatura. Tratar como ponto de validação manual antes de publicar o host.

## Variáveis de ambiente (somente nomes)

Do `backend/.env.example` e do uso no código, agrupadas por finalidade:

- Banco: `DB_SERVER`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USER`, `DB_PASSWORD`
- Auth: `JWT_SECRET`, `TOWER_SESSION_TTL_HOURS`, `TOWER_PERMITIR_MULTIPLAS_SESSOES_MESMO_USUARIO`
- Tenant e URL: `DEFAULT_TENANT_ID`, `PORT`, `PORT_HTTPS`, `PUBLIC_URL`, `PUBLIC_APP_BASE_URL`, `APP_URL`, `NODE_ENV`, `CORS_ORIGINS`, `TZ`
- Limite: `LOGIN_RATE_LIMIT_WINDOW_MS`, `LOGIN_RATE_LIMIT_MAX`, `SOS_RATE_LIMIT_*`
- Apoio: `TELEFONE_SUPORTE`
- IA: `OPENAI_API_KEY`
- E-mail e jobs WMS: `SMTP_*`, `WMS_VENCIMENTO_JOB_*`, `WMS_CATEGORIA_JOB_*`, `WMS_CATEGORIA_SUGESTAO_QUERY_MS`
- Outros: `APRESENTACAO_DIR`, `NOME_APP_MOTORISTA`, `ATLAS_PAY_P1_DB_SMOKE`

Segredos de Switch ficam preferencialmente na tabela `CONFIGURACAO`, não no `.env`. Backup do banco é, portanto, backup de token.
