param([Parameter(Mandatory)][string]$Executable, [Parameter(Mandatory)][string]$NewExecutable, [Parameter(Mandatory)][string]$ExpectedSHA256, [Parameter(Mandatory)][string]$Config, [Parameter(Mandatory)][string]$BackupArchive)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'security.ps1')
Assert-DeploymentAdministrator
$current=(Resolve-Path -LiteralPath $Executable).Path
$replacement=(Resolve-Path -LiteralPath $NewExecutable).Path
$configuration=(Resolve-Path -LiteralPath $Config).Path
$appDirectory=Assert-PrivateInstallationDirectory ([IO.Path]::GetDirectoryName($current))
if($current -eq $replacement -or $ExpectedSHA256 -notmatch '^[A-Fa-f0-9]{64}$'){throw 'Separate replacement binary and trusted release SHA256 required'}
if(Test-Path -LiteralPath $BackupArchive){throw 'Portable backup output must be new'}
$hasGuard=$null -ne (Get-Service -Name PraxisRXStorageGuard -ErrorAction SilentlyContinue)
$serviceNames=@('PraxisRX')
if($hasGuard){$serviceNames+='PraxisRXStorageGuard'}
foreach($name in $serviceNames){
    $service=Get-CimInstance -ClassName Win32_Service -Filter "Name='$name'"
    $expected='"'+$current+'"'
    if($null -eq $service -or -not $service.PathName.StartsWith($expected,[StringComparison]::OrdinalIgnoreCase)){throw 'Selected executable must match every installed clinic service'}
}
Protect-DeploymentPath $appDirectory $true $true
Protect-DeploymentPath $current $false $true
$stage=Join-Path $appDirectory ('.deployment-'+[Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
Protect-DeploymentPath $stage $true $false
$old=$current+'.rollback-'+[Guid]::NewGuid().ToString('N')
$stopped=$false;$published=$false
try {
    $staged=Copy-VerifiedDeploymentFile $replacement (Join-Path $stage 'clinic-server.exe') $ExpectedSHA256
    # Never execute the caller-writable download/staging source.
    & $staged version; if($LASTEXITCODE -ne 0){throw 'Verified protected replacement cannot run'}
    & $current stop; if($LASTEXITCODE -ne 0){throw 'Cannot stop clinic service'}
    (Get-Service -Name PraxisRX).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(30))
    $stopped=$true
    if($hasGuard){
        Stop-Service -Name PraxisRXStorageGuard
        (Get-Service -Name PraxisRXStorageGuard).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(30))
    }
    & $current export --config $configuration --out $BackupArchive
    if($LASTEXITCODE -ne 0 -or -not(Test-Path -LiteralPath $BackupArchive)){throw 'Fresh encrypted backup failed; original executable remains'}
    Assert-DeploymentHash $staged $ExpectedSHA256
    Move-Item -LiteralPath $current -Destination $old
    try {
        Move-Item -LiteralPath $staged -Destination $current
        $published=$true
        Protect-DeploymentPath $current $false $true
        # Verify the actual published bytes immediately before privileged startup.
        Assert-DeploymentHash $current $ExpectedSHA256
        if($hasGuard){Start-Service -Name PraxisRXStorageGuard}
        & $current start; if($LASTEXITCODE -ne 0){throw 'Replacement startup failed'}
        (Get-Service -Name PraxisRX).WaitForStatus('Running',[TimeSpan]::FromSeconds(45))
    } catch {
        Stop-Service -Name PraxisRX -ErrorAction SilentlyContinue
        if($hasGuard){Stop-Service -Name PraxisRXStorageGuard -ErrorAction SilentlyContinue}
        (Get-Service -Name PraxisRX).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(30))
        if($hasGuard){(Get-Service -Name PraxisRXStorageGuard).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(30))}
        if($published -and (Test-Path -LiteralPath $current)){Remove-Item -LiteralPath $current}
        Move-Item -LiteralPath $old -Destination $current
        throw
    }
} finally {
    try {Remove-DeploymentStage $stage $appDirectory} finally {
        if($stopped){
            if($hasGuard -and (Get-Service -Name PraxisRXStorageGuard).Status -eq 'Stopped'){Start-Service -Name PraxisRXStorageGuard}
            if((Get-Service -Name PraxisRX).Status -eq 'Stopped'){Start-Service -Name PraxisRX}
        }
    }
}
Write-Output "Upgrade running; prior executable retained: $old. Keep the encrypted archive and recovery package. An incompatible schema rollback requires explicit restore into an empty directory."
