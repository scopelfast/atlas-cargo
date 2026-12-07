#Requires -Version 5.1
<#
.SYNOPSIS
  Atualiza produção: git pull → SQL pendentes (manifest) → npm install → novidade → restart.

.DESCRIPTION
  Uso manual (Marin):  .\tools\atualizar-producao.ps1
  Agendado 12:00/23:59: mesmo script via Agendador de Tarefas.

  Não restaura dump. Não altera .env.
  Config local: tools/deploy.config.ps1 (copie do .example).
#>
[CmdletBinding()]
param(
  [switch]$Force,          # roda SQL/npm/restart mesmo sem commit novo
  [switch]$SkipRestart,    # só código+banco
  [switch]$DryRun          # mostra o que faria, sem aplicar
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoGuess = Split-Path -Parent $ScriptDir

function Write-DeployLog {
  param([string]$Message, [string]$Level = "INFO")
  $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  $line = "[$ts] [$Level] $Message"
  Write-Host $line
  try {
    $logDir = Join-Path $script:DeployRoot "logs"
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
    $logFile = Join-Path $logDir ("deploy-{0}.log" -f (Get-Date -Format "yyyyMMdd"))
    Add-Content -Path $logFile -Value $line -Encoding UTF8
  } catch { }
}

# --- Config ---
$ConfigPath = Join-Path $ScriptDir "deploy.config.ps1"
if (Test-Path $ConfigPath) {
  . $ConfigPath
} else {
  Write-Warning "tools/deploy.config.ps1 não encontrado — usando defaults. Copie de deploy.config.ps1.example."
  $DeployRoot = $RepoGuess
  $DbHost = "localhost"
  $DbPort = "5432"
  $DbName = "atlas_cargo_prd"
  $DbUser = "postgres"
  $DbPassword = ""
  $PsqlExe = "psql"
  $RestartCommand = ""
  $GitBranch = "main"
}

if (-not $DeployRoot) { $DeployRoot = $RepoGuess }
$script:DeployRoot = $DeployRoot
$BackendDir = Join-Path $DeployRoot "backend"
$ScriptsDir = Join-Path $BackendDir "scripts"
$ManifestPath = Join-Path $ScriptsDir "producao_manifest.txt"
$BootstrapSql = Join-Path $ScriptsDir "sistema_novidades_deploy_postgres.sql"

if (-not (Test-Path (Join-Path $DeployRoot ".git"))) {
  throw "DeployRoot não é um repositório git: $DeployRoot"
}
if (-not (Test-Path $BackendDir)) {
  throw "Pasta backend não encontrada: $BackendDir"
}

Set-Location $DeployRoot
Write-DeployLog "=== INÍCIO atualizar-producao (root=$DeployRoot) Force=$Force DryRun=$DryRun ==="

# --- Git ---
$before = (git rev-parse HEAD 2>$null)
if (-not $before) { throw "git rev-parse HEAD falhou" }
Write-DeployLog "HEAD antes: $before"

$branch = if ($GitBranch) { $GitBranch } else { "main" }
if ($DryRun) {
  Write-DeployLog "DryRun: git fetch/pull $branch (simulado)"
  $after = $before
  $changed = $Force.IsPresent
} else {
  git fetch origin 2>&1 | ForEach-Object { Write-DeployLog "git: $_" }
  git checkout $branch 2>&1 | ForEach-Object { Write-DeployLog "git: $_" }
  git pull origin $branch 2>&1 | ForEach-Object { Write-DeployLog "git: $_" }
  if ($LASTEXITCODE -ne 0) { throw "git pull falhou (exit $LASTEXITCODE)" }
  $after = (git rev-parse HEAD)
  Write-DeployLog "HEAD depois: $after"
  $changed = ($after -ne $before) -or $Force.IsPresent
}

if (-not $changed) {
  Write-DeployLog "Nada novo no Git. Saindo (use -Force para aplicar SQL/npm mesmo assim)."
  Write-DeployLog "=== FIM (noop) ==="
  exit 0
}

# Novidade do painel: primeira seção de docs/NOVIDADES.md. Se faltar, usa o assunto dos commits.
$novidadeTitulo = "Atualização {0}" -f (Get-Date -Format "dd/MM/yyyy HH:mm")
$novidadeCorpo = ""
$novidadeTipo = "CORRECAO"
$novidadesPath = Join-Path $DeployRoot "docs\NOVIDADES.md"
if (Test-Path $novidadesPath) {
  $md = Get-Content -Path $novidadesPath -Raw -Encoding UTF8
  $sec = [regex]::Match($md, '(?s)\r?\n##\s+([^\r\n]+)\r?\n(.*?)(?=\r?\n##\s|\z)')
  if ($sec.Success) {
    $novidadeTitulo = $sec.Groups[1].Value.Trim()
    $novidadeCorpo = $sec.Groups[2].Value.Trim()
    if ($novidadeCorpo -match 'NOVIDADE') { $novidadeTipo = 'NOVIDADE' }
  }
}
if (-not $novidadeCorpo) {
  $commitRange = if ($after -ne $before) { "$before..$after" } else { "-1" }
  $logLines = @(git log $commitRange --pretty=format:"• %s" 2>$null)
  if (-not $logLines -or $logLines.Count -eq 0) {
    $logLines = @((git log -1 --pretty=format:"• %s"))
  }
  $novidadeCorpo = ($logLines | Select-Object -First 15) -join "`n"
}
$shortHash = $after.Substring(0, [Math]::Min(7, $after.Length))

# --- PGPASSWORD ---
if ($DbPassword) {
  $env:PGPASSWORD = $DbPassword
} elseif (-not $env:PGPASSWORD) {
  Write-DeployLog "PGPASSWORD vazio — psql pode pedir senha interativa (Agendador precisa da env)." "WARN"
}

function Invoke-PsqlFile {
  param([string]$SqlFile)
  $args = @(
    "-h", $DbHost,
    "-p", $DbPort,
    "-U", $DbUser,
    "-d", $DbName,
    "-v", "ON_ERROR_STOP=1",
    "-f", $SqlFile
  )
  Write-DeployLog "psql -f $(Split-Path -Leaf $SqlFile)"
  if ($DryRun) { return }
  & $PsqlExe @args
  if ($LASTEXITCODE -ne 0) {
    throw "psql falhou em $SqlFile (exit $LASTEXITCODE)"
  }
}

function Invoke-PsqlQuery {
  param([string]$Sql)
  $args = @(
    "-h", $DbHost,
    "-p", $DbPort,
    "-U", $DbUser,
    "-d", $DbName,
    "-v", "ON_ERROR_STOP=1",
    "-t", "-A",
    "-c", $Sql
  )
  if ($DryRun) {
    Write-DeployLog "DryRun SQL: $Sql"
    return ""
  }
  $out = & $PsqlExe @args 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "psql -c falhou: $out"
  }
  return ($out | Out-String).Trim()
}

