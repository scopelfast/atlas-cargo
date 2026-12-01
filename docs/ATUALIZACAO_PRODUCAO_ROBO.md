# Atualização automática de produção (Marin)

Objetivo: o Marin **não** precisa mais copiar lista de `psql` a cada release.  
Ele configura **uma vez**; o robô sobe às **12:00** e **23:59**.

---

## Configuração única (no servidor de produção)

### 1) Código já no Git

```powershell
cd C:\caminho\do\atlas-cargo
git pull origin main
```

### 2) Config local (não vai no Git)

```powershell
cd C:\caminho\do\atlas-cargo\tools
copy deploy.config.ps1.example deploy.config.ps1
notepad deploy.config.ps1
```

Ajuste:

- `$DeployRoot` — pasta do repo  
- `$Db*` / `$PsqlExe` — PostgreSQL  
- `$RestartCommand` — como reinicia o Node (ex.: `pm2 restart atlas-cargo`)  
- Senha: preencha `$DbPassword` **ou** defina `PGPASSWORD` no Agendador  

### 3) Teste manual

```powershell
cd C:\caminho\do\atlas-cargo
powershell -ExecutionPolicy Bypass -File .\tools\atualizar-producao.ps1 -Force
```

Confira `logs\deploy-AAAAMMDD.log`.  
No painel (Ctrl+F5): bloco **Novidades e correções** na home.

### 4) Agendar 12:00 e 23:59

PowerShell **como Administrador**:

```powershell
cd C:\caminho\do\atlas-cargo
powershell -ExecutionPolicy Bypass -File .\tools\agendar-atualizacao-producao.ps1
```

Tarefas: `AtlasCargo-Atualizar-1200` e `AtlasCargo-Atualizar-2359`.

---

## O que o robô faz a cada execução

1. `git pull origin main`  
2. Se **não** houver commit novo → sai (sem reiniciar)  
3. Aplica SQL **pendentes** de `backend/scripts/producao_manifest.txt` (idempotente; controlado por `SISTEMA_DEPLOY_SCRIPT`)  
4. `npm install` no `backend`  
5. Publica uma linha em **Novidades** com o resumo dos commits  
6. Reinicia o Node (`$RestartCommand`)  

**Não** restaura dump. **Não** mexe no `.env`.

---

## O que nós (dev) fazemos a cada release

1. Código + scripts SQL no Git  
2. **Append** o nome do `.sql` novo no final de `backend/scripts/producao_manifest.txt` (nunca remova linhas antigas)  
3. Atualize `docs/NOVIDADES.md` (opcional, para histórico humano)  
4. Push no `main`  

No próximo ciclo 12:00/23:59 (ou `-Force` manual), a produção sobe sozinha.

---

## Emergência / falha

- Log: `logs\deploy-*.log`  
- Se `psql` falhar, o script **para** (não reinicia no meio)  
- Rodar de novo após corrigir:  
  `powershell -File .\tools\atualizar-producao.ps1 -Force`  

Remover agenda:

```powershell
powershell -File .\tools\agendar-atualizacao-producao.ps1 -Remove
```
