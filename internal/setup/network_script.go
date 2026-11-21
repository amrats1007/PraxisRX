package setup

// No input is concatenated into executable source. Every operation receives a
// JSON request on stdin. Cmdlets are always scoped to one GUID-resolved adapter
// and IPv4. No firewall, discovery or endpoint-protection command is present.
const networkPowerShellScript = `
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$request=[Console]::In.ReadToEnd()|ConvertFrom-Json
function Adapter($guid) {
 $list=@(Get-NetAdapter -IncludeHidden | Where-Object {([guid]$_.InterfaceGuid).ToString() -eq ([guid]$guid).ToString()})
 if($list.Count -ne 1){throw 'Selected adapter is missing or ambiguous'}
 return $list[0]
}
function IPv4Addresses($store) {
 try { Get-NetIPAddress -AddressFamily IPv4 -PolicyStore $store }
 catch {
  if($_.CategoryInfo.Category -eq [System.Management.Automation.ErrorCategory]::ObjectNotFound -and $_.FullyQualifiedErrorId -ceq 'CmdletizationQuery_NotFound_AddressFamily,Get-NetIPAddress'){return}
  throw
 }
}
function IPv4Routes($store) {
 try { Get-NetRoute -AddressFamily IPv4 -PolicyStore $store }
 catch {
  if($_.CategoryInfo.Category -eq [System.Management.Automation.ErrorCategory]::ObjectNotFound -and $_.FullyQualifiedErrorId -ceq 'CmdletizationQuery_NotFound_AddressFamily,Get-NetRoute'){return}
  throw
 }
}
function IPv4Number($text) {
 $ip=$null
 if(![Net.IPAddress]::TryParse([string]$text,[ref]$ip) -or $ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork -or $ip.ToString() -cne [string]$text){return $null}
 $bytes=$ip.GetAddressBytes()
 if($bytes[0] -eq 0 -or $bytes[0] -ge 224 -or $bytes[0] -eq 127 -or ($bytes[0] -eq 169 -and $bytes[1] -eq 254)){return $null}
 return ([uint64]$bytes[0]*16777216+[uint64]$bytes[1]*65536+[uint64]$bytes[2]*256+[uint64]$bytes[3])
}
function RegistryGateways($values) {
 return @($values | Where-Object {$null -ne $_} | ForEach-Object {([string]$_).Trim()} | Where-Object {$_ -ne '' -and $_ -ne '0.0.0.0'})
}
function Snapshot($adapter) {
 $idx=[int]$adapter.ifIndex
 $profiles=@(Get-NetConnectionProfile | Where-Object {$_.InterfaceIndex -eq $idx})
 if($profiles.Count -ne 1){throw 'Selected adapter must have one identifiable network profile'}
 $profile=$profiles[0]
 if([string]::IsNullOrWhiteSpace([string]$profile.InstanceID)){throw 'Selected network profile lacks identity'}
 $iface=@(Get-NetIPInterface -AddressFamily IPv4 -PolicyStore ActiveStore | Where-Object {$_.InterfaceIndex -eq $idx})
 if($iface.Count -ne 1){throw 'IPv4 interface is missing or ambiguous'}
 $guid=([guid]$adapter.InterfaceGuid).ToString()
 $reg=Get-ItemProperty -LiteralPath ('HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\{'+$guid+'}')
 if($null -eq $reg.EnableDHCP){throw 'Persistent DHCP source cannot be inspected'}
 $dns=@(Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4)
 if($dns.Count -ne 1){throw 'IPv4 DNS evidence is missing or ambiguous'}
 $result=@{AdapterGUID=$guid;InterfaceIndex=$idx;DHCPEnabled=([string]$iface[0].Dhcp -eq 'Enabled');PersistentDHCPEnabled=([int]$reg.EnableDHCP -ne 0);DNSAutomatic=[string]::IsNullOrWhiteSpace([string]$reg.NameServer);DNSServers=@($dns[0].ServerAddresses);ProfileID=[string]$profile.InstanceID;ProfileName=[string]$profile.Name;Category=[string]$profile.NetworkCategory}
 if(($result.DHCPEnabled -or $result.PersistentDHCPEnabled) -and $null -ne (IPv4Number ([string]$reg.DhcpIPAddress))){$result.DHCPLease=@{Address=[string]$reg.DhcpIPAddress;Gateways=@(RegistryGateways $reg.DhcpDefaultGateway);ManualGateways=@(RegistryGateways $reg.DefaultGateway)}}
 foreach($store in @('ActiveStore','PersistentStore')) {
  $addresses=@(IPv4Addresses $store | Where-Object {$_.InterfaceIndex -eq $idx} | ForEach-Object {@{Address=[string]$_.IPAddress;PrefixLength=[int]$_.PrefixLength;PrefixOrigin=[string]$_.PrefixOrigin;SuffixOrigin=[string]$_.SuffixOrigin;SkipAsSource=[bool]$_.SkipAsSource}})
  $routes=@(IPv4Routes $store | Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0'} | ForEach-Object {@{NextHop=[string]$_.NextHop;Metric=[int]$_.RouteMetric;Protocol=[string]$_.Protocol}})
  if($store -eq 'ActiveStore'){$result.IPv4=$addresses;$result.Gateways=$routes}else{$result.PersistentIPv4=$addresses;$result.PersistentGateways=$routes}
 }
 return [pscustomobject]$result
}
function AddressKeys($list){return @($list | Where-Object {$_.PrefixOrigin -eq 'Manual'} | ForEach-Object {('{0}|{1}|{2}|{3}|{4}' -f $_.Address,$_.PrefixLength,$_.PrefixOrigin,$_.SuffixOrigin,$_.SkipAsSource)} | Sort-Object)}
function PlainRouteKeys($list){return @($list | Where-Object {$null -ne $_ -and $_.Protocol -ne 'Dhcp' -and $_.Protocol -ne 'RouterAdvertisement'} | ForEach-Object {('{0}|{1}|{2}' -f $_.NextHop,$_.Metric,$_.Protocol)} | Sort-Object)}
function LeaseGateways($s) {
 $lease=$s.DHCPLease
 if($null -eq $lease -or !$s.DHCPEnabled -or !$s.PersistentDHCPEnabled -or @($lease.ManualGateways).Count -ne 0){return @()}
 $address=IPv4Number $lease.Address
 if($null -eq $address -or @($lease.Gateways).Count -gt 16){return @()}
 $seen=@{}
 foreach($gateway in @($lease.Gateways)){if($null -eq (IPv4Number $gateway) -or $seen.ContainsKey([string]$gateway)){return @()};$seen[[string]$gateway]=$true}
 $prefix=@($s.IPv4|Where-Object {$_.Address -ceq $lease.Address -and $_.PrefixOrigin -eq 'Dhcp' -and $_.PrefixLength -ge 1 -and $_.PrefixLength -le 32})
 if($prefix.Count -ne 1){return @()}
 $mask=[uint64]4294967295-([uint64][Math]::Pow(2,32-[int]$prefix[0].PrefixLength)-1)
 $result=@()
 foreach($route in @($s.Gateways)){
  $hop=IPv4Number $route.NextHop
  if($null -eq $hop -or $route.Protocol -ne 'NetMgmt' -or $route.Metric -ne 0 -or $route.NextHop -ceq $lease.Address -or (($hop -band $mask) -ne ($address -band $mask))){continue}
  if(@($lease.Gateways|Where-Object {$_ -ceq $route.NextHop}).Count -eq 0 -or @($s.Gateways|Where-Object {$_.NextHop -ceq $route.NextHop}).Count -ne 1 -or @($s.PersistentGateways|Where-Object {$_.NextHop -ceq $route.NextHop}).Count -ne 0){continue}
  $result+=$route
 }
 return $result
}
function LeaseAddressReady($s) {
 return ($s.DHCPEnabled -and $s.PersistentDHCPEnabled -and $null -ne $s.DHCPLease -and $null -ne (IPv4Number $s.DHCPLease.Address) -and @($s.IPv4|Where-Object {$_.Address -ceq $s.DHCPLease.Address -and $_.PrefixOrigin -eq 'Dhcp'}).Count -eq 1)
}
function ManualRoutes($s,$name) {
 $candidates=@(LeaseGateways $s)
 return @($s.$name | Where-Object {
  $route=$_
  $route.Protocol -ne 'Dhcp' -and $route.Protocol -ne 'RouterAdvertisement' -and @($candidates|Where-Object {$_.NextHop -ceq $route.NextHop -and $_.Metric -eq $route.Metric -and $_.Protocol -eq $route.Protocol}).Count -eq 0
 })
}
function RouteKeys($s,$name){return @(PlainRouteKeys (ManualRoutes $s $name))}
function SameList($a,$b){return (($a -join [char]10) -ceq ($b -join [char]10))}
function SameDNS($a,$b){return ($a.DNSAutomatic -eq $b.DNSAutomatic -and ($a.DNSAutomatic -or (SameList @($a.DNSServers) @($b.DNSServers))))}
function SameState($a,$b) {
 if($a.AdapterGUID -ne $b.AdapterGUID -or $a.InterfaceIndex -lt 1 -or $b.InterfaceIndex -lt 1 -or $a.ProfileID -cne $b.ProfileID -or $a.ProfileName -cne $b.ProfileName -or $a.Category -ne $b.Category -or $a.DHCPEnabled -ne $b.DHCPEnabled -or $a.PersistentDHCPEnabled -ne $b.PersistentDHCPEnabled -or !(SameDNS $a $b)){return $false}
 if(!(SameList (AddressKeys $a.IPv4) (AddressKeys $b.IPv4)) -or !(SameList (AddressKeys $a.PersistentIPv4) (AddressKeys $b.PersistentIPv4)) -or !(SameList (RouteKeys $a 'Gateways') (RouteKeys $b 'Gateways')) -or !(SameList (RouteKeys $a 'PersistentGateways') (RouteKeys $b 'PersistentGateways'))){return $false}
 return $true
}
function Desired($before,$plan) {
 $s=$before|ConvertTo-Json -Depth 8|ConvertFrom-Json
 $s.DHCPEnabled=$false;$s.PersistentDHCPEnabled=$false;$s.DNSAutomatic=($null -eq $plan.DNS -or @($plan.DNS).Count -eq 0);$s.DNSServers=@($plan.DNS|Where-Object {$null -ne $_})
 foreach($name in @('IPv4','PersistentIPv4')){
  $items=@($s.$name|Where-Object {$_.PrefixOrigin -eq 'Manual'})
  if(@($items|Where-Object {$_.Address -eq $plan.IPv4}).Count -eq 0){$items+= [pscustomobject]@{Address=$plan.IPv4;PrefixLength=$plan.PrefixLength;PrefixOrigin='Manual';SuffixOrigin='Manual';SkipAsSource=$false}}
  $s.$name=$items
 }
 foreach($name in @('Gateways','PersistentGateways')){
  $items=@(ManualRoutes $before $name)
  if($plan.Gateway -and @($items|Where-Object {$_.NextHop -eq $plan.Gateway}).Count -eq 0){$items += [pscustomobject]@{NextHop=$plan.Gateway;Metric=256;Protocol='NetMgmt'}}
  $s.$name=$items
 }
 if($plan.MakePrivate -and $s.Category -eq 'Public'){$s.Category='Private'}
 return $s
}
function CandidateSurvivorKeys($current,$before,$name) {
 if($name -ne 'Gateways' -or ($current.DHCPEnabled -and $current.PersistentDHCPEnabled)){return $null}
 $candidates=@(LeaseGateways $before)
 if($candidates.Count -eq 0){return $null}
 $remaining=@();$seen=@{}
 foreach($route in @(ManualRoutes $current $name)){
  if(@($candidates|Where-Object {$_.NextHop -ceq $route.NextHop -and $_.Metric -eq $route.Metric -and $_.Protocol -ceq $route.Protocol}).Count -eq 0){$remaining+=$route;continue}
  $key='{0}|{1}|{2}' -f $route.NextHop,$route.Metric,$route.Protocol
  if($seen.ContainsKey($key)){return $null}
  $seen[$key]=$true
 }
 return [pscustomobject]@{Keys=@(PlainRouteKeys $remaining)}
}
function Owned($current,$before,$want) {
 if($current.AdapterGUID -ne $before.AdapterGUID -or $current.InterfaceIndex -lt 1 -or $current.ProfileID -cne $before.ProfileID -or $current.ProfileName -cne $before.ProfileName){return $false}
 if($current.Category -ne $before.Category -and $current.Category -ne $want.Category){return $false}
 if(($current.DHCPEnabled -ne $before.DHCPEnabled -and $current.DHCPEnabled -ne $want.DHCPEnabled) -or ($current.PersistentDHCPEnabled -ne $before.PersistentDHCPEnabled -and $current.PersistentDHCPEnabled -ne $want.PersistentDHCPEnabled)){return $false}
 if(!(SameDNS $current $before) -and !(SameDNS $current $want)){return $false}
 foreach($name in @('IPv4','PersistentIPv4')){if(!(SameList (AddressKeys $current.$name) (AddressKeys $before.$name)) -and !(SameList (AddressKeys $current.$name) (AddressKeys $want.$name))){return $false}}
 foreach($name in @('Gateways','PersistentGateways')){
  $keys=@(RouteKeys $current $name)
  if(!(SameList $keys (RouteKeys $before $name)) -and !(SameList $keys (RouteKeys $want $name))){
   $survivor=CandidateSurvivorKeys $current $before $name
   if($null -eq $survivor -or !(SameList @($survivor.Keys) (RouteKeys $before $name))){return $false}
  }
 }
 return $true
}
function SameLeaseProof($before,$current) {
 if($before.DHCPLease.Address -cne $current.DHCPLease.Address -or !(SameList @($before.DHCPLease.Gateways) @($current.DHCPLease.Gateways)) -or !(SameList @($before.DHCPLease.ManualGateways) @($current.DHCPLease.ManualGateways))){return $false}
 return (SameList (PlainRouteKeys (LeaseGateways $before)) (PlainRouteKeys (LeaseGateways $current)))
}
function SameProfileConfiguration($current,$expected) {
 $copy=$current|ConvertTo-Json -Depth 8|ConvertFrom-Json
 $copy.ProfileName=$expected.ProfileName;$copy.Category=$expected.Category
 return (SameState $copy $expected)
}
function SetProfileCategory($before,$baseline,$category) {
 $deadline=[DateTime]::UtcNow.AddSeconds(12)
 do{
  $state=Snapshot (Adapter $before.AdapterGUID)
  if([DateTime]::UtcNow -ge $deadline){break}
  if($state.InterfaceIndex -ne $baseline.InterfaceIndex -or $state.ProfileID -cne $before.ProfileID -or ($state.Category -ne $baseline.Category -and $state.Category -ne $category) -or !(SameProfileConfiguration $state $baseline)){throw 'Selected profile or network configuration changed before category update; settings retained'}
  if(@(LeaseGateways $baseline).Count -gt 0 -and !(SameLeaseProof $baseline $state)){throw 'DHCP gateway evidence changed before category update; settings retained'}
  if($state.ProfileName -ceq $before.ProfileName){
   if($state.Category -eq $category){return $state}
   if([DateTime]::UtcNow -ge $deadline){break}
   $profiles=@(Get-NetConnectionProfile|Where-Object {$_.InterfaceIndex -eq $state.InterfaceIndex})
   if($profiles.Count -ne 1 -or $profiles[0].InstanceID -cne $before.ProfileID -or $profiles[0].Name -cne $before.ProfileName -or [string]$profiles[0].NetworkCategory -ne $state.Category){throw 'Selected profile changed immediately before category update; settings retained'}
   if([DateTime]::UtcNow -ge $deadline){break}
   try {$profiles[0]|Set-NetConnectionProfile -NetworkCategory $category}
   catch {if(!($_.Exception -is [Microsoft.Management.Infrastructure.CimException]) -or $_.FullyQualifiedErrorId -cne 'MI RESULT 7,Set-NetConnectionProfile'){throw}}
  }
  if([DateTime]::UtcNow -ge $deadline){break}
  Start-Sleep -Milliseconds 250
 }while($true)
 throw 'Original network profile did not settle before category update; settings retained'
}
function WaitConfiguredProfile($before,$expected,$otherCategory,$needsLease,$allowOtherCategory,$idx) {
 $deadline=[DateTime]::UtcNow.AddSeconds(12)
 # Restoring DHCP can include its retry cycle followed by NLA identification.
 # Apply keeps its shorter window; neither path can accept an unverified state.
 if($request.Action -eq 'restore'){$deadline=[DateTime]::UtcNow.AddSeconds(180)}
 do{
  $state=Snapshot (Adapter $before.AdapterGUID)
  if([DateTime]::UtcNow -ge $deadline){throw 'Original network profile or configuration restoration could not be verified; DHCP lease or network identification may still be pending'}
  if($state.InterfaceIndex -ne $idx -or $state.ProfileID -cne $before.ProfileID -or ($state.Category -ne $expected.Category -and $state.Category -ne $otherCategory)){throw 'Selected network profile changed while waiting for its original identity; settings retained'}
  if($state.ProfileName -ceq $before.ProfileName -and ($state.Category -eq $expected.Category -or $allowOtherCategory) -and (SameProfileConfiguration $state $expected) -and (!$needsLease -or (LeaseAddressReady $state))){return $state}
  if([DateTime]::UtcNow -ge $deadline){throw 'Original network profile or configuration restoration could not be verified; DHCP lease or network identification may still be pending'}
  Start-Sleep -Milliseconds 250
 }while($true)
}
function WaitLeaseGatewayRemoval($idx,$before,$plan,$expected) {
 $candidates=@(LeaseGateways $before)
 if($candidates.Count -eq 0){return}
 $deadline=[DateTime]::UtcNow.AddSeconds(3)
 do{
  $survivors=0
  foreach($store in @('ActiveStore','PersistentStore')){
   $name='Gateways';if($store -eq 'PersistentStore'){$name='PersistentGateways'}
   $routes=@(IPv4Routes $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0'})
   foreach($route in $routes){
    if(@($candidates|Where-Object {$_.NextHop -ceq $route.NextHop}).Count -eq 0){continue}
    $owned=$route.NextHop -ceq $plan.Gateway -and $route.RouteMetric -eq 256 -and [string]$route.Protocol -ceq 'NetMgmt' -and @($routes|Where-Object {$_.NextHop -ceq $route.NextHop}).Count -eq 1 -and @($expected.$name|Where-Object {$_.NextHop -ceq $route.NextHop -and $_.Metric -eq 256 -and $_.Protocol -ceq 'NetMgmt'}).Count -eq 1
    if($owned){continue}
    if($store -eq 'ActiveStore' -and @($candidates|Where-Object {$_.NextHop -ceq $route.NextHop -and $_.Metric -eq $route.RouteMetric -and $_.Protocol -ceq [string]$route.Protocol}).Count -eq 1){$survivors++;continue}
    throw 'DHCP gateway changed while disabling DHCP; unexpected route retained; review adapter settings'
   }
  }
  if($survivors -eq 0){return}
  Start-Sleep -Milliseconds 250
 }while([DateTime]::UtcNow -lt $deadline)
 throw 'DHCP gateway remained after disabling DHCP; original route retained; review adapter settings'
}
function SetIPv4DNS($idx,$automatic,$servers) {
 $dns=Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4
 if($automatic){$dns|Set-DnsClientServerAddress -ResetServerAddresses}else{$dns|Set-DnsClientServerAddress -ServerAddresses @($servers)}
}
switch($request.Action){
 'discover' {
  $items=@(foreach($adapter in @(Get-NetAdapter | Where-Object {$_.Status -eq 'Up'})){
   if(@(Get-NetConnectionProfile|Where-Object {$_.InterfaceIndex -eq $adapter.ifIndex}).Count -ne 1){continue}
   if(@(Get-NetIPInterface -AddressFamily IPv4 -PolicyStore ActiveStore|Where-Object {$_.InterfaceIndex -eq $adapter.ifIndex}).Count -ne 1){continue}
   $snap=Snapshot $adapter
   @{GUID=$snap.AdapterGUID;Name=[string]$adapter.Name;Description=[string]$adapter.InterfaceDescription;Status=[string]$adapter.Status;InterfaceIndex=[int]$adapter.ifIndex;Snapshot=$snap}
  })
  ConvertTo-Json -InputObject $items -Depth 8 -Compress
  break
 }
 'capture' {Snapshot (Adapter $request.AdapterGUID)|ConvertTo-Json -Depth 8 -Compress;break}
 {$_ -in @('apply','restore','verify')} {
  $plan=$request.Plan;$before=$request.Before;$adapter=Adapter $plan.AdapterGUID;$idx=[int]$adapter.ifIndex
  $current=Snapshot $adapter;$want=Desired $before $plan
  if(!(Owned $current $before $want)){throw 'Selected network has foreign edits; settings retained'}
  if($request.Action -eq 'verify'){
   if(!(SameState $current $want)){throw 'IPv4 settings do not match active and persistent requested state'}
   $deadline=[DateTime]::UtcNow.AddSeconds(12)
   do{
    $ip=@(IPv4Addresses ActiveStore | Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4})
    if($ip.Count -ne 1){throw 'Requested IPv4 address is missing or ambiguous'}
    if([string]$ip[0].AddressState -eq 'Duplicate'){throw 'Duplicate IPv4 address detected; choose a unique clinic address'}
    if([string]$ip[0].AddressState -eq 'Preferred'){break}
    Start-Sleep -Milliseconds 250
   }while([DateTime]::UtcNow -lt $deadline)
   if([string]$ip[0].AddressState -ne 'Preferred'){throw 'IPv4 duplicate-address detection did not reach Preferred'}
   if(!(SameState (Snapshot $adapter) $want)){throw 'Network changed during verification'}
   '{}';break
  }
  if(!(SameState $current $request.Expected)){throw 'Network changed after inspection; settings retained'}
  if($request.Action -eq 'apply'){
   if($plan.Gateway){
    $activeOriginal=@(ManualRoutes $before 'Gateways'|Where-Object {$_.NextHop -ceq $plan.Gateway})
    $savedOriginal=@(ManualRoutes $before 'PersistentGateways'|Where-Object {$_.NextHop -ceq $plan.Gateway})
    if(($activeOriginal.Count -gt 0) -ne ($savedOriginal.Count -gt 0)){throw 'Original gateway has inconsistent active/persistent ownership'}
   }
   if(@(LeaseGateways $before).Count -gt 0 -and $current.DHCPEnabled -and $current.PersistentDHCPEnabled -and !(SameLeaseProof $before $current)){throw 'DHCP gateway evidence changed after capture; settings retained'}
   if($plan.MakePrivate -and $before.Category -eq 'Public'){$current=SetProfileCategory $before $current 'Private'}
   if(@(LeaseGateways $before).Count -gt 0 -and $current.DHCPEnabled -and $current.PersistentDHCPEnabled -and !(SameLeaseProof $before $current)){throw 'DHCP gateway evidence changed after capture; settings retained'}
   Set-NetIPInterface -InterfaceIndex $idx -AddressFamily IPv4 -Dhcp Disabled
   WaitLeaseGatewayRemoval $idx $before $plan $request.Expected
   $existing=@(IPv4Addresses ActiveStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4})
   $saved=@(IPv4Addresses PersistentStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4})
   if($existing.Count -eq 0 -and $saved.Count -eq 0){New-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -IPAddress $plan.IPv4 -PrefixLength $plan.PrefixLength -SkipAsSource $false|Out-Null}
   elseif($existing.Count -ne 1 -or $saved.Count -ne 1){
    if(@($before.IPv4|Where-Object {$_.PrefixOrigin -eq 'Manual' -and $_.Address -eq $plan.IPv4}).Count -ne 0 -or @($before.PersistentIPv4|Where-Object {$_.PrefixOrigin -eq 'Manual' -and $_.Address -eq $plan.IPv4}).Count -ne 0){throw 'Original address has inconsistent active/persistent ownership'}
    foreach($store in @('PersistentStore','ActiveStore')){
     $owned=@(IPv4Addresses $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4 -and $_.PrefixOrigin -eq 'Manual' -and $_.PrefixLength -eq $plan.PrefixLength -and !$_.SkipAsSource})
     if($owned.Count -gt 0){Remove-NetIPAddress -InterfaceIndex $idx -IPAddress $plan.IPv4 -PolicyStore $store -Confirm:$false}
    }
    New-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -IPAddress $plan.IPv4 -PrefixLength $plan.PrefixLength -SkipAsSource $false|Out-Null
   }
   if($plan.Gateway){
    $activeRoute=@(IPv4Routes ActiveStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -ne 'Dhcp'})
    $savedRoute=@(IPv4Routes PersistentStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -ne 'Dhcp'})
    if($activeRoute.Count -eq 0 -or $savedRoute.Count -eq 0){
     if($activeRoute.Count -gt 0 -or $savedRoute.Count -gt 0){
      if(@(ManualRoutes $before 'Gateways'|Where-Object {$_.NextHop -eq $plan.Gateway}).Count -ne 0 -or @(ManualRoutes $before 'PersistentGateways'|Where-Object {$_.NextHop -eq $plan.Gateway}).Count -ne 0){throw 'Original gateway has inconsistent active/persistent ownership'}
      foreach($store in @('PersistentStore','ActiveStore')){
       $owned=@(IPv4Routes $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -eq 'NetMgmt' -and $_.RouteMetric -eq 256})
       if($owned.Count -gt 0){Remove-NetRoute -InterfaceIndex $idx -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -NextHop $plan.Gateway -PolicyStore $store -Confirm:$false}
      }
     }
     New-NetRoute -InterfaceIndex $idx -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -NextHop $plan.Gateway -RouteMetric 256|Out-Null
    }
   }
   SetIPv4DNS $idx $want.DNSAutomatic $want.DNSServers
   $settled=WaitConfiguredProfile $before $want $before.Category $false $false $idx
  }else{
   $needsLease=@(LeaseGateways $before).Count -gt 0
   if(SameProfileConfiguration $current $before){
    $restored=$current
    # An early retry must let DHCP finish instead of restarting acquisition.
    if($needsLease -and !(LeaseAddressReady $current)){$restored=WaitConfiguredProfile $before $before $want.Category $needsLease $true $idx}
    if($plan.MakePrivate -and $before.Category -eq 'Public' -and $restored.Category -eq 'Private'){$restored=SetProfileCategory $before $restored 'Public'}
    $restored=Snapshot (Adapter $before.AdapterGUID)
    if($restored.InterfaceIndex -ne $idx -or !(SameState $restored $before) -or ($needsLease -and !(LeaseAddressReady $restored))){throw 'Original network state restoration could not be verified; settings retained'}
    '{}';break
   }
   foreach($store in @('PersistentStore','ActiveStore')){
    $addressName='IPv4';$routeName='Gateways';if($store -eq 'PersistentStore'){$addressName='PersistentIPv4';$routeName='PersistentGateways'}
    if(@($before.$addressName|Where-Object {$_.PrefixOrigin -eq 'Manual' -and $_.Address -eq $plan.IPv4}).Count -eq 0){
     $ip=@(IPv4Addresses $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4 -and $_.PrefixOrigin -eq 'Manual'})
     if($ip.Count -gt 0){Remove-NetIPAddress -InterfaceIndex $idx -IPAddress $plan.IPv4 -PolicyStore $store -Confirm:$false}
    }
    if($plan.Gateway -and @(ManualRoutes $before $routeName|Where-Object {$_.NextHop -eq $plan.Gateway}).Count -eq 0){
     $r=@(IPv4Routes $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -eq 'NetMgmt' -and $_.RouteMetric -eq 256})
     if($r.Count -gt 0){Remove-NetRoute -InterfaceIndex $idx -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -NextHop $plan.Gateway -PolicyStore $store -Confirm:$false}
    }
   }
   $dhcp='Disabled';if($before.DHCPEnabled){$dhcp='Enabled'}
   Set-NetIPInterface -InterfaceIndex $idx -AddressFamily IPv4 -Dhcp $dhcp
   SetIPv4DNS $idx $before.DNSAutomatic $before.DNSServers
   $restored=WaitConfiguredProfile $before $before $want.Category $needsLease $true $idx
   if($plan.MakePrivate -and $before.Category -eq 'Public' -and $restored.Category -eq 'Private'){$restored=SetProfileCategory $before $restored 'Public'}
   if(!(SameState $restored $before)){throw 'Original network state restoration could not be verified; settings retained'}
  }
  '{}';break
 }
 default {throw 'Unknown network operation'}
}
`
