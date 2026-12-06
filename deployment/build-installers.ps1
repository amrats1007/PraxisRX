param([string]$OutputDirectory = (Join-Path $PSScriptRoot '..\bin\installers'), [ValidateSet('amd64','386')][string[]]$Architectures = @('amd64','386'), [string]$CloudflaredDirectory)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$outputPath = [IO.Path]::GetFullPath($OutputDirectory)
if (-not $outputPath.StartsWith($projectRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Installer output must stay inside this checkout' }
$versionSource=[IO.File]::ReadAllText((Join-Path $projectRoot 'internal\platform\release_descriptor.go'))
$versionMatches=[regex]::Matches($versionSource,'(?m)^const ProductVersion = "([0-9]+\.[0-9]+\.[0-9]+)"\r?$')
if ($versionMatches.Count -ne 1) { throw 'Product version source must contain one explicit release constant' }
$productVersion=$versionMatches[0].Groups[1].Value
$previousArchitecture=$env:GOARCH
function Assert-PeArchitecture([string]$Path, [string]$Architecture) {
    $stream=[IO.File]::OpenRead($Path)
    $reader=[IO.BinaryReader]::new($stream)
    try {
        if ($stream.Length -lt 128 -or $reader.ReadUInt16() -ne 0x5a4d) { throw ('Invalid client DOS header: '+$Path) }
        $stream.Position=60
        $header=[long]$reader.ReadUInt32()
        if ($header -lt 64 -or $header+26 -gt $stream.Length) { throw ('Invalid client PE header offset: '+$Path) }
        $stream.Position=$header
        if ($reader.ReadUInt32() -ne 0x00004550) { throw ('Invalid client PE signature: '+$Path) }
        $machine=$reader.ReadUInt16()
        $expectedMachine=if ($Architecture -eq '386') {0x014c} else {0x8664}
        if ($machine -ne $expectedMachine) { throw ('Client architecture mismatch: '+$Path) }
        $stream.Position=$header+22
        $characteristics=$reader.ReadUInt16()
        if (($characteristics -band 0x0002) -eq 0 -or ($characteristics -band 0x2000) -ne 0) { throw ('Client must be a native executable: '+$Path) }
        $magic=$reader.ReadUInt16()
        $expectedMagic=if ($Architecture -eq '386') {0x010b} else {0x020b}
        if ($magic -ne $expectedMagic) { throw ('Client optional-header mismatch: '+$Path) }
    } finally { $reader.Dispose() }
}
Push-Location $projectRoot
try {
    # Same pinned toolchain selection as build.ps1 and development builds; 'local'
    # failed whenever the installed Go differed from go.mod's 1.27.4.
    $env:GOTOOLCHAIN='go1.27.4'; $env:CGO_ENABLED='0'; $env:GOOS='windows'
    if ((& go version) -notmatch 'go1\.27\.4 ') { throw 'Use the pinned Go 1.27.4 toolchain' }
    [void][IO.Directory]::CreateDirectory($outputPath)
    & (Join-Path $projectRoot 'tools\generate-notices.ps1')
    Push-Location web
    try {
        if (-not (Test-Path -LiteralPath node_modules)) { & npm.cmd ci; if ($LASTEXITCODE -ne 0) { throw 'Locked frontend dependency install failed' } }
        & npm.cmd run build; if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
    } finally { Pop-Location }
    $env:GOARCH='amd64'
    # Match Windows CI's limit for the longer integration-test packages.
    & go test ./... -count=1 -timeout=30m; if ($LASTEXITCODE -ne 0) { throw 'Native verification failed' }
    & go vet ./...; if ($LASTEXITCODE -ne 0) { throw 'Native static analysis failed' }
    $resourceTool=Join-Path $outputPath 'embed-manifest.exe'
    & go build -trimpath -o $resourceTool ./tools/embed-manifest; if ($LASTEXITCODE -ne 0) { throw 'Manifest tool build failed' }
    $payloadDirectory=Join-Path $projectRoot 'cmd\clinic-setup\payload'
    [void][IO.Directory]::CreateDirectory($payloadDirectory)
    $payloadPath=Join-Path $payloadDirectory 'payload.zip'
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    # Build both client architectures before any server/host installer. Every
    # host installer includes the same independent, public-only client payload.
    $clientDirectory=Join-Path $outputPath 'client-tools'
    [void][IO.Directory]::CreateDirectory($clientDirectory)
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'client-tools-README.txt') -Destination (Join-Path $clientDirectory 'README.txt') -Force
    $clientPayloadDirectory=Join-Path $projectRoot 'cmd\clinic-setup\.local'
    [void][IO.Directory]::CreateDirectory($clientPayloadDirectory)
    $clientPayloadPath=Join-Path $clientPayloadDirectory 'client-payload.zip'
    $clientHashes=@{version=1}
    $clientReleases=@()
    # Client launch requires elevation before any trust/network operation; the
    # OS elevation preserves arguments. Keep the common Windows/DPI settings.
    [xml]$clientManifest=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'setup.manifest') -Raw
    $clientManifest.SelectSingleNode('//*[local-name()="assemblyIdentity"]').SetAttribute('name','MiskTech.PraxisRX.ClientSetup')
    $clientManifest.SelectSingleNode('//*[local-name()="description"]').InnerText='PraxisRX Client Setup'
    $clientManifest.SelectSingleNode('//*[local-name()="requestedExecutionLevel"]').SetAttribute('level','requireAdministrator')
    $clientManifestPath=Join-Path $clientDirectory 'client.manifest'
    $clientManifest.Save($clientManifestPath)
    foreach ($clientArchitecture in @('386','amd64')) {
        $env:GOARCH=$clientArchitecture
        $clientLabel=if ($clientArchitecture -eq '386') {'x86'} else {'x64'}
        $clientName='PraxisRX-Client-Setup-windows-'+$clientLabel+'.exe'
        $clientExecutable=Join-Path $clientDirectory $clientName
        & go build -trimpath -ldflags '-s -w -H=windowsgui' -o $clientExecutable ./cmd/clinic-client-setup
        if ($LASTEXITCODE -ne 0) { throw ('Client build failed for '+$clientLabel) }
        & $resourceTool $clientExecutable $clientManifestPath
        if ($LASTEXITCODE -ne 0) { throw ('Client UAC/compatibility manifest publication failed for '+$clientLabel) }
        Assert-PeArchitecture $clientExecutable $clientArchitecture
        $clientHash=(Get-FileHash -LiteralPath $clientExecutable -Algorithm SHA256).Hash.ToLowerInvariant()
        $clientHashes[$clientLabel]=@{architecture=$clientArchitecture;sha256=$clientHash}
        ($clientHash+'  '+$clientName) | Set-Content -LiteralPath ($clientExecutable+'.sha256') -Encoding ascii
        $clientReleases+=@{architecture=$clientArchitecture;executable=$clientName;sha256=$clientHash;version=$productVersion}
    }
    $clientMetadataPath=Join-Path $clientDirectory 'client-executables.json'
    [IO.File]::WriteAllText($clientMetadataPath,($clientHashes | ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
    if (Test-Path -LiteralPath $clientPayloadPath) { Remove-Item -LiteralPath $clientPayloadPath }
    $clientZip=[IO.Compression.ZipFile]::Open($clientPayloadPath,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($clientMember in @('client-executables.json','PraxisRX-Client-Setup-windows-x86.exe','PraxisRX-Client-Setup-windows-x64.exe')) {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($clientZip,(Join-Path $clientDirectory $clientMember),$clientMember,[IO.Compression.CompressionLevel]::Optimal)
        }
    } finally { $clientZip.Dispose() }
    $releases=@()
    foreach ($architecture in $Architectures) {
        $env:GOARCH=$architecture
        $label=if ($architecture -eq '386') {'x86'} else {'x64'}
        if ($architecture -eq '386') {
            & go test ./... -count=1 -timeout=30m
            if ($LASTEXITCODE -ne 0) { throw '32-bit native verification failed' }
            & go vet ./...
            if ($LASTEXITCODE -ne 0) { throw '32-bit native static analysis failed' }
        }
        $releaseDirectory=Join-Path $outputPath $label
        [void][IO.Directory]::CreateDirectory($releaseDirectory)
        $binary=Join-Path $releaseDirectory 'clinic-server.exe'
        # The server embeds the pinned Cloudflare connector for internet access.
        $fetch=@{ Architecture = $architecture }
        if ($CloudflaredDirectory) { $fetch.OfflineDirectory = $CloudflaredDirectory }
        & (Join-Path $PSScriptRoot 'fetch-cloudflared.ps1') @fetch
        & go build -tags bundled -trimpath -ldflags '-s -w' -o $binary ./cmd/clinic-server
        if ($LASTEXITCODE -ne 0) { throw ('Server build failed for '+$label) }
        $version=& $binary version
        if ($LASTEXITCODE -ne 0) { throw ('Built server cannot run: '+$label) }
        $descriptor=(& $binary release-info | ConvertFrom-Json)
        if ($LASTEXITCODE -ne 0 -or $descriptor.version -ne $version -or $version -ne ('PraxisRX '+$productVersion) -or $descriptor.architecture -ne $architecture -or $descriptor.schemaVersion -ne 2 -or $descriptor.minSchemaVersion -ne 1 -or $descriptor.maxSchemaVersion -ne 2 -or $descriptor.updateProtocol -ne 1) { throw ('Built release descriptor mismatch: '+$label) }
        $release=@{version=$version;schemaVersion=$descriptor.schemaVersion;minSchemaVersion=$descriptor.minSchemaVersion;maxSchemaVersion=$descriptor.maxSchemaVersion;updateProtocol=$descriptor.updateProtocol;sha256=(Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash;architecture=$architecture;go=(& go version);cgo='0';builtAt=[DateTime]::UtcNow.ToString('o')}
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
        $releases+=@{architecture=$architecture;installer=[IO.Path]::GetFileName($setup);sha256=$digest;serverSha256=$release.sha256;clientX86Sha256=$clientHashes.x86.sha256;clientX64Sha256=$clientHashes.x64.sha256;version=$version}
        Write-Output ('Built automatic '+$label+' installer: '+$setup)
    }
    @{product='PraxisRX';builtAt=[DateTime]::UtcNow.ToString('o');releases=$releases;clients=$clientReleases} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $outputPath 'installers.json') -Encoding utf8
} finally { $env:GOARCH=$previousArchitecture; Pop-Location }
