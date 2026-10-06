param([Parameter(Mandatory)][string]$Cloudflared, [Parameter(Mandatory)][string]$ExpectedSHA256, [Parameter(Mandatory)][string]$RuntimeConfig, [Parameter(Mandatory)][string]$CredentialFile)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'security.ps1')
Assert-DeploymentAdministrator
if(Get-Service -Name cloudflared -ErrorAction SilentlyContinue){throw 'Existing cloudflared service is not overwritten'}
$source=(Resolve-Path -LiteralPath $Cloudflared).Path
$config=Get-Content -LiteralPath $RuntimeConfig -Raw | ConvertFrom-Json
$staff=[Uri]$config.staffOrigin;$guardian=[Uri]$config.guardianOrigin
if($staff.Scheme -ne 'https' -or $guardian.Scheme -ne 'https' -or $staff.Host -eq $guardian.Host -or $staff.AbsolutePath -ne '/' -or $guardian.AbsolutePath -ne '/' -or $staff.Query -or $guardian.Query -or $staff.UserInfo -or $guardian.UserInfo){throw 'Distinct staff and guardian HTTPS hostnames are required'}
foreach($listener in @($config.remoteStaffListen,$config.remoteGuardianListen)){if($listener -notmatch '^127\.0\.0\.1:([0-9]{1,5})$' -or [int]$Matches[1] -lt 1 -or [int]$Matches[1] -gt 65535){throw 'Dedicated loopback listener origins required'}}
if($config.remoteStaffListen -eq $config.remoteGuardianListen){throw 'Separate listener ports required'}
$programFiles=[Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)
$appDirectory=Assert-PrivateInstallationDirectory (Join-Path $programFiles 'PraxisRXCloudflared')
$programData=[Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
$namespace=Join-Path $programData 'PraxisRX';$protected=Join-Path $namespace 'tunnel'
if(Test-Path -LiteralPath $protected){throw 'Tunnel credential directory must be new'}
if(Test-Path -LiteralPath $appDirectory){if(@(Get-ChildItem -LiteralPath $appDirectory -Force).Count){throw 'Tunnel executable directory must be new/empty'}}
[void][IO.Directory]::CreateDirectory($appDirectory)
Protect-DeploymentPath $appDirectory $true $false
[void][IO.Directory]::CreateDirectory($namespace)
Protect-DeploymentPath $namespace $true $false
[void][IO.Directory]::CreateDirectory($protected)
Protect-DeploymentPath $protected $true $false
$stage=Join-Path $appDirectory ('.deployment-'+[Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
Protect-DeploymentPath $stage $true $false
$created=$false
try {
    $staged=Copy-VerifiedDeploymentFile $source (Join-Path $stage 'cloudflared.exe') $ExpectedSHA256
    & $staged version;if($LASTEXITCODE -ne 0){throw 'Verified protected cloudflared cannot run'}
    $binary=Join-Path $appDirectory 'cloudflared.exe'
    Move-Item -LiteralPath $staged -Destination $binary
    Protect-DeploymentPath $binary $false $false
    Assert-DeploymentHash $binary $ExpectedSHA256
    Initialize-PrivateFileAPI
    $credentialPath=Join-Path $protected 'credentials.json'
    $stream=[PraxisRXDeploymentFile]::Create($credentialPath,(Get-PrivateDescriptor $false $false).GetSecurityDescriptorBinaryForm())
    try{Copy-DeploymentBytes (Resolve-Path -LiteralPath $CredentialFile).Path $stream}finally{$stream.Dispose()}
    # Parse only protected copied bytes; caller-path changes cannot alter configuration.
    try{$credentials=Get-Content -LiteralPath $credentialPath -Raw | ConvertFrom-Json}catch{throw 'Invalid named-tunnel credential JSON; contents withheld'}
    if($credentials.TunnelID -notmatch '^[a-fA-F0-9-]{36}$' -or -not $credentials.TunnelSecret){throw 'Existing named-tunnel credential JSON required'}
    $yaml=Join-Path $protected 'config.yml';$credentialYAML=$credentialPath.Replace("'","''")
    $yamlText=@"
tunnel: $($credentials.TunnelID)
credentials-file: '$credentialYAML'
ingress:
  - hostname: $($staff.Host)
    service: http://$($config.remoteStaffListen)
  - hostname: $($guardian.Host)
    service: http://$($config.remoteGuardianListen)
  - service: http_status:404
"@
    $stream=[PraxisRXDeploymentFile]::Create($yaml,(Get-PrivateDescriptor $false $false).GetSecurityDescriptorBinaryForm())
    try{$bytes=[Text.Encoding]::ASCII.GetBytes($yamlText);$stream.Write($bytes,0,$bytes.Length);$stream.Flush()}finally{$stream.Dispose()}
    Assert-DeploymentHash $binary $ExpectedSHA256
    & $binary --config $yaml tunnel ingress validate
    if($LASTEXITCODE -ne 0){throw 'Tunnel ingress validation failed; no service installed'}
    & $binary service install
    if($LASTEXITCODE -ne 0){throw 'Native cloudflared service installation failed'}
    $created=$true
    # Stop any installer-started instance before changing identity/SID and ACLs.
    Stop-Service -Name cloudflared -ErrorAction SilentlyContinue
    (Get-Service -Name cloudflared).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(30))
    Set-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Services\cloudflared' -Name ImagePath -Value ('"'+$binary+'" --no-autoupdate --config "'+$yaml+'" tunnel run')
    & sc.exe config cloudflared 'obj=' 'NT AUTHORITY\LocalService' 'start=' 'auto' | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Restricted tunnel service configuration failed'}
    & sc.exe sidtype cloudflared unrestricted | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Dedicated tunnel service SID configuration failed'}
    foreach($directory in @($appDirectory,$protected)){Protect-DeploymentPath $directory $true $true 'NT SERVICE\cloudflared'}
    foreach($file in @($binary,$credentialPath,$yaml)){Protect-DeploymentPath $file $false $true 'NT SERVICE\cloudflared'}
    $namespaceACL=Get-PrivateDescriptor $true $true 'NT SERVICE\cloudflared'
    if(Get-Service -Name PraxisRX -ErrorAction SilentlyContinue){
        $clinicSID=([Security.Principal.NTAccount]::new('NT SERVICE\PraxisRX')).Translate([Security.Principal.SecurityIdentifier])
        $namespaceACL.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($clinicSID,'ReadAndExecute','ContainerInherit, ObjectInherit','None','Allow'))
    }
    Set-Acl -LiteralPath $namespace -AclObject $namespaceACL
    & sc.exe failure cloudflared 'reset=' '86400' 'actions=' 'restart/5000/restart/15000/restart/30000' | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Tunnel service recovery configuration failed'}
    Assert-DeploymentHash $binary $ExpectedSHA256
    Start-Service -Name cloudflared
    (Get-Service -Name cloudflared).WaitForStatus('Running',[TimeSpan]::FromSeconds(30))
} catch {
    if($created){Stop-Service -Name cloudflared -ErrorAction SilentlyContinue;& $binary service uninstall | Out-Null}
    throw
} finally {Remove-DeploymentStage $stage $appDirectory}
Write-Output 'Protected native tunnel service is running. Verify existing DNS routes and external portal isolation; no DNS changes were made.'
