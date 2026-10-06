$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'security.ps1')
$base=Join-Path ([IO.Path]::GetTempPath()) ('praxisrx-deployment-test-'+[Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($base)
try {
    $source=Join-Path $base 'source.bin';$staged=Join-Path $base 'protected-stage.bin'
    [IO.File]::WriteAllText($source,'trusted approved release bytes')
    $hash=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
    $output=[IO.File]::Open($staged,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try{Copy-DeploymentBytes $source $output}finally{$output.Dispose()}
    Assert-DeploymentHash $staged $hash
    [IO.File]::WriteAllText($source,'attacker replacement after staging')
    Assert-DeploymentHash $staged $hash # Later caller-path changes cannot affect staged bytes.
    $rejected=$false;try{Assert-DeploymentHash $source $hash}catch{$rejected=$true}
    if(-not $rejected){throw 'Changed source accepted as verified release'}
    [IO.File]::WriteAllText($staged,'modified staged copy')
    $rejected=$false;try{Assert-DeploymentHash $staged $hash}catch{$rejected=$true}
    if(-not $rejected){throw 'Modified published/staged bytes accepted'}
    $rejected=$false;try{Remove-DeploymentStage $base $base}catch{$rejected=$true}
    if(-not $rejected){throw 'Cleanup accepted application root'}
    # Check native security-descriptor construction without applying host ACLs.
    $descriptor=Get-PrivateDescriptor $true $false
    if($descriptor.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne 'S-1-5-32-544' -or -not $descriptor.AreAccessRulesProtected){throw 'Administrative owner/private DACL missing'}
	# Exercise the native atomic-create API under this normal token with a
	# test-only current-user descriptor. Production uses Administrator ownership.
	Initialize-PrivateFileAPI
	$currentSID=[Security.Principal.WindowsIdentity]::GetCurrent().User
	$testACL=[Security.AccessControl.FileSecurity]::new()
	$testACL.SetOwner($currentSID);$testACL.SetAccessRuleProtection($true,$false)
	$testACL.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($currentSID,'FullControl','Allow'))
	$nativePath=Join-Path $base 'native-private.bin'
	$nativeStream=[PraxisRXDeploymentFile]::Create($nativePath,$testACL.GetSecurityDescriptorBinaryForm())
	try{$bytes=[Text.Encoding]::UTF8.GetBytes('private bytes');$nativeStream.Write($bytes,0,$bytes.Length)}finally{$nativeStream.Dispose()}
	$actualACL=Get-Acl -LiteralPath $nativePath
	if(-not $actualACL.AreAccessRulesProtected -or $actualACL.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $currentSID.Value){throw 'Native creation did not assign private descriptor atomically'}
	$rejected=$false;try{$unexpected=[PraxisRXDeploymentFile]::Create($nativePath,$testACL.GetSecurityDescriptorBinaryForm());$unexpected.Dispose()}catch{$rejected=$true}
	if(-not $rejected -or [IO.File]::ReadAllText($nativePath) -ne 'private bytes'){throw 'Atomic native creation overwrote existing bytes'}
	$scriptText=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'upgrade.ps1'))
	if($scriptText.Contains('& $replacement version')){throw 'Upgrade still executes caller-writable replacement before protected staging'}
	$tunnelText=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'install-cloudflared.ps1'))
	if($tunnelText.Contains('& $source ') -or -not $tunnelText.Contains('sc.exe sidtype cloudflared unrestricted') -or -not $tunnelText.Contains('Assert-DeploymentHash $binary $ExpectedSHA256')){throw 'Tunnel service lacks protected binary/SID checks'}
	if(([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'security.ps1'))).Contains('S-1-5-19')){throw 'Shared LocalService ACL grant remains'}
    Write-Output 'Staged bytes, hash rejection, safe cleanup, native atomic private creation and service SID source checks passed; no service/host ACL installation performed.'
} finally {
    $absolute=[IO.Path]::GetFullPath($base);$temp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if($absolute.StartsWith($temp,[StringComparison]::OrdinalIgnoreCase) -and [IO.Path]::GetFileName($absolute) -match '^praxisrx-deployment-test-[a-f0-9]{32}$'){Remove-Item -LiteralPath $absolute -Recurse -Force}
}
