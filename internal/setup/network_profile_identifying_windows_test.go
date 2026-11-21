//go:build windows

package setup

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"unicode/utf16"

	"golang.org/x/sys/windows"
)

// Normal fixtures retain coverage of the unchanged production command transport.
// Large composed fixtures exceed Windows' command line limit; their file-backed
// transport keeps the same child process, stdin, output bounds and errors.
func networkFixtureRun(t *testing.T, ctx context.Context, script string, input []byte) ([]byte, error) {
	t.Helper()
	if len(utf16.Encode([]rune(syscall.EscapeArg(script)))) < 30000 {
		return nativeNetworkRun(ctx, script, input)
	}
	path := filepath.Join(t.TempDir(), "network-fixture.ps1")
	if err := os.WriteFile(path, append([]byte{0xef, 0xbb, 0xbf}, []byte(script)...), 0600); err != nil {
		return nil, err
	}
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return nil, err
	}
	var wow64 bool
	if err = windows.IsWow64Process(windows.CurrentProcess(), &wow64); err != nil {
		return nil, err
	}
	if wow64 {
		root, err := windows.GetWindowsDirectory()
		if err != nil {
			return nil, err
		}
		system = filepath.Join(root, "Sysnative")
	}
	cmd := exec.CommandContext(ctx, filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.Stdin = bytes.NewReader(input)
	var out, failures networkBoundedOutput
	cmd.Stdout, cmd.Stderr = &out, &failures
	if err = cmd.Run(); err != nil {
		return nil, fmt.Errorf("Windows network operation failed: %s: %w", strings.TrimSpace(failures.String()), err)
	}
	if out.overflow || failures.overflow {
		return nil, errors.New("Windows network output exceeds limit")
	}
	return bytes.TrimPrefix(out.Bytes(), []byte{0xef, 0xbb, 0xbf}), nil
}

// Every OS mutation stays inside the existing child-process fixture. The
// profile model reproduces NLA's temporary name and cached category behavior.
const networkIdentifyingProfileFixture = `
$global:Fixture.ProfileName='Clinic';$global:Fixture.ProfileID='profile-a';$global:Fixture.IdentifyingReads=0;$global:Fixture.ProfileCalls=0;$global:Fixture.DHCPCalls=0;$global:Fixture.ForcedMI7=0;$global:Fixture.ProfileError='';$global:Fixture.CachedPrivate=$false;$global:Fixture.Trace=@();$global:Fixture.RetryDrift='';$global:Fixture.AfterIP='';$global:Fixture.TemporaryPublic=$false
function Get-NetConnectionProfile {
 $name=$global:Fixture.ProfileName
 if($global:Fixture.IdentifyingReads -gt 0){$name='Identifying...';$global:Fixture.IdentifyingReads--;if($global:Fixture.IdentifyingReads -eq 0){$global:Fixture.ProfileName='Clinic';if($global:Fixture.CachedPrivate){$global:Fixture.Category='Private';$global:Fixture.CachedPrivate=$false}}}
 if($global:Fixture.AfterIP -and $global:Fixture.DHCPCalls -gt 0){switch($global:Fixture.AfterIP){'name'{$name='Different'};'id'{$global:Fixture.ProfileID='profile-b'};'domain'{$global:Fixture.Category='DomainAuthenticated'}}}
 [pscustomobject]@{InterfaceIndex=$global:FixtureIndex;InstanceID=$global:Fixture.ProfileID;Name=$name;NetworkCategory=$global:Fixture.Category}
}
function Set-NetIPInterface {param($InterfaceIndex,$AddressFamily,$PolicyStore,$Dhcp)
 if($InterfaceIndex -ne $global:FixtureIndex -or $AddressFamily -ne 'IPv4' -or $PolicyStore){throw 'unscoped or nonpersistent interface mutation'}
 $global:Fixture.Trace+=('dhcp:'+ $Dhcp);$global:Fixture.DHCPCalls++;$global:Fixture.DHCP=($Dhcp -eq 'Enabled');$global:Fixture.ProfileName='Identifying...';$global:Fixture.IdentifyingReads=3
 if($global:Fixture.TemporaryPublic){$global:Fixture.Category='Public';$global:Fixture.CachedPrivate=$true}
}
function Set-NetConnectionProfile {
 [CmdletBinding()]param([Parameter(ValueFromPipeline=$true)]$InputObject,$NetworkCategory)
 process{
  $global:Fixture.ProfileCalls++;$global:Fixture.Trace+=('profile:'+$NetworkCategory)
  if($InputObject.InstanceID -cne 'profile-a' -or ($InputObject.Name -cne 'Clinic' -and $InputObject.Name -cne 'Identifying...')){throw 'profile mutation did not target exact saved identity/name'}
  $code='';$nonCim=$false
  if($global:Fixture.ForcedMI7 -gt 0){$global:Fixture.ForcedMI7--;$code='MI RESULT 7'}
  elseif($global:Fixture.ProfileError){$code=$global:Fixture.ProfileError;$nonCim=($code -eq 'NonCim MI7');if($nonCim){$code='MI RESULT 7'}}
  elseif($global:Fixture.ProfileName -eq 'Identifying...'){$code='MI RESULT 7'}
  if($code){
   switch($global:Fixture.RetryDrift){'name'{$global:Fixture.ProfileName='Different'};'id'{$global:Fixture.ProfileID='profile-b'};'domain'{$global:Fixture.Category='DomainAuthenticated'};'dns'{$global:Fixture.DNS=@('10.30.0.9')};'index'{$global:FixtureIndex=11;foreach($store in @('ActiveStore','PersistentStore')){foreach($a in $global:Fixture[$store]){$a.InterfaceIndex=11}};foreach($r in @($global:Fixture.ActiveRoutes)+@($global:Fixture.PersistentRoutes)){$r.InterfaceIndex=11}}}
   $exception=[Microsoft.Management.Infrastructure.CimException]::new('Network marked Identifying...')
   if($nonCim){$exception=[System.InvalidOperationException]::new('Network marked Identifying...')}
   $record=[System.Management.Automation.ErrorRecord]::new($exception,$code,[System.Management.Automation.ErrorCategory]::NotImplemented,$InputObject)
   $PSCmdlet.ThrowTerminatingError($record)
  }
  $global:Fixture.Category=$NetworkCategory
 }
}
`

