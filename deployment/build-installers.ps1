param([string]$OutputDirectory = (Join-Path $PSScriptRoot '..\bin\installers'), [ValidateSet('amd64','386')][string[]]$Architectures = @('amd64','386'))
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$outputPath = [IO.Path]::GetFullPath($OutputDirectory)
if (-not $outputPath.StartsWith($projectRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Installer output must stay inside this checkout' }
$previousArchitecture=$env:GOARCH
Push-Location $projectRoot
try {
    $env:GOTOOLCHAIN='local'; $env:CGO_ENABLED='0'; $env:GOOS='windows'
    if ((& go version) -notmatch 'go1\.27\.1 ') { throw 'Use the pinned Go 1.27.1 toolchain' }
    [void][IO.Directory]::CreateDirectory($outputPath)
    & (Join-Path $projectRoot 'tools\generate-notices.ps1')
    Push-Location web
    try {
        if (-not (Test-Path -LiteralPath node_modules)) { & npm.cmd ci; if ($LASTEXITCODE -ne 0) { throw 'Locked frontend dependency install failed' } }
        & npm.cmd run build; if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
    } finally { Pop-Location }
    $env:GOARCH='amd64'
    & go test ./... -count=1 -timeout=180s; if ($LASTEXITCODE -ne 0) { throw 'Native verification failed' }
    & go vet ./...; if ($LASTEXITCODE -ne 0) { throw 'Native static analysis failed' }
    $resourceTool=Join-Path $outputPath 'embed-manifest.exe'
    & go build -trimpath -o $resourceTool ./tools/embed-manifest; if ($LASTEXITCODE -ne 0) { throw 'Manifest tool build failed' }
    $payloadDirectory=Join-Path $projectRoot 'cmd\clinic-setup\payload'
    [void][IO.Directory]::CreateDirectory($payloadDirectory)
    $payloadPath=Join-Path $payloadDirectory 'payload.zip'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $releases=@()
    foreach ($architecture in $Architectures) {
        $env:GOARCH=$architecture
        $label=if ($architecture -eq '386') {'x86'} else {'x64'}
        if ($architecture -eq '386') {
            & go test ./... -count=1 -timeout=180s
            if ($LASTEXITCODE -ne 0) { throw '32-bit native verification failed' }
            & go vet ./...
            if ($LASTEXITCODE -ne 0) { throw '32-bit native static analysis failed' }
        }
        $releaseDirectory=Join-Path $outputPath $label
        [void][IO.Directory]::CreateDirectory($releaseDirectory)
        $binary=Join-Path $releaseDirectory 'clinic-server.exe'
        & go build -trimpath -ldflags '-s -w' -o $binary ./cmd/clinic-server
        if ($LASTEXITCODE -ne 0) { throw ('Server build failed for '+$label) }
        $version=& $binary version
        if ($LASTEXITCODE -ne 0) { throw ('Built server cannot run: '+$label) }
        $release=@{version=$version;sha256=(Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash;architecture=$architecture;go=(& go version);cgo='0';builtAt=[DateTime]::UtcNow.ToString('o')}
        $release | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $releaseDirectory 'release.json') -Encoding utf8
        Copy-Item -LiteralPath (Join-Path $projectRoot 'web\public\THIRD-PARTY-NOTICES.txt') -Destination (Join-Path $releaseDirectory 'third-party-notices.txt') -Force
        # A generated source payload is rebuilt for each architecture; never
        # reuse a ZIP from a preceding architecture or embed patient material.
        if (Test-Path -LiteralPath $payloadPath) { Remove-Item -LiteralPath $payloadPath }
        $zip=[IO.Compression.ZipFile]::Open($payloadPath,[IO.Compression.ZipArchiveMode]::Create)
        try {
            foreach ($name in @('clinic-server.exe','release.json','third-party-notices.txt')) {
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $releaseDirectory $name),$name,[IO.Compression.CompressionLevel]::Optimal)
            }
        } finally { $zip.Dispose() }
        $setup=Join-Path $outputPath ('PraxisRX-Setup-'+$label+'.exe')
        & go build -tags bundled -trimpath -ldflags '-s -w -H=windowsgui' -o $setup ./cmd/clinic-setup
        if ($LASTEXITCODE -ne 0) { throw ('Bundled installer build failed for '+$label) }
        & $resourceTool $setup (Join-Path $PSScriptRoot 'setup.manifest')
        if ($LASTEXITCODE -ne 0) { throw ('Installer manifest publication failed for '+$label) }
        $digest=(Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash
        ($digest+'  '+[IO.Path]::GetFileName($setup)) | Set-Content -LiteralPath ($setup+'.sha256') -Encoding ascii
        $releases+=@{architecture=$architecture;installer=[IO.Path]::GetFileName($setup);sha256=$digest;serverSha256=$release.sha256;version=$version}
        Write-Output ('Built automatic '+$label+' installer: '+$setup)
    }
    @{product='PraxisRX Pediatrics';builtAt=[DateTime]::UtcNow.ToString('o');releases=$releases} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $outputPath 'installers.json') -Encoding utf8
} finally { $env:GOARCH=$previousArchitecture; Pop-Location }
