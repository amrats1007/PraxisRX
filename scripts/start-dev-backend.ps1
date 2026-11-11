# Builds the current checkout before serving; never selects an old task binary.
param(
    [Parameter(Mandatory = $true)][string]$DataDirectory,
    [Parameter(Mandatory = $true)][string]$BackupDirectory
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$taskRepository = Split-Path -Parent $PSScriptRoot

function Resolve-DevelopmentPath([string]$path) {
    if (![IO.Path]::IsPathRooted($path)) { $path = Join-Path $taskRepository $path }
    $resolved = [IO.Path]::GetFullPath($path)
    if (!$resolved.StartsWith($taskRepository + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Development storage must stay inside this checkout.'
    }
    return $resolved
}

$taskData = Resolve-DevelopmentPath $DataDirectory
$taskBackup = Resolve-DevelopmentPath $BackupDirectory
if (!(Test-Path -LiteralPath (Join-Path $taskData 'clinic.db') -PathType Leaf)) {
    throw 'Existing development clinic.db not found. Check DataDirectory to avoid opening an empty clinic.'
}
if (!(Test-Path -LiteralPath $taskBackup -PathType Container)) { throw 'Existing backup directory not found.' }
if (@([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -eq 8080).Count) {
    throw 'Port 8080 is already in use. Stop the existing development backend before running this script.'
}

$taskBuild = Join-Path $taskRepository ('.local/dev/builds/' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($taskBuild)
$taskExecutable = Join-Path $taskBuild 'clinic-server.exe'
Push-Location $taskRepository
try {
    Push-Location (Join-Path $taskRepository 'web')
    try {
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed; backend was not started.' }
    } finally { Pop-Location }
    & go build -trimpath -o $taskExecutable ./cmd/clinic-server
    if ($LASTEXITCODE -ne 0) { throw 'Backend build failed; backend was not started.' }
    [pscustomobject]@{
        executable = $taskExecutable
        sha256 = (Get-FileHash -LiteralPath $taskExecutable -Algorithm SHA256).Hash
        builtAtUtc = [DateTime]::UtcNow.ToString('o')
        dataDir = $taskData
        backupDir = $taskBackup
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskBuild 'build.json') -Encoding UTF8
    Write-Host "Starting freshly built backend: $taskExecutable"
    & $taskExecutable serve --dev --data-dir $taskData --backup-dir $taskBackup --listen 127.0.0.1:8080
    if ($LASTEXITCODE -ne 0) { throw 'Development backend exited with an error.' }
} finally { Pop-Location }
