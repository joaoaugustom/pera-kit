$ErrorActionPreference = "Stop"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "Node.js não encontrado. Instale Node.js 18+ (https://nodejs.org) e execute novamente."
    exit 1
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
& node (Join-Path $ScriptDir "scripts\install.mjs") @args
exit $LASTEXITCODE
