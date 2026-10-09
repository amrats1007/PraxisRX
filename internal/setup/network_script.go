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
 foreach($store in @('ActiveStore','PersistentStore')) {
  $addresses=@(Get-NetIPAddress -AddressFamily IPv4 -PolicyStore $store | Where-Object {$_.InterfaceIndex -eq $idx} | ForEach-Object {@{Address=[string]$_.IPAddress;PrefixLength=[int]$_.PrefixLength;PrefixOrigin=[string]$_.PrefixOrigin;SuffixOrigin=[string]$_.SuffixOrigin;SkipAsSource=[bool]$_.SkipAsSource}})
  $routes=@(Get-NetRoute -AddressFamily IPv4 -PolicyStore $store | Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0'} | ForEach-Object {@{NextHop=[string]$_.NextHop;Metric=[int]$_.RouteMetric;Protocol=[string]$_.Protocol}})
  if($store -eq 'ActiveStore'){$result.IPv4=$addresses;$result.Gateways=$routes}else{$result.PersistentIPv4=$addresses;$result.PersistentGateways=$routes}
 }
 return [pscustomobject]$result
}
function AddressKeys($list){return @($list | Where-Object {$_.PrefixOrigin -eq 'Manual'} | ForEach-Object {('{0}|{1}|{2}|{3}|{4}' -f $_.Address,$_.PrefixLength,$_.PrefixOrigin,$_.SuffixOrigin,$_.SkipAsSource)} | Sort-Object)}
function RouteKeys($list){return @($list | Where-Object {$null -ne $_ -and $_.Protocol -ne 'Dhcp' -and $_.Protocol -ne 'RouterAdvertisement'} | ForEach-Object {('{0}|{1}|{2}' -f $_.NextHop,$_.Metric,$_.Protocol)} | Sort-Object)}
function SameList($a,$b){return (($a -join [char]10) -ceq ($b -join [char]10))}
function SameDNS($a,$b){return ($a.DNSAutomatic -eq $b.DNSAutomatic -and ($a.DNSAutomatic -or (SameList @($a.DNSServers) @($b.DNSServers))))}
function SameState($a,$b) {
 if($a.AdapterGUID -ne $b.AdapterGUID -or $a.InterfaceIndex -lt 1 -or $b.InterfaceIndex -lt 1 -or $a.ProfileID -cne $b.ProfileID -or $a.ProfileName -cne $b.ProfileName -or $a.Category -ne $b.Category -or $a.DHCPEnabled -ne $b.DHCPEnabled -or $a.PersistentDHCPEnabled -ne $b.PersistentDHCPEnabled -or !(SameDNS $a $b)){return $false}
 if(!(SameList (AddressKeys $a.IPv4) (AddressKeys $b.IPv4)) -or !(SameList (AddressKeys $a.PersistentIPv4) (AddressKeys $b.PersistentIPv4)) -or !(SameList (RouteKeys $a.Gateways) (RouteKeys $b.Gateways)) -or !(SameList (RouteKeys $a.PersistentGateways) (RouteKeys $b.PersistentGateways))){return $false}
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
  $items=@($s.$name|Where-Object {$null -ne $_ -and $_.Protocol -ne 'Dhcp' -and $_.Protocol -ne 'RouterAdvertisement'})
  if($plan.Gateway -and @($items|Where-Object {$_.NextHop -eq $plan.Gateway}).Count -eq 0){$items += [pscustomobject]@{NextHop=$plan.Gateway;Metric=256;Protocol='NetMgmt'}}
  $s.$name=$items
 }
 if($plan.MakePrivate -and $s.Category -eq 'Public'){$s.Category='Private'}
 return $s
}
function Owned($current,$before,$want) {
 if($current.AdapterGUID -ne $before.AdapterGUID -or $current.InterfaceIndex -lt 1 -or $current.ProfileID -cne $before.ProfileID -or $current.ProfileName -cne $before.ProfileName){return $false}
 if($current.Category -ne $before.Category -and $current.Category -ne $want.Category){return $false}
 if(($current.DHCPEnabled -ne $before.DHCPEnabled -and $current.DHCPEnabled -ne $want.DHCPEnabled) -or ($current.PersistentDHCPEnabled -ne $before.PersistentDHCPEnabled -and $current.PersistentDHCPEnabled -ne $want.PersistentDHCPEnabled)){return $false}
 if(!(SameDNS $current $before) -and !(SameDNS $current $want)){return $false}
 foreach($name in @('IPv4','PersistentIPv4')){if(!(SameList (AddressKeys $current.$name) (AddressKeys $before.$name)) -and !(SameList (AddressKeys $current.$name) (AddressKeys $want.$name))){return $false}}
 foreach($name in @('Gateways','PersistentGateways')){if(!(SameList (RouteKeys $current.$name) (RouteKeys $before.$name)) -and !(SameList (RouteKeys $current.$name) (RouteKeys $want.$name))){return $false}}
 return $true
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
    $ip=@(Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -PolicyStore ActiveStore | Where-Object {$_.IPAddress -eq $plan.IPv4})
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
   Set-NetIPInterface -InterfaceIndex $idx -AddressFamily IPv4 -PolicyStore ActiveStore -Dhcp Disabled
   $existing=@(Get-NetIPAddress -AddressFamily IPv4 -PolicyStore ActiveStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4})
   $saved=@(Get-NetIPAddress -AddressFamily IPv4 -PolicyStore PersistentStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4})
   if($existing.Count -eq 0 -and $saved.Count -eq 0){New-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -IPAddress $plan.IPv4 -PrefixLength $plan.PrefixLength -SkipAsSource $false|Out-Null}
   elseif($existing.Count -ne 1 -or $saved.Count -ne 1){
    if(@($before.IPv4|Where-Object {$_.PrefixOrigin -eq 'Manual' -and $_.Address -eq $plan.IPv4}).Count -ne 0 -or @($before.PersistentIPv4|Where-Object {$_.PrefixOrigin -eq 'Manual' -and $_.Address -eq $plan.IPv4}).Count -ne 0){throw 'Original address has inconsistent active/persistent ownership'}
    foreach($store in @('PersistentStore','ActiveStore')){
     $owned=@(Get-NetIPAddress -AddressFamily IPv4 -PolicyStore $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4 -and $_.PrefixOrigin -eq 'Manual' -and $_.PrefixLength -eq $plan.PrefixLength -and !$_.SkipAsSource})
     if($owned.Count -gt 0){Remove-NetIPAddress -InterfaceIndex $idx -IPAddress $plan.IPv4 -PolicyStore $store -Confirm:$false}
    }
    New-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -IPAddress $plan.IPv4 -PrefixLength $plan.PrefixLength -SkipAsSource $false|Out-Null
   }
   if($plan.Gateway){
    $activeRoute=@(Get-NetRoute -AddressFamily IPv4 -PolicyStore ActiveStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -ne 'Dhcp'})
    $savedRoute=@(Get-NetRoute -AddressFamily IPv4 -PolicyStore PersistentStore|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -ne 'Dhcp'})
    if($activeRoute.Count -eq 0 -or $savedRoute.Count -eq 0){
     if($activeRoute.Count -gt 0 -or $savedRoute.Count -gt 0){
      if(@($before.Gateways|Where-Object {$null -ne $_ -and $_.Protocol -ne 'Dhcp' -and $_.NextHop -eq $plan.Gateway}).Count -ne 0 -or @($before.PersistentGateways|Where-Object {$null -ne $_ -and $_.Protocol -ne 'Dhcp' -and $_.NextHop -eq $plan.Gateway}).Count -ne 0){throw 'Original gateway has inconsistent active/persistent ownership'}
      foreach($store in @('PersistentStore','ActiveStore')){
       $owned=@(Get-NetRoute -AddressFamily IPv4 -PolicyStore $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -eq 'NetMgmt' -and $_.RouteMetric -eq 256})
       if($owned.Count -gt 0){Remove-NetRoute -InterfaceIndex $idx -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -NextHop $plan.Gateway -PolicyStore $store -Confirm:$false}
      }
     }
     New-NetRoute -InterfaceIndex $idx -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -NextHop $plan.Gateway -RouteMetric 256|Out-Null
    }
   }
   SetIPv4DNS $idx $want.DNSAutomatic $want.DNSServers
   if($plan.MakePrivate -and $before.Category -eq 'Public'){
    $profile=@(Get-NetConnectionProfile|Where-Object {$_.InterfaceIndex -eq $idx -and $_.InstanceID -ceq $before.ProfileID})
    if($profile.Count -ne 1 -or [string]$profile[0].NetworkCategory -eq 'DomainAuthenticated'){throw 'Selected network profile changed before Private opt-in'}
    $profile[0]|Set-NetConnectionProfile -NetworkCategory Private
   }
  }else{
   foreach($store in @('PersistentStore','ActiveStore')){
    $addressName='IPv4';$routeName='Gateways';if($store -eq 'PersistentStore'){$addressName='PersistentIPv4';$routeName='PersistentGateways'}
    if(@($before.$addressName|Where-Object {$_.PrefixOrigin -eq 'Manual' -and $_.Address -eq $plan.IPv4}).Count -eq 0){
     $ip=@(Get-NetIPAddress -AddressFamily IPv4 -PolicyStore $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.IPAddress -eq $plan.IPv4 -and $_.PrefixOrigin -eq 'Manual'})
     if($ip.Count -gt 0){Remove-NetIPAddress -InterfaceIndex $idx -IPAddress $plan.IPv4 -PolicyStore $store -Confirm:$false}
    }
    if($plan.Gateway -and @($before.$routeName|Where-Object {$_.Protocol -ne 'Dhcp' -and $_.NextHop -eq $plan.Gateway}).Count -eq 0){
     $r=@(Get-NetRoute -AddressFamily IPv4 -PolicyStore $store|Where-Object {$_.InterfaceIndex -eq $idx -and $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -eq $plan.Gateway -and $_.Protocol -eq 'NetMgmt' -and $_.RouteMetric -eq 256})
     if($r.Count -gt 0){Remove-NetRoute -InterfaceIndex $idx -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -NextHop $plan.Gateway -PolicyStore $store -Confirm:$false}
    }
   }
   $dhcp='Disabled';if($before.DHCPEnabled){$dhcp='Enabled'}
   Set-NetIPInterface -InterfaceIndex $idx -AddressFamily IPv4 -PolicyStore ActiveStore -Dhcp $dhcp
   SetIPv4DNS $idx $before.DNSAutomatic $before.DNSServers
   if($plan.MakePrivate -and $before.Category -eq 'Public' -and $current.Category -eq 'Private'){
    $profile=@(Get-NetConnectionProfile|Where-Object {$_.InterfaceIndex -eq $idx -and $_.InstanceID -ceq $before.ProfileID})
    if($profile.Count -ne 1 -or [string]$profile[0].NetworkCategory -ne 'Private'){throw 'Selected profile changed before restore'}
    $profile[0]|Set-NetConnectionProfile -NetworkCategory Public
   }
   if(!(SameState (Snapshot $adapter) $before)){throw 'Original network state restoration could not be verified'}
  }
  '{}';break
 }
 default {throw 'Unknown network operation'}
}
`
