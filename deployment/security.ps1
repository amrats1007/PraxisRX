$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest

function Assert-DeploymentAdministrator {
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Deployment requires an OS-elevated Administrator' }
}
function Get-PrivateDescriptor([bool]$Folder,[bool]$ServiceRead=$false,[string]$ServiceAccount='NT SERVICE\PraxisRX') {
    $acl=if($Folder){[Security.AccessControl.DirectorySecurity]::new()}else{[Security.AccessControl.FileSecurity]::new()}
    $acl.SetOwner([Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))
    $acl.SetAccessRuleProtection($true,$false)
    # Suppress implicit WRITE_DAC for future children whose default owner may
    # be the shared base account; only explicit service SID/admin rights apply.
    $entries=@(@('S-1-5-18','FullControl'),@('S-1-5-32-544','FullControl'),@('S-1-3-4','ReadPermissions'))
    if($ServiceRead){
        # Resolve the created service account through Windows, never derive SIDs.
        $serviceSID=([Security.Principal.NTAccount]::new($ServiceAccount)).Translate([Security.Principal.SecurityIdentifier]).Value
        $entries+=,@($serviceSID,'ReadAndExecute')
    }
    foreach($entry in $entries){
        $sid=[Security.Principal.SecurityIdentifier]::new($entry[0]);$inherit=if($Folder){'ContainerInherit, ObjectInherit'}else{'None'}
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,$entry[1],$inherit,'None','Allow'))
    }
    return $acl
}
function Protect-DeploymentPath([string]$Path,[bool]$Folder,[bool]$ServiceRead=$false,[string]$ServiceAccount='NT SERVICE\PraxisRX') {
    $item=Get-Item -LiteralPath $Path -Force
    if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'Reparse deployment paths are forbidden'}
    Set-Acl -LiteralPath $Path -AclObject (Get-PrivateDescriptor $Folder $ServiceRead $ServiceAccount)
}
function Assert-PrivateInstallationDirectory([string]$Directory) {
    $root=[Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)
    $absolute=[IO.Path]::GetFullPath($Directory)
    if(-not [String]::Equals([IO.Path]::GetDirectoryName($absolute),$root,[StringComparison]::OrdinalIgnoreCase)){throw 'Use a dedicated immediate child of Windows Program Files'}
    if(Test-Path -LiteralPath $absolute){
        $item=Get-Item -LiteralPath $absolute -Force
        if(-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'Dedicated ordinary installation directory required'}
    }
    return $absolute
}
function Initialize-PrivateFileAPI {
    if('PraxisRXDeploymentFile' -as [type]){return}
    Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class PraxisRXDeploymentFile {
  [StructLayout(LayoutKind.Sequential)] struct SA { public uint Length; public IntPtr Descriptor; public int Inherit; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern SafeFileHandle CreateFile(string path,uint access,uint share,ref SA sa,uint creation,uint flags,IntPtr template);
  public static FileStream Create(string path,byte[] descriptor) {
    IntPtr p=Marshal.AllocHGlobal(descriptor.Length);
    try {
      Marshal.Copy(descriptor,0,p,descriptor.Length);
      SA sa=new SA{Length=(uint)Marshal.SizeOf(typeof(SA)),Descriptor=p,Inherit=0};
      SafeFileHandle h=CreateFile(path,0x40000000,0,ref sa,1,0x80,IntPtr.Zero);
      if(h.IsInvalid){h.Dispose();throw new IOException("Private file creation failed");}
      return new FileStream(h,FileAccess.Write);
    } finally { Marshal.FreeHGlobal(p); }
  }
}
'@
}
function Copy-DeploymentBytes([string]$Source,[IO.Stream]$Destination) {
    # Pin source bytes during copying; neither write nor delete sharing is granted.
    $inputStream=[IO.File]::Open($Source,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try{$inputStream.CopyTo($Destination);$Destination.Flush()}finally{$inputStream.Dispose()}
}
function Copy-VerifiedDeploymentFile([string]$Source,[string]$Destination,[string]$ExpectedSHA256,[bool]$ServiceRead=$false) {
    if($ExpectedSHA256 -notmatch '^[A-Fa-f0-9]{64}$'){throw 'Trusted SHA256 is required'}
    Initialize-PrivateFileAPI
    $descriptor=(Get-PrivateDescriptor $false $ServiceRead).GetSecurityDescriptorBinaryForm()
    $stream=[PraxisRXDeploymentFile]::Create($Destination,$descriptor)
    try{Copy-DeploymentBytes $Source $stream}finally{$stream.Dispose()}
    Assert-DeploymentHash $Destination $ExpectedSHA256
    return $Destination
}
function Assert-DeploymentHash([string]$Path,[string]$ExpectedSHA256) {
    if((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $ExpectedSHA256){throw 'Protected staged file does not match trusted SHA256'}
}
function Remove-DeploymentStage([string]$Stage,[string]$ApplicationDirectory) {
    $absolute=[IO.Path]::GetFullPath($Stage);$parent=[IO.Path]::GetFullPath($ApplicationDirectory)
    if(-not [String]::Equals([IO.Path]::GetDirectoryName($absolute),$parent,[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($absolute) -notmatch '^\.deployment-[a-f0-9]{32}$'){throw 'Unsafe staging cleanup path'}
    if(Test-Path -LiteralPath $absolute){
        $item=Get-Item -LiteralPath $absolute -Force
        if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'Reparse staging cleanup forbidden'}
        Remove-Item -LiteralPath $absolute -Recurse -Force
    }
}
