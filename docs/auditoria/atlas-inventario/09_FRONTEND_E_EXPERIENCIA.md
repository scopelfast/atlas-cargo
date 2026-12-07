# 09 — Frontend e experiência

## Como a UI é feita

Não há SPA de framework. O painel é `backend/public/dashboard.html` carregando módulos HTML em `backend/public/modulos/<programa>/index.html` + `js/script.js`. CSS compartilhado: `modulos.css`, `dashboard.css`, `dashboard-adminlte.css`, `dark-mode.css`. Fonte citada no ranking: Plus Jakarta Sans. Tema: `data-theme` no documento.

O seletor do painel troca a home entre **Módulo Base**, **Torre Logística** e **Gestão Estoque**. O menu efetivo vem de `GET /api/menu/user-menu`, cruzando atividade do usuário, produto e licença.

App do motorista: `backend/public/motorista/` (PWA). Não entra no menu da torre. Páginas vistas na inspeção: login, cadastro, convocações, viagens, cargas, macros, comprovar entrega, chat, SOS, oportunidades, perfil. A lista exata de cada HTML **não** foi contada arquivo a arquivo nesta redação; o README descreve esse conjunto e os controllers batem com ele.

## Telas do painel (45 módulos)

| Grupo | Pasta |
| --- | --- |
| Cadastro | `gerenciar-cadastro-geral`, `gerenciar-estados`, `gerenciar-mesorregiao`, `gerenciar-cidades`, `gerenciar-tipos-validade` |
| Frota | `gerenciar-equipamentos`, `gerenciar-marcas`, `gerenciar-tipos-equipamento`, `gerenciar-modelos-equipamento`, `gerenciar-grupos`, `gerenciar-classes-frota` |
| Viagem | `gerenciar-viagens`, `gerenciar-tipos-viagem`, `gerenciar-situacoes-viagem`, `gerenciar-roteiros`, `gerenciar-tipo-ocorrencia`, `campanhas-oportunidades` |
| Torre | `relatorio-convocacoes`, `alertas`, `chat`, `sos`, `ranking`, `gerenciar-mapa-viagem`, `gerenciar-logs-acesso` |
| Estoque | `estoque`, `estoque-cadastros-wms`, `estoque-recebimento`, `estoque-separacao`, `estoque-cargas`, `estoque-expedicao`, `estoque-baixas`, `estoque-relatorios`, `estoque-inventario`, `estoque-transferencias`, `estoque-valor`, `estoque-cobranca` |
| Sistema | `gerenciar-usuarios`, `gerenciar-tipos-atividade`, `gerenciar-empresas`, `gerenciar-filiais`, `gerenciar-configuracoes`, `gerenciar-tenants-saas`, `gerenciar-disparo-whatsapp`, `atlas-pay`, `gerenciar-novidades` |

Páginas fora do menu de módulo: login, `recuperar-senha.html`, `cadastro-empresa.html`, `convocacao.html`, dashboard.

Há `atlas-pay/dash-tenant-mock.html` e `dash-faturamento-mock.html`. São protótipos ao lado do `index.html` real. **Risco de confusão P3** se alguém publicar o mock como tela.

## Experiência

| Aspecto | Situação | Evidência |
| --- | --- | --- |
| Desktop | Alvo principal. AdminLTE + grids | CSS e módulos |
| Tablet / mobile do painel | **NÃO VERIFICADO** em viewport. O app do motorista é o cliente móvel de propósito | — |
| Motorista | PWA com jornada própria | `public/motorista` |
| Cadastro público de empresa | Página dedicada | README + rota pública |
| Torre | Viagem com muitas abas (filtro, grid, dados, histórico, mapa, compatíveis, convocações, veículo, motorista, rastreamento, Switch, macros) | README + `gerenciar-viagens` |
| Claro / escuro | Implementado | `dark-mode.css` |
| Idioma | pt e es anunciados | `PENDENCIAS_I18N_WEB_E_APP.md` indica pendências. Cobertura **PARCIAL** |
| Vazio, erro, loading | Padrão de overlay e “Limpar/Filtrar” descrito no doc do Pay e no inventário funcional | Não medido módulo a módulo |
| Acessibilidade | **NÃO VERIFICADA**. Não há suíte axe. AdminLTE antigo costuma falhar contraste e teclado | inferência a partir da stack, não de teste |
| Formulários | Validação no cliente e de novo na API nos fluxos WMS e Pay. CRUD antigo **NÃO VERIFICADO** quanto a Zod/schema único — não há Zod no `package.json` | validação é manual |
| Consistência | Módulos novos (Pay, WMS) seguem `modulos.css`. Cadastros antigos compartilham o mesmo shell | `docs/PADRAO_UI_STATUS_MODULOS.md` existe; não foi usado como verdade |

Inventário visual anterior do próprio projeto: `docs/INVENTARIO_COMPLETO_TELAS_ATLAS_CARGO.md`, `docs/MAPA_NAVEGACAO_ATLAS_CARGO.md`, `docs/inventario_telas/screenshots/`. São evidência de que alguém capturou telas; **não** foram reabertas nesta auditoria como prova de comportamento. `docs/INVENTARIO_PENDENCIAS_VISUAIS_ATLAS_CARGO.md` lista pendências visuais — tratar como backlog, não como defeito recontado aqui.

## Tela sem backend, backend sem tela

| Caso | Classificação |
| --- | --- |
| 45 módulos HTML têm rota de API correspondente no nome | Casados na amostragem |
| Ranking | Tela **e** API (`reputation.controller.js`). Doc de 27/11 desatualizado |
| Apoio WhatsApp | API `/api/apoio`. Sem pasta `public/modulos/apoio`. **SOMENTE BACKEND** até achar a entrada no app do motorista (o service atende motorista ou torre). UI embutida no app **NÃO VERIFICADA** |
| Mocks de dash Pay | **SOMENTE INTERFACE** de protótipo |
| `executar-query` | **SOMENTE BACKEND** de diagnóstico, bloqueado em production |
| Microregião / região fiscal no banco | **SOMENTE BANCO** em relação ao menu atual |
| Relatórios WMS | Tela 5.9 chama a família de services. Não são só HTML |

## Duplicidade de navegação

- API espelhada em `/cargas` para o mesmo estático (`app.use` de public também em `/cargas`). O usuário pode ter dois prefixes para a mesma tela.
- Chat e alertas com dois prefixes.
- Cobrança 7.1 (armazém) e menu Atlas Pay (plataforma) usam a palavra cobrança. A UI precisa deixar óbvio qual é qual — o código separa; o rótulo pode não separar. **NÃO VERIFICADO** o texto exato dos dois menus lado a lado.

## UX de estados críticos (fato de desenho, não de clique)

- Login com limite de sessão abre modal para derrubar a sessão antiga (`kickOldestSession` no controller).
- Motorista nasce inativo até a torre aprovar. Badge de pendentes no README.
- Convocação pública mostra distância em km.
- Inventário tem aba de manual do operador na própria tela.
- Pay pede palavra de confirmação para baixar, cancelar, aprovar e gerar.

Não houve passe de browser nesta auditoria. Comportamento visual = **NÃO VERIFICADO** em runtime.
