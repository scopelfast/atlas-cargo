# 02 — Módulos e funcionalidades

**Contagem:** 45 telas em `backend/public/modulos/*/index.html`, mais o PWA `/motorista/` e páginas públicas.  
**Funcionalidades classificadas abaixo:** 112.  
Nota de maturidade: 0 a 5, critério no `README_INVENTARIO.md`. Nenhuma nota 5.

Perfis típicos (fato, modelo do produto): operador da torre, cadastro, armazém, administrador do tenant, operador do tenant `default` (plataforma), motorista no app, visitante do link público. Não há papel “financeiro ERP”. Atlas Pay usa `FIN_*` além do menu `atlas-pay`.

Situação “IMPLEMENTADO SEM VALIDAÇÃO” significa fluxo presente no código sem suíte reexecutada em 02/12/2026.

## Notas por domínio

| Domínio | Nota | Por quê |
| --- | ---: | --- |
| Cadastro geral e bolsão | 4 | Fluxo amplo (ficha, planilha, CNPJ/CEP, vínculo de tenant). Sem teste automático. |
| Geografia (UF, meso, cidade) | 3 | CRUD estável; pouco risco, pouco teste. |
| Frota e classes | 3 | Cadastro completo; sem manutenção, pneu ou combustível. |
| Viagem, convocação, lote | 4 | Ciclo aceite → confirmação → filha documentado no controller. Teste automático só D-01/D-02 do Pay. |
| Torre (alerta, chat, SOS, mapa, ranking) | 3 | APIs e telas existem. Ranking tem API (`reputation.routes.js`); doc de 27/11 dizia o contrário. |
| App motorista | 3 | Jornada larga. Login sem senha aceita qualquer senha — maturidade de segurança baixa. |
| Campanhas e disparo WhatsApp | 3 | Switch Digital no código. Depende de configuração por tenant. |
| WMS núcleo (NF-e, OPL, expedição, inventário) | 4 | Services numerosos e manuais de operador. Sem CI. Putaway ausente. |
| Cobrança de armazém | 3 | Apura armazenagem e expedição. Não liquida. |
| Atlas Pay fases 1–4 + pré-Pix | 4 | Suítes documentadas em 26/11 (não reexecutadas). Fase 5 ausente. Produção do Pay marcada como não autorizada no próprio doc. |
| SaaS multi-tenant | 3 | Coluna + licença + pedido de acesso. Sem RLS. |
| Fiscal de transporte | 0 | Sem CT-e/MDF-e/CIOT no código. |
| Financeiro operacional de frete | 1 | Só `VLFRETE` e proposta pontual. |
| Plataforma (CI, observabilidade) | 1 | Backup por script; sem pipeline nem APM. |

## Inventário

### A. Cadastro e geografia

| # | Função | Quem usa | Tela | API | Tabelas | Situação |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Pessoa/empresa operacional (motorista, transportador, contratante, cliente) | Torre, cadastro | `gerenciar-cadastro-geral` | `cadastrogeral.routes.js` (~40 rotas) | `CADASTROGERAL` | IMPLEMENTADO SEM VALIDAÇÃO |
| 2 | Documentos CNH e anexos | Cadastro | mesma ficha | controller cadastro | complemento / anexos | IMPLEMENTADO SEM VALIDAÇÃO |
| 3 | Importação por planilha (celular como chave) | Cadastro | mesma | `motorista-planilha.service.js` | `CADASTROGERAL` | IMPLEMENTADO SEM VALIDAÇÃO |
| 4 | Bolsão: motorista sem empresa no `default`; outra torre usa ou copia | Torre | ficha + app | `cadastro-bolsao.service.js` | `CADASTRO_TENANT_VINCULO` | IMPLEMENTADO SEM VALIDAÇÃO |
| 5 | Consulta CNPJ | Cadastro, pedido de acesso | ficha | `consulta-publica.service.js` | — | IMPLEMENTADO SEM VALIDAÇÃO |
| 6 | Consulta CEP | Cadastro | ficha | BrasilAPI depois ViaCEP | — | IMPLEMENTADO SEM VALIDAÇÃO |
| 7 | Endereços de entrega do cliente PJ | Cadastro | ficha | cadastro | `CADASTRO_ENDERECO_ENTREGA` | IMPLEMENTADO SEM VALIDAÇÃO |
| 8 | Locais preferidos de embarque | Motorista | ficha | cadastro | `CADASTRO_LOCAL_PREFERIDO` | IMPLEMENTADO SEM VALIDAÇÃO |
| 9 | Estados | Cadastro | `gerenciar-estados` | `estado.routes.js` | `ESTADO` | IMPLEMENTADO SEM VALIDAÇÃO |
| 10 | Mesorregião | Cadastro | `gerenciar-mesorregiao` | `mesorregiao.routes.js` | `MESOREGIAO` | IMPLEMENTADO SEM VALIDAÇÃO |
| 11 | Cidades | Cadastro | `gerenciar-cidades` | `cidades.routes.js` | `CIDADE` | IMPLEMENTADO SEM VALIDAÇÃO |
| 12 | Tipo de validade | Cadastro | `gerenciar-tipos-validade` | `tipovalidade.routes.js` | `TIPOVALIDADE` | IMPLEMENTADO SEM VALIDAÇÃO |
| 13 | Controle de vencimento na ficha | Cadastro | cadastro geral | `controlevalidade.routes.js` | `CONTROLEVALIDADE` | IMPLEMENTADO SEM VALIDAÇÃO |

