# Novidades Atlas Cargo

Registro humano do que entra em produção.  
O robô `tools/atualizar-producao.ps1` também grava automaticamente em **Novidades e correções** (home do dashboard) o resumo dos commits de cada deploy.

---

## 2026-12-06 — Torre, mapa e WMS

**Tipo:** NOVIDADE + CORREÇÃO

- Mapa de Viagem: apontar macro na mesma regra do app, desfazer só a última, situação pelo nome
- Viagem - Fim marcada como fim de rota; Encerrar tira a viagem da lista
- Falha de WhatsApp dispensada sem reenviar; motivo de recusa em viagem ou carregado
- WMS: endereço, ocupação, coletor, acondicionamento e crossdock
- Fila do robô completa em `backend/scripts/producao_manifest.txt` (rodar tudo, sem dump)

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