# --- Bootstrap tabelas de deploy/novidades ---
if (-not (Test-Path $BootstrapSql)) {
  throw "Script bootstrap não encontrado: $BootstrapSql"
}
Invoke-PsqlFile -SqlFile $BootstrapSql
if (-not $DryRun) {
  Invoke-PsqlQuery -Sql @"
INSERT INTO "SISTEMA_DEPLOY_SCRIPT" ("ARQUIVO", "COMMIT_HASH", "OBS")
VALUES ('sistema_novidades_deploy_postgres.sql', '$shortHash', 'bootstrap')
ON CONFLICT ("ARQUIVO") DO NOTHING;
"@
}

# --- Manifest SQL ---
if (-not (Test-Path $ManifestPath)) {
  throw "Manifest não encontrado: $ManifestPath"
}
$manifestFiles = Get-Content $ManifestPath -Encoding UTF8 |
  ForEach-Object { $_.Trim() } |
  Where-Object { $_ -and -not $_.StartsWith("#") }

foreach ($file in $manifestFiles) {
  $full = Join-Path $ScriptsDir $file
  if (-not (Test-Path $full)) {
    throw "Script do manifest não existe: $full"
  }
  $already = Invoke-PsqlQuery -Sql "SELECT 1 FROM `"SISTEMA_DEPLOY_SCRIPT`" WHERE `"ARQUIVO`" = '$file' LIMIT 1;"
  if ($already -eq "1") {
    Write-DeployLog "SQL já aplicado: $file"
    continue
  }
  Write-DeployLog "Aplicando SQL novo: $file"
  Invoke-PsqlFile -SqlFile $full
  if (-not $DryRun) {
    $escObs = "manifest"
    Invoke-PsqlQuery -Sql @"
INSERT INTO "SISTEMA_DEPLOY_SCRIPT" ("ARQUIVO", "COMMIT_HASH", "OBS")
VALUES ('$file', '$shortHash', '$escObs')
ON CONFLICT ("ARQUIVO") DO NOTHING;
"@
  }
}

# --- npm install ---
Write-DeployLog "npm install (backend)"
if (-not $DryRun) {
  Push-Location $BackendDir
  try {
    npm install --no-fund --no-audit 2>&1 | ForEach-Object { Write-DeployLog "npm: $_" }
    if ($LASTEXITCODE -ne 0) { throw "npm install falhou (exit $LASTEXITCODE)" }
  } finally {
    Pop-Location
  }
}

# --- Publicar novidade (arquivo temp evita escape quebrado) ---
Write-DeployLog "Publicando novidade: $novidadeTitulo"
if (-not $DryRun) {
  $tituloSql = $novidadeTitulo.Replace("'", "''")
  $corpoSql = $novidadeCorpo.Replace("'", "''").Replace("`r`n", "`n").Replace("`n", "\n").Replace("`r", "\n")
  if ($corpoSql.Length -gt 3500) { $corpoSql = $corpoSql.Substring(0, 3500) + "..." }
  $tmpSql = Join-Path $env:TEMP ("atlas_novidade_{0}.sql" -f $shortHash)
  @(
    'INSERT INTO "SISTEMA_NOVIDADE" ("TIPO", "TITULO", "CORPO", "COMMIT_HASH", "FG_PUBLICADO", "SGUSUARIO")',
    'VALUES (',
    "  '$novidadeTipo',",
    "  '$tituloSql',",
    "  E'$corpoSql',",
    "  '$shortHash',",
    "  'S',",
    "  'deploy'",
    ');'
  ) -join "`n" | Set-Content -Path $tmpSql -Encoding UTF8
  try {
    Invoke-PsqlFile -SqlFile $tmpSql
  } finally {
    Remove-Item -Force $tmpSql -ErrorAction SilentlyContinue
  }
}

# --- Restart ---
if ($SkipRestart) {
  Write-DeployLog "SkipRestart: Node NÃO reiniciado."
} elseif (-not $RestartCommand) {
  Write-DeployLog "RestartCommand vazio em deploy.config.ps1 — reinicie o Node manualmente!" "WARN"
} else {
  Write-DeployLog "Reiniciando: $RestartCommand"
  if (-not $DryRun) {
    Invoke-Expression $RestartCommand
    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
      throw "RestartCommand falhou (exit $LASTEXITCODE)"
    }
  }
}

Write-DeployLog "=== FIM OK (commit $shortHash) ==="
exit 0