### B. Frota

| # | Função | Tela | API | Tabelas | Situação |
| --- | --- | --- | --- | --- | --- |
| 14 | Equipamento / veículo (placa, vínculos) | `gerenciar-equipamentos` | `equipamento.routes.js` | `EQUIPAMENTO` | IMPLEMENTADO SEM VALIDAÇÃO |
| 15 | Ficha técnica (RENAVAM, chassi) | mesma | equipamento | `EQUIPAMENTO_FICHA_TECNICA` | IMPLEMENTADO SEM VALIDAÇÃO — não abre OS |
| 16 | Marca, tipo, modelo, grupo | módulos `gerenciar-marcas`, `tipos-equipamento`, `modelos-equipamento`, `grupos` | rotas homônimas | `MARCAEQUIPAMENTO`, `TIPOEQUIPAMENTO`, `MODELOEQUIPAMENTO`, `GRUPOEQUIPAMENTO` | IMPLEMENTADO SEM VALIDAÇÃO |
| 17 | Classe de frota e compatibilidade | `gerenciar-classes-frota` | `classefrota.routes.js` | `CLASSEFROTA`, `CLASSEFROTA_CG` | IMPLEMENTADO SEM VALIDAÇÃO |
| 18 | Veículos do motorista e aprovação | app + cadastro | `motorista-app` + cadastro | `MOTORISTA_VEICULO` | IMPLEMENTADO SEM VALIDAÇÃO |
| 19 | Manutenção, pneu, combustível, conjunto cavalo-carreta | — | — | — | NÃO IMPLEMENTADO |
| 20 | Texto de classificação ANTT no tipo de equipamento | UI tipos | — | — | PARCIAL — não consulta RNTRC |

### C. TMS — ver detalhe em `03_TMS_E_OPERACAO.md`