func profileIdentifyingRequest(t *testing.T, action string, category string) []byte {
	t.Helper()
	p, before := networkNativeFixtureState()
	expected := before
	if action == "restore" {
		expected = requestedNetworkState(p, before)
		expected.Category = category
	}
	raw, err := json.Marshal(networkScriptRequest{Action: action, Plan: p, Before: before, Expected: expected})
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestNetworkNativeIdentifyingPrivatePrecedesIPv4AndApplyWaitsForSavedName(t *testing.T) {
	raw := profileIdentifyingRequest(t, "apply", "")
	assertions := `
if($global:Fixture.Trace.Count -lt 2 -or $global:Fixture.Trace[0] -ne 'profile:Private' -or $global:Fixture.Trace[1] -ne 'dhcp:Disabled'){throw 'IPv4 changed before Private opt-in'}
if($global:Fixture.IdentifyingReads -ne 0 -or $global:Fixture.ProfileName -ne 'Clinic' -or !(SameState (Snapshot $adapter) $want)){throw 'apply returned before original profile and requested settings settled'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkIdentifyingProfileFixture+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("Private opt-in must precede IPv4 reidentification and await original profile: %v %s", err, out)
	}
}

func TestNetworkNativeIdentifyingPrivateRetriesOnlyTypedExactMI7(t *testing.T) {
	raw := profileIdentifyingRequest(t, "apply", "")
	assertions := `
if($global:Fixture.ProfileCalls -ne 3 -or $global:Fixture.DHCPCalls -ne 1 -or ($global:Fixture.Trace[0..2]-join ',') -ne 'profile:Private,profile:Private,profile:Private'){throw 'exact MI7 was not retried before network mutation'}
if(!(SameState (Snapshot $adapter) $want)){throw 'MI7 retry did not reach verified desired state'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkIdentifyingProfileFixture+"$global:Fixture.ForcedMI7=2\n"+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("transient exact typed MI7 should retry before IPv4 changes: %v %s", err, out)
	}
}

func TestNetworkNativeIdentifyingApplyWaitsForCachedPrivateAfterTemporaryPublic(t *testing.T) {
	raw := profileIdentifyingRequest(t, "apply", "")
	assertions := `
if($global:Fixture.Category -ne 'Private' -or $global:Fixture.ProfileCalls -ne 1 -or $global:Fixture.IdentifyingReads -ne 0 -or !(SameState (Snapshot $adapter) $want)){throw 'apply did not wait for actual cached Private category on exact original identity'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkIdentifyingProfileFixture+"$global:Fixture.TemporaryPublic=$true\n"+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("temporary Public category must settle to actual Private without another write: %v %s", err, out)
	}
}

func TestNetworkNativeIdentifyingOtherProfileErrorsNeverRetryOrChangeIPv4(t *testing.T) {
	for _, code := range []string{"MI RESULT 5", "MI RESULT 7,Other-Command", "NonCim MI7"} {
		t.Run(code, func(t *testing.T) {
			raw := profileIdentifyingRequest(t, "apply", "")
			script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ProfileFailure=$_.Exception.Message}
if(!$global:ProfileFailure -or $global:Fixture.ProfileCalls -ne 1 -or $global:Fixture.DHCPCalls -ne 0 -or !$global:Fixture.DHCP){throw 'nonretryable profile failure changed IPv4 or was retried'}
'fixture passed'
`
			out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkIdentifyingProfileFixture+"$global:Fixture.ProfileError='"+code+"'\n"+script, raw)
			if err != nil || !strings.Contains(string(out), "fixture passed") {
				t.Fatalf("nonretryable error must retain original IPv4: %v %s", err, out)
			}
		})
	}
}

