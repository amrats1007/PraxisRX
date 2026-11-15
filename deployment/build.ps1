param([string]$OutputDirectory = (Join-Path $PSScriptRoot '..\dist'))
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$outputPath = [IO.Path]::GetFullPath($OutputDirectory)
if (-not $outputPath.StartsWith($projectRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Build output must stay inside this checkout' }
Push-Location $projectRoot
try {
    $env:GOTOOLCHAIN = 'go1.27.4'; $env:CGO_ENABLED = '0'
    if ((& go version) -notmatch 'go1\.27\.4 ') { throw 'Use the pinned Go 1.27.4 toolchain' }
    & go mod download; if ($LASTEXITCODE -ne 0) { throw 'Go dependency download failed' }
    Push-Location web
    try { & npm.cmd ci; if ($LASTEXITCODE -ne 0) { throw 'Pinned frontend dependency install failed' } } finally { Pop-Location }
    & (Join-Path $projectRoot 'tools\generate-notices.ps1')
    Push-Location web
    try { & npm.cmd run build; if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' } } finally { Pop-Location }
    & go test ./... -count=1; if ($LASTEXITCODE -ne 0) { throw 'Native verification failed' }
    [void][IO.Directory]::CreateDirectory($outputPath)
    $binary = Join-Path $outputPath 'clinic-server.exe'
    & go build -trimpath -o $binary ./cmd/clinic-server; if ($LASTEXITCODE -ne 0) { throw 'Standalone binary build failed' }
    $manifest = @{ version = (& $binary version); sha256 = (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash; go = (& go version); cgo = '0'; builtAt = [DateTime]::UtcNow.ToString('o') }
    $manifest | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outputPath 'release.json') -Encoding UTF8
    Write-Output "Verified standalone release: $binary"
} finally { Pop-Location }