| # | Função | Situação |
| --- | --- | --- |
| 21 | CRUD viagem, tipo, situação, roteiro e pontos | IMPLEMENTADO SEM VALIDAÇÃO |
| 22 | Situação `M` “emissão de documentos” | PARCIAL — mapa existe; README do motorista diz que não é tratada |
| 23 | Motoristas compatíveis e regras | IMPLEMENTADO SEM VALIDAÇÃO |
| 24 | Criar convocação e enviar Switch | IMPLEMENTADO SEM VALIDAÇÃO |
| 25 | Aceite e recusa no app | IMPLEMENTADO SEM VALIDAÇÃO |
| 26 | Link público `/convocacao` | IMPLEMENTADO SEM VALIDAÇÃO |
| 27 | Confirmação pela torre com lock de viagem comum | IMPLEMENTADO SEM VALIDAÇÃO |
| 28 | Desistência de lote | IMPLEMENTADO — teste `test_atlas_pay_d01_d02_desistencia.js` existe; não reexecutado |
| 29 | Reativação a partir de CONFIRMADA | IMPLEMENTADO SEM VALIDAÇÃO |
| 30 | Viagem-filha e saldo (embarques/toneladas) | IMPLEMENTADO SEM VALIDAÇÃO — `viagem-lote-saldo.service.js` |
| 31 | Frete manual `VLFRETE` e proposta na divergência de placas | PARCIAL |
| 32 | Tabela de frete, cotação, negociação estruturada | NÃO IMPLEMENTADO |
| 33 | Adiantamento, acerto, comissão | NÃO IMPLEMENTADO |
| 34 | CIOT, CT-e, MDF-e, vale-pedágio | NÃO IMPLEMENTADO |
| 35 | POD com foto | IMPLEMENTADO SEM VALIDAÇÃO — `delivery-proof` |
| 36 | GPS do aparelho, macro, rastreamento | IMPLEMENTADO SEM VALIDAÇÃO — sem vendor de telemetria |
| 37 | Alertas de viagem | IMPLEMENTADO SEM VALIDAÇÃO |
| 38 | Chat texto e áudio | IMPLEMENTADO SEM VALIDAÇÃO |
| 39 | Transcrição de áudio | PARCIAL — OpenAI se houver chave (`transcricao.service.js`); backlog em `BACKLOG_CHAT_AUDIO_E_TRANSCRICAO_IA.md` |
| 40 | SOS | IMPLEMENTADO SEM VALIDAÇÃO |
| 41 | Ranking / reputação | IMPLEMENTADO SEM VALIDAÇÃO — API em `reputation.routes.js`; doc `INVENTARIO_FUNCIONAL` de 27/11 está desatualizado ao dizer “sem API” |
| 42 | Mapa de frota | IMPLEMENTADO SEM VALIDAÇÃO |
| 43 | Logs de acesso | IMPLEMENTADO SEM VALIDAÇÃO |
| 44 | Relatório funil de convocações | IMPLEMENTADO SEM VALIDAÇÃO |
| 45 | Campanha de oportunidades e interesse público | IMPLEMENTADO SEM VALIDAÇÃO |
| 46 | Disparo em massa | IMPLEMENTADO SEM VALIDAÇÃO — módulo `gerenciar-disparo-whatsapp` |
| 47 | Oferta “cargas disponíveis” no app (viagem TMS, não WMS) | IMPLEMENTADO SEM VALIDAÇÃO |
| 48 | Papel formal de agenciador com contrato e responsabilidade | PARCIAL — campanha e bolsão existem; entidade de agenciamento **NÃO VERIFICADA** |
| 49 | Custo e rentabilidade por viagem | NÃO IMPLEMENTADO — há `VLFRETE`, sem apropriação de custo |
| 50 | Vínculo carga WMS → rascunho de viagem | IMPLEMENTADO SEM VALIDAÇÃO — `criarViagemRascunhoDeCarga` |

### D. WMS — ver `04_WMS_E_ARMAZEM.md`

| # | Função | Situação |
| --- | --- | --- |
| 51 | Painel do armazém | IMPLEMENTADO SEM VALIDAÇÃO |
| 52 | Dono, armazém, área, doca (cadastro) | IMPLEMENTADO SEM VALIDAÇÃO |
| 53 | Fila e ocupação de doca | NÃO IMPLEMENTADO |
| 54 | Produto, categoria hierárquica, de-para, fator | IMPLEMENTADO SEM VALIDAÇÃO |
| 55 | Recebimento XML NF-e | IMPLEMENTADO SEM VALIDAÇÃO |
| 56 | Conferência quantidade, lote, validade | IMPLEMENTADO SEM VALIDAÇÃO |
| 57 | Putaway / endereço de posição | NÃO IMPLEMENTADO — `ENDERECO` no inventário é texto livre |
| 58 | Separação por arquivo OPL e picking | IMPLEMENTADO SEM VALIDAÇÃO |
| 59 | Packing como etapa | PARCIAL — montagem da carga, sem estação de packing |
| 60 | Carga programada, paradas, romaneio | IMPLEMENTADO SEM VALIDAÇÃO |
| 61 | Expedição e divergência | IMPLEMENTADO SEM VALIDAÇÃO |
| 62 | Cross-dock | IMPLEMENTADO SEM VALIDAÇÃO — no controller de recebimento |
| 63 | Série de item | NÃO IMPLEMENTADO — “série” é da NF |
| 64 | Inventário por corte | IMPLEMENTADO SEM VALIDAÇÃO |
| 65 | Transferência entre donos | IMPLEMENTADO SEM VALIDAÇÃO |
| 66 | Baixa/perda com motivo e estorno | IMPLEMENTADO SEM VALIDAÇÃO |
| 67 | Relatórios de saldo, movimento, shelf-life, OPL | IMPLEMENTADO SEM VALIDAÇÃO |
| 68 | Valor de estoque e snapshot | IMPLEMENTADO SEM VALIDAÇÃO |
| 69 | Cobrança operacional do armazém | IMPLEMENTADO SEM VALIDAÇÃO — não é Atlas Pay |
| 70 | Código de barras / coletor RF | NÃO IMPLEMENTADO |
| 71 | Faturamento fiscal do serviço de armazém (NFS-e) | NÃO IMPLEMENTADO |

