$ErrorActionPreference = 'Stop'
$env:GOTOOLCHAIN = 'go1.27.4'
$notice = [Text.StringBuilder]::new()
[void]$notice.AppendLine('PraxisRX third-party component notices')
[void]$notice.AppendLine('Software attribution applies to PraxisRX code. Clinic branding and records belong to their respective rights holders. Third-party components retain their own licences. This inventory includes build/test dependencies as well as shipped components; Node and Office are not required on the clinic host.')
$missing = [Collections.Generic.List[string]]::new()
function Add-Notices([string]$label, [string]$directory) {
    $files = @(Get-ChildItem -LiteralPath $directory -File -ErrorAction SilentlyContinue | Where-Object Name -Match '^(LICENSE|LICENCE|COPYING|COPYRIGHT|NOTICE|OFL)([.-].*)?$')
    if ($files.Count -eq 0) {
        if ($label -like 'node_modules/@esbuild/*') { Add-Notices "$label (licence supplied by esbuild parent distribution)" (Join-Path (Get-Location) 'web/node_modules/esbuild'); return }
        if ($label -like 'node_modules/@rollup/*') { Add-Notices "$label (licence supplied by Rollup parent distribution)" (Join-Path (Get-Location) 'web/node_modules/rollup'); return }
        $missing.Add($label); return
    }
    [void]$notice.AppendLine("`n============================================================`n$label")
    foreach ($file in $files) { [void]$notice.AppendLine("`n$($file.Name)`n$([IO.File]::ReadAllText($file.FullName))") }
}
$modules = & go list -m -f '{{.Path}}|{{.Version}}|{{.Dir}}' all
if ($LASTEXITCODE -ne 0) { throw 'Could not read pinned Go modules' }
foreach ($module in $modules) {
    $parts = $module.Split('|')
    if ($parts[0] -eq 'github.com/misktech/praxisrx') { continue }
    if ($parts.Count -eq 3 -and $parts[2]) { Add-Notices "$($parts[0]) $($parts[1]) (Go)" $parts[2] }
}
$lockJson = Get-Content -LiteralPath 'web/package-lock.json' -Raw -Encoding utf8
if ($PSVersionTable.PSVersion.Major -ge 6) { $lock = $lockJson | ConvertFrom-Json -AsHashtable }
else {
    # Windows PowerShell 5.1 has no -AsHashtable and rejects the lockfile's empty root key.
    Add-Type -AssemblyName System.Web.Extensions
    $serializer = [Web.Script.Serialization.JavaScriptSerializer]::new(); $serializer.MaxJsonLength = [int]::MaxValue
    $lock = $serializer.DeserializeObject($lockJson)
}
foreach ($property in $lock.packages.GetEnumerator()) {
    if (-not $property.Key) { continue }
    $directory = Join-Path (Get-Location) ('web/' + $property.Key)
    if (Test-Path -LiteralPath $directory) { Add-Notices "$($property.Key) $($property.Value.version) (frontend/build)" $directory }
}
Get-ChildItem -LiteralPath 'internal/documents/fonts' -File -ErrorAction SilentlyContinue | Where-Object Name -Match '(LICENSE|OFL|NOTICE)' | ForEach-Object {
    [void]$notice.AppendLine("`n============================================================`nEmbedded document font: $($_.Name)`n$([IO.File]::ReadAllText($_.FullName))")
}
foreach ($assetLicense in @('cmd/clinic-setup/assets/fonts/NotoSansArabic-OFL.txt','cmd/clinic-setup/assets/fonts/Inter-OFL.txt','cmd/clinic-setup/assets/icons/LICENSE.txt')) {
    if (-not (Test-Path -LiteralPath $assetLicense)) { $missing.Add($assetLicense); continue }
    [void]$notice.AppendLine("`n============================================================`nEmbedded installer asset: $assetLicense`n$([IO.File]::ReadAllText((Join-Path (Get-Location) $assetLicense)))")
}
# The bundled server embeds the pinned Cloudflare connector for internet access.
$cloudflaredLock = Get-Content -LiteralPath 'deployment/cloudflared.lock.json' -Raw | ConvertFrom-Json
$cloudflaredLicense = 'deployment/third-party/cloudflared-LICENSE.txt'
if (-not (Test-Path -LiteralPath $cloudflaredLicense)) { $missing.Add($cloudflaredLicense) }
else { [void]$notice.AppendLine("`n============================================================`ncloudflared $($cloudflaredLock.version) (embedded connector, Copyright Cloudflare, Inc., https://github.com/cloudflare/cloudflared)`n$([IO.File]::ReadAllText((Join-Path (Get-Location) $cloudflaredLicense)))") }
if($missing.Count -gt 0){throw ('Missing component licence text: ' + (($missing | Sort-Object -Unique) -join ', '))}
[IO.File]::WriteAllText((Join-Path (Get-Location) 'web/public/THIRD-PARTY-NOTICES.txt'), $notice.ToString(), [Text.UTF8Encoding]::new($false))
