# Novidades Atlas Cargo

Registro humano do que entra em produção.  
O robô `tools/atualizar-producao.ps1` também grava automaticamente em **Novidades e correções** (home do dashboard) o resumo dos commits de cada deploy.

---

## 2026-12-06 — Torre, mapa e WMS

**Tipo:** NOVIDADE

Mapa de Viagem
- Apontar a macro da viagem aberta no mapa, só as que o app do motorista liberaria naquela etapa
- A combo segue o app: Partida, Paradas, Carregamento, Descarga e Final
- Viagem - Início entra uma vez. Viagem - Fim fica em Final
- Encerrar, com a viagem no final da rota, tira ela da lista
- Desfazer só a última macro. A viagem volta para a macro anterior e segue no acompanhamento
- Grade, pin e faixa mostram a mesma situação e a mesma última macro

App do motorista
- A etapa segue a última macro registrada, também quando a torre aponta com horário anterior

WhatsApp e convocação
- Falha de envio aparece no alerta e abre a tela de falhas, para ver e dispensar sem reenviar
- Recusa da oferta: em viagem por outra transportadora ou já carregado
- Relatório de convocações com data no formato dia/mês/ano
- Envios da torre seguem o ritmo e a configuração já gravada no Switch

WMS
- Endereços do galpão, ocupação da posição e visão do depósito
- Coletor
- Acondicionamento com etiqueta de palete
- Crossdocking: lote, vínculo da nota, fase e carga da carreta
- Recebimento, separação e expedição convivem com o crossdock. O saldo não muda por vincular a nota

## 2026-12-01 — Admin de Novidades

**Tipo:** NOVIDADE

- Módulo **9.8.Novidades e correções** (`gerenciar-novidades`): criar, editar, publicar/despublicar e excluir
- Home/alerta só mostram itens com **Publicado = Sim**

## 2026-12-01 — Atlas Pay + robô de atualização

**Tipo:** NOVIDADE + CORREÇÃO

- Pacote Atlas Pay (WA, carência, chat, UI sem scroll horizontal)
- Área **Novidades e correções** na home do painel
- Script único de produção: `tools/atualizar-producao.ps1`
- Agendamento Windows 12:00 e 23:59: `tools/agendar-atualizacao-producao.ps1`
- Fila SQL: `backend/scripts/producao_manifest.txt`

Roteiro Marin: `docs/ATUALIZACAO_PRODUCAO_ROBO.md`