### E. Financeiro — ver `06_FINANCEIRO_ATLAS_PAY.md`

| # | Função | Situação |
| --- | --- | --- |
| 72 | Contas a pagar | NÃO IMPLEMENTADO |
| 73 | Contas a receber de frete | NÃO IMPLEMENTADO |
| 74 | Contrato versionado Atlas Pay | IMPLEMENTADO — testes documentados, não reexecutados |
| 75 | Cobrança de conexão na confirmação | IMPLEMENTADO — regra padrão desligada (`FG_REGRA_ATIVA`) |
| 76 | Fechamento mensal de uso | IMPLEMENTADO — testes documentados |
| 77 | Inadimplência com gate ALERTA/BLOQUEIO | IMPLEMENTADO — fail-open com warning |
| 78 | Baixa e cancelamento manuais | IMPLEMENTADO |
| 79 | Pix estático via WhatsApp | IMPLEMENTADO (pré-Pix) |
| 80 | Gateway, QR dinâmico, boleto, CNAB | DOCUMENTADO MAS NÃO IMPLEMENTADO — Fase 5 |
| 81 | Permissões `FIN_*` | IMPLEMENTADO |
| 82 | Comissão comercial da plataforma | PARCIAL — componentes de contrato; não é comissão de motorista |

### F. SaaS, identidade, sistema

| # | Função | Tela | Situação |
| --- | --- | --- | --- |
| 83 | Login torre JWT | login | IMPLEMENTADO SEM VALIDAÇÃO |
| 84 | Recuperação de senha com código e log | `recuperar-senha.html` + config | IMPLEMENTADO SEM VALIDAÇÃO |
| 85 | Usuários e tipo de atividade (menu) | `gerenciar-usuarios`, `gerenciar-tipos-atividade` | IMPLEMENTADO SEM VALIDAÇÃO |
| 86 | Empresas e filiais do grupo | `gerenciar-empresas`, `gerenciar-filiais` | IMPLEMENTADO SEM VALIDAÇÃO |
| 87 | Configurações (fuso, idioma, marca, mapa, Switch, OpenAI) | `gerenciar-configuracoes` | IMPLEMENTADO SEM VALIDAÇÃO |
| 88 | Tenants, planos, catálogo, override, limpeza de teste | `gerenciar-tenants-saas` | IMPLEMENTADO SEM VALIDAÇÃO |
| 89 | Pedido público de acesso e liberação | `cadastro-empresa.html` | IMPLEMENTADO SEM VALIDAÇÃO — `pedido-acesso.service.js` |
| 90 | Limite de assentos e sessões simultâneas | aba clientes/planos | PARCIAL — UI e serviço de sessão existem; teto de cargas **NÃO VERIFICADO** |
| 91 | Exclusão completa de tenant | serviço | SOMENTE BACKEND confirmado na API admin — `excluir-tenant.service.js` |
| 92 | Novidades do sistema | `gerenciar-novidades` | IMPLEMENTADO SEM VALIDAÇÃO |
| 93 | Apoio / suporte WhatsApp | `routes/apoio.routes.js` | PARCIAL — API existe; README ainda diz que não há tela. Módulo HTML dedicado **não** encontrado em `public/modulos` |
| 94 | Isolamento por RLS | — | NÃO IMPLEMENTADO |
| 95 | Trial com data de expiração automática | — | NÃO VERIFICADO como máquina de estado. Há planos e inadimplência do Pay, não um billing de trial genérico separado |

### G. App do motorista (fora do menu)

