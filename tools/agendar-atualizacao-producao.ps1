#Requires -Version 5.1
<#
.SYNOPSIS
  Registra (ou atualiza) tarefas do Windows: atualização Atlas Cargo às 12:00 e 23:59.

.DESCRIPTION
  Execute UMA VEZ no servidor de produção, como Administrador:
    powershell -ExecutionPolicy Bypass -File .\tools\agendar-atualizacao-producao.ps1

  Remove:
    powershell -ExecutionPolicy Bypass -File .\tools\agendar-atualizacao-producao.ps1 -Remove
#>
[CmdletBinding()]
param(
  [switch]$Remove,
  [string]$TaskUser = "",           # ex.: DOMINIO\usuario (vazio = usuário atual)
  [string]$DeployRoot = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $DeployRoot) {
  $DeployRoot = Split-Path -Parent $ScriptDir
}
$UpdateScript = Join-Path $ScriptDir "atualizar-producao.ps1"
if (-not (Test-Path $UpdateScript)) {
  throw "Não encontrado: $UpdateScript"
}

$taskNames = @(
  "AtlasCargo-Atualizar-1200",
  "AtlasCargo-Atualizar-2359"
)

if ($Remove) {
  foreach ($n in $taskNames) {
    schtasks /Delete /TN $n /F 2>$null | Out-Null
    Write-Host "Removida (se existia): $n"
  }
  exit 0
}

# Comando: PowerShell não interativo
$psExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$arg = "-NoProfile -ExecutionPolicy Bypass -File `"$UpdateScript`""

function Register-AtlasTask {
  param([string]$Name, [string]$TimeHhMm)
  # /ST HH:mm — diário
  $createArgs = @(
    "/Create", "/F",
    "/TN", $Name,
    "/TR", "`"$psExe`" $arg",
    "/SC", "DAILY",
    "/ST", $TimeHhMm,
    "/RL", "HIGHEST"
  )
  if ($TaskUser) {
    $createArgs += @("/RU", $TaskUser)
    Write-Host "Tarefa $Name como $TaskUser — o Agendador pedirá a senha se necessário."
  }
  & schtasks @createArgs
  if ($LASTEXITCODE -ne 0) {
    throw "Falha ao criar tarefa $Name (exit $LASTEXITCODE). Rode o PowerShell como Administrador."
  }
  Write-Host "OK: $Name às $TimeHhMm"
}

Register-AtlasTask -Name "AtlasCargo-Atualizar-1200" -TimeHhMm "12:00"
Register-AtlasTask -Name "AtlasCargo-Atualizar-2359" -TimeHhMm "23:59"

Write-Host ""
Write-Host "Pronto. Confira: schtasks /Query /TN AtlasCargo-Atualizar-1200 /V /FO LIST"
Write-Host "Configure PGPASSWORD (ou senha em tools/deploy.config.ps1) e RestartCommand no deploy.config.ps1."
Write-Host "Teste manual: powershell -File `"$UpdateScript`" -Force"