func TestNetworkNativeIdentifyingRestoreUsesSettledCategoryAfterDHCP(t *testing.T) {
	raw := profileIdentifyingRequest(t, "restore", "Public")
	alter := "$global:Fixture.Category='Public';$global:Fixture.CachedPrivate=$true\n"
	assertions := `
if(!$global:Fixture.DHCP -or $global:Fixture.Category -ne 'Public' -or $global:Fixture.ProfileName -ne 'Clinic' -or $global:Fixture.IdentifyingReads -ne 0){throw 'original DHCP/profile did not settle'}
if($global:Fixture.ProfileCalls -ne 1 -or ($global:Fixture.Trace -join ',') -ne 'dhcp:Enabled,profile:Public'){throw 'cached Private was not undone using a fresh settled profile'}
if(!(SameState (Snapshot $adapter) $before)){throw 'restored profile differs from original state'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkIdentifyingProfileFixture+networkAppliedFixture+alter+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("rollback must wait after DHCP restore and undo a freshly reactivated Private category: %v %s", err, out)
	}
}

func TestNetworkNativeIdentifyingRestoreOriginalStaticUsesSettledCategory(t *testing.T) {
	p, before := networkNativeFixtureState()
	before.DHCPEnabled, before.PersistentDHCPEnabled = false, false
	expected := requestedNetworkState(p, before)
	expected.Category = "Public"
	raw, err := json.Marshal(networkScriptRequest{Action: "restore", Plan: p, Before: before, Expected: expected})
	if err != nil {
		t.Fatal(err)
	}
	assertions := `
if($global:Fixture.DHCP -or $global:Fixture.Category -ne 'Public' -or $global:Fixture.ProfileName -ne 'Clinic' -or $global:Fixture.IdentifyingReads -ne 0){throw 'original static profile did not settle'}
if($global:Fixture.ProfileCalls -ne 1 -or ($global:Fixture.Trace -join ',') -ne 'dhcp:Disabled,profile:Public'){throw 'original static restore did not use refreshed cached category'}
if(!(SameState (Snapshot $adapter) $before)){throw 'original static configuration was not restored'}
'fixture passed'
`
	alter := "$global:Fixture.Category='Public';$global:Fixture.CachedPrivate=$true\n"
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkIdentifyingProfileFixture+networkAppliedFixture+alter+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("true original static rollback must settle exact identity and refreshed category: %v %s", err, out)
	}
}

func shortenedNetworkProfileWaits(script string) string {
	return strings.NewReplacer(".AddSeconds(12)", ".AddMilliseconds(600)", ".AddSeconds(180)", ".AddMilliseconds(600)").Replace(script)
}

func TestNetworkNativeIdentifyingSlowSnapshotCannotAcceptStateAfterDeadline(t *testing.T) {
	for _, stage := range []string{"before_private", "after_ip", "restore"} {
		t.Run(stage, func(t *testing.T) {
			action, count := "apply", 2
			if stage == "after_ip" {
				count = 4
			} else if stage == "restore" {
				action = "restore"
			}
			prefix := fmt.Sprintf(`
$global:OriginalSnapshot=${function:Snapshot};$global:SnapshotCalls=0
function Snapshot($adapter){$global:SnapshotCalls++;$state=&$global:OriginalSnapshot $adapter;if($global:SnapshotCalls -eq %d){Start-Sleep -Milliseconds 800};return $state}
try { switch($request.Action){`, count)
			script := shortenedNetworkProfileWaits(networkPowerShellScript)
			script = strings.Replace(script, "switch($request.Action){", prefix, 1) + `
}catch{$global:ProfileFailure=$_.Exception.Message}
if(!$global:ProfileFailure){throw 'slow snapshot accepted a state after its absolute deadline'}
$calls=0;if($request.Action -eq 'apply' -and $global:Fixture.DHCPCalls -eq 1){$calls=1}
if($global:Fixture.ProfileCalls -ne $calls){throw 'category was written after its absolute deadline'}
if($global:SnapshotCalls -eq 2 -and $request.Action -eq 'apply' -and $global:Fixture.DHCPCalls -ne 0){throw 'IPv4 changed after failed Private deadline'}
'fixture passed'
`
			fixture := networkPowerShellFixture + networkIdentifyingProfileFixture
			if action == "restore" {
				fixture += networkAppliedFixture
			}
			out, err := networkFixtureRun(t, context.Background(), fixture+script, profileIdentifyingRequest(t, action, "Private"))
			if err != nil || !strings.Contains(string(out), "fixture passed") {
				t.Fatalf("slow snapshot must obey the same absolute deadline: %v %s", err, out)
			}
		})
	}
}

func TestNetworkNativeIdentifyingRetryRefusesDriftAndTimesOutWithoutIPv4(t *testing.T) {
	for _, drift := range []string{"name", "id", "domain", "dns", "index", "persistent_MI7"} {
		t.Run(drift, func(t *testing.T) {
			// Only the isolated child fixture shortens the operation-specific waits.
			script := shortenedNetworkProfileWaits(networkPowerShellScript)
			script = strings.Replace(script, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ProfileFailure=$_.Exception.Message}
if(!$global:ProfileFailure -or $global:Fixture.DHCPCalls -ne 0 -or !$global:Fixture.DHCP){throw 'retry drift/timeout changed IPv4 or falsely succeeded'}
if($global:Fixture.RetryDrift -eq 'index' -and !(SameProfileConfiguration (Snapshot (Adapter $request.Plan.AdapterGUID)) $request.Expected)){throw 'index fixture also changed inspected configuration'}
if($global:Fixture.RetryDrift -ne 'persistent_MI7' -and $global:Fixture.ProfileCalls -ne 1){throw 'profile drift permitted another category write'}
if($global:Fixture.RetryDrift -eq 'persistent_MI7' -and ($global:Fixture.ProfileCalls -lt 1 -or $global:Fixture.ProfileCalls -gt 4)){throw 'exact MI7 retries did not obey absolute deadline'}
'fixture passed'
`
			alter := "$global:Fixture.ForcedMI7=100;$global:Fixture.RetryDrift='" + drift + "'\n"
			out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkIdentifyingProfileFixture+alter+script, profileIdentifyingRequest(t, "apply", ""))
			if err != nil || !strings.Contains(string(out), "fixture passed") {
				t.Fatalf("profile drift or persistent MI7 must stop without IPv4 changes: %v %s", err, out)
			}
		})
	}
}

