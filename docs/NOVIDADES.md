# Novidades Atlas Cargo

Registro humano do que entra em produção.  
O robô `tools/atualizar-producao.ps1` também grava automaticamente em **Novidades e correções** (home do dashboard) o resumo dos commits de cada deploy.

---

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
