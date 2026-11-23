# Places the pinned cloudflared connector for one architecture where the
# bundled server build embeds it (internal/tunnel/.local). The download, or an
# offline copy, is accepted only when its SHA256 matches cloudflared.lock.json.
param(
    [Parameter(Mandatory)][ValidateSet('amd64','386')][string]$Architecture,
    [string]$OfflineDirectory
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$lock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'cloudflared.lock.json') -Raw | ConvertFrom-Json
$asset = $lock.assets.$Architecture
if (-not $asset -or $asset.sha256 -notmatch '^[0-9a-fA-F]{64}$' -or $lock.version -notmatch '^[0-9A-Za-z.\-]+$') { throw "cloudflared lock has no pinned $Architecture asset" }
$target = Join-Path $root 'internal\tunnel\.local'
[void][IO.Directory]::CreateDirectory($target)
$destination = Join-Path $target "cloudflared-$Architecture.exe"
if ((Test-Path -LiteralPath $destination) -and (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -eq $asset.sha256.ToUpperInvariant()) {
    Set-Content -LiteralPath (Join-Path $target 'cloudflared.version') -Value $lock.version -Encoding ascii -NoNewline
    return
}
$staging = "$destination.download"
if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Force }
if ($OfflineDirectory) {
    Copy-Item -LiteralPath (Join-Path $OfflineDirectory $asset.file) -Destination $staging
} else {
    $url = $lock.source.Replace('{version}', $lock.version).Replace('{file}', $asset.file)
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $staging
}
$actual = (Get-FileHash -LiteralPath $staging -Algorithm SHA256).Hash
if ($actual -ne $asset.sha256.ToUpperInvariant()) { Remove-Item -LiteralPath $staging -Force; throw "cloudflared $Architecture digest mismatch" }
Move-Item -LiteralPath $staging -Destination $destination -Force
Set-Content -LiteralPath (Join-Path $target 'cloudflared.version') -Value $lock.version -Encoding ascii -NoNewline