func TestNetworkNativeIdentifyingPostIPv4RefusesForeignProfileWithoutCategoryWrite(t *testing.T) {
	for _, action := range []string{"apply", "restore"} {
		t.Run(action, func(t *testing.T) {
			for _, change := range []string{"name", "id", "domain"} {
				t.Run(change, func(t *testing.T) {
					script := shortenedNetworkProfileWaits(networkPowerShellScript)
					script = strings.Replace(script, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ProfileFailure=$_.Exception.Message}
$expectedCalls=1;if($request.Action -eq 'restore'){$expectedCalls=0}
if(!$global:ProfileFailure -or $global:Fixture.DHCPCalls -ne 1 -or $global:Fixture.ProfileCalls -ne $expectedCalls){throw 'foreign profile falsely succeeded or permitted a category write'}
'fixture passed'
`
					fixture := networkPowerShellFixture + networkIdentifyingProfileFixture
					if action == "restore" {
						fixture += networkAppliedFixture
					}
					fixture += "$global:Fixture.AfterIP='" + change + "'\n"
					out, err := networkFixtureRun(t, context.Background(), fixture+script, profileIdentifyingRequest(t, action, "Private"))
					if err != nil || !strings.Contains(string(out), "fixture passed") {
						t.Fatalf("post-IPv4 foreign profile must fail without category writes: %v %s", err, out)
					}
				})
			}
		})
	}
}
