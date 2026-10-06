param([Parameter(Mandatory)][string]$Executable, [Parameter(Mandatory)][string]$Config)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if (-not ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run the installer as Administrator' }
$binary=(Resolve-Path -LiteralPath $Executable).Path
$configuration=(Resolve-Path -LiteralPath $Config).Path
& $binary install --config $configuration
if ($LASTEXITCODE -ne 0) { throw 'Native storage/OS validation, ACL or service installation failed; newly created services were rolled back' }
& $binary start
if ($LASTEXITCODE -ne 0) { throw 'Service startup failed; inspect storage evidence and service logs before enabling remote access' }
$service=Get-Service -Name PraxisRX
$service.WaitForStatus('Running',[TimeSpan]::FromSeconds(45))
Write-Output 'PraxisRX is running. Complete cold-boot, LAN TLS and physical printing acceptance before clinical use.'