| # | Função | Situação |
| --- | --- | --- |
| 96 | Login celular/CPF/CNPJ | IMPLEMENTADO — com falha de segurança se senha vazia |
| 97 | Auto-cadastro com ou sem `?empresa=` | IMPLEMENTADO SEM VALIDAÇÃO |
| 98 | Convocações, viagens, cargas, macros | IMPLEMENTADO SEM VALIDAÇÃO |
| 99 | Comprovar entrega | IMPLEMENTADO SEM VALIDAÇÃO |
| 100 | GPS, chat, SOS, oportunidades | IMPLEMENTADO SEM VALIDAÇÃO |
| 101 | Perfil, veículos, notificações, diagnóstico | IMPLEMENTADO SEM VALIDAÇÃO |
| 102 | Situação financeira (gate Pay) | IMPLEMENTADO — `GET /api/motorista/situacao-financeira` |

### H. Transversal

| # | Função | Situação |
| --- | --- | --- |
| 103 | Tema claro/escuro | IMPLEMENTADO SEM VALIDAÇÃO — `dark-mode.css`, `data-theme` |
| 104 | Dois produtos no seletor do painel (Base, Torre, Estoque) | IMPLEMENTADO SEM VALIDAÇÃO |
| 105 | i18n pt/es completo | PARCIAL — README afirma; `docs/PENDENCIAS_I18N_WEB_E_APP.md` lista buracos |
| 106 | Auditoria genérica de toda mutação | PARCIAL — há logs de acesso, eventos `FIN_COBRANCA_EVENTO`, `FIN_PERM_AUDIT`, derivação de viagem. Não há trilha única append-only de todo POST |
| 107 | Idempotência de API HTTP (`Idempotency-Key`) | NÃO IMPLEMENTADO como padrão. Ledger WMS tem chave própria |
| 108 | Rate limit global | NÃO IMPLEMENTADO — só login e SOS |
| 109 | Dashboards executivos multi-módulo | PARCIAL — home WMS, dash Pay, mapa, funil de convocação |
| 110 | Previsão de ETA por modelo | PARCIAL — alerta usa ETA operacional (`alert-service.js`); não há modelo de demanda |
| 111 | LGPD: exportação e anonimização de titular | NÃO IMPLEMENTADO como módulo. Dados pessoais estão no cadastro |
| 112 | Master data sync / outbox para ERP | NÃO IMPLEMENTADO |

## Divergências documentação × código

| Documento | Afirma | Código em 02/12/2026 |
| --- | --- | --- |
| `README.md` | Apoio ainda não existe como tela | `apoio.routes.js` + `apoio-whatsapp.service.js` existem. Tela de módulo **não** achada |
| `README.md` | `docs/` não é manual corrente | Confirmado pelo próprio README. Vários `PLANO_*` e memoriais de venda |
| `docs/SAAS_MODULOS_LICENCA.md` | Licença mora em `CONFIGURACAO.SAAS_MODULOS_JSON` | `tenant-entitlements.service.js` declara fonte da verdade `SAAS_MODULO` / plano; JSON é legado |
| `docs/INVENTARIO_FUNCIONAL_ATLAS_CARGO.md` (27/11) | Ranking sem API | `reputation.routes.js` lista, top10, gráficos, calcular |
| `docs/ATLAS_PAY.md` | Fase 5 fora de escopo | Confirmado: sem Asaas/Stripe/boleto/CNAB em `backend/**/*.js` |
| Memoriais de cliente | Canal de mensagem descrito para venda | README avisa que o canal da tela é Switch Digital |

## Duplicidades

- Carga TMS (`VIAGEMMESTRE`) e carga WMS (`WMS_CARGA_PROGRAMADA`) com ponte `viagem-rascunho`.
- Cobrança WMS (`wms-cobranca-operacional`) e cobrança SaaS (`FIN_COBRANCA`).
- Licença em JSON e em tabelas `SAAS_*`.
- Rotas de chat em `/api/messages` e `/api/chat`; alertas em `/alerts` e `/alertas`; API inteira também em `/cargas/api`.
- Rastreamento: `VIAGEMRASTREAMENTO` e `VIAGEM_RASTREAMENTO` (dois nomes no SQL).
- `estado.routes.js` e `estados.routes.js`.
