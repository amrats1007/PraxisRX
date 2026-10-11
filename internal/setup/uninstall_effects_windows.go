//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

type nativeUninstallArtifacts struct {
	evidence               []uninstallArtifactEvidence
	effects                []uninstallEffect
	summary, retained      []string
	closers                []func()
	remaining              []string
	publicPin              *platform.UninstallFiles
	networkJournalPin      *platform.UninstallFiles
	publicPath, publicHash string
}

func (a *nativeUninstallArtifacts) Evidence() []uninstallArtifactEvidence {
	return append([]uninstallArtifactEvidence(nil), a.evidence...)
}
func (a *nativeUninstallArtifacts) Effects() []uninstallEffect {
	return append([]uninstallEffect(nil), a.effects...)
}
func (a *nativeUninstallArtifacts) Summary() []string  { return append([]string(nil), a.summary...) }
func (a *nativeUninstallArtifacts) Retained() []string { return append([]string(nil), a.retained...) }
func (a *nativeUninstallArtifacts) Close() {
	for _, close := range a.closers {
		close()
	}
	a.closers = nil
}

// Release installation inspection pins for the verified inventory transfer.
// Artifact effect handles remain live for their authenticated mutations.
func (a *nativeUninstallArtifacts) releaseInventoryPins() {
	if a.publicPin != nil {
		a.publicPin.Close()
		a.publicPin = nil
	}
	if a.networkJournalPin != nil {
		a.networkJournalPin.Close()
		a.networkJournalPin = nil
	}
}

func inspectNativeUninstallArtifacts(ctx context.Context, p Plan, saved []uninstallArtifactEvidence, m *uninstallManifest) (_ *nativeUninstallArtifacts, err error) {
	a := &nativeUninstallArtifacts{}
	defer func() {
		if err != nil {
			a.Close()
		}
	}()
	if m != nil {
		for _, e := range saved {
			if err = a.restoreArtifact(ctx, p, e, m); err != nil {
				return nil, err
			}
		}
	} else {
		path := filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt")
		pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
		if e != nil {
			return nil, e
		}
		a.closers = append(a.closers, pin.Close)
		b, e := pin.ReadFile(ctx, path, 1<<20)
		if e != nil {
			return nil, e
		}
		der, e := uninstallPublicDER(b)
		if e != nil {
			return nil, e
		}
		if e = a.captureCertificate(ctx, der, "LocalMachine", nil); e != nil {
			return nil, e
		}
		h := sha256.Sum256(b)
		a.publicPin, a.publicPath, a.publicHash = pin, path, hex.EncodeToString(h[:])
		a.summary = append(a.summary, uninstallCertDescription(der))
		if e = a.captureShortcuts(ctx, p.Runtime.LANOrigin, nil); e != nil {
			return nil, e
		}
		if e = a.captureHosts(ctx, p, nil); e != nil {
			return nil, e
		}
		if p.LAN {
			if e = a.captureFirewall(ctx, p, nil); e != nil {
				return nil, e
			}
			if e = a.captureNetwork(ctx, p, nil); e != nil {
				return nil, e
			}
		}
	}
	a.retained = append(a.retained, "external/cloud backup archives and browser profiles")
	status := platform.CloudflaredStatus("cloudflared")
	if installed, ok := status["installed"].(bool); !ok || installed {
		a.retained = append(a.retained, "cloudflared service/configuration: no authenticated installation binding; retained")
	}
	return a, nil
}

func (a *nativeUninstallArtifacts) restoreArtifact(ctx context.Context, p Plan, e uninstallArtifactEvidence, m *uninstallManifest) error {
	switch e.Kind {
	case "certificate":
		der, err := base64.StdEncoding.DecodeString(e.Evidence)
		if err != nil || len(der) == 0 || len(der) > 1<<20 {
			return errors.New("uninstall receipt root certificate evidence is invalid")
		}
		if _, err = uninstallPublicDER(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})); err != nil {
			return err
		}
		return a.captureCertificate(ctx, der, e.Path, &artifactRetry{e: e, m: m})
	case "shortcut":
		if e.Origin != p.Runtime.LANOrigin {
			return errors.New("uninstall receipt shortcut origin differs")
		}
		return a.captureShortcut(ctx, e.Path, e.Origin, &artifactRetry{e: e, m: m})
	case "hosts":
		return a.captureHosts(ctx, p, &artifactRetry{e: e, m: m})
	case "firewall":
		if !p.LAN {
			return errors.New("uninstall receipt firewall scope differs")
		}
		return a.captureFirewall(ctx, p, &artifactRetry{e: e, m: m})
	case "network":
		return a.captureNetwork(ctx, p, &artifactRetry{e: e, m: m})
	default:
		return errors.New("uninstall receipt contains an unsupported artifact")
	}
}

type artifactRetry struct {
	e uninstallArtifactEvidence
	m *uninstallManifest
}

func uninstallHostsArtifactName(retry *artifactRetry) (string, error) {
	const canonical = "hosts:managed PraxisRX alias"
	if retry == nil {
		return canonical, nil
	}
	if retry.m == nil || retry.e.Kind != "hosts" || (retry.e.Name != canonical && retry.e.Name != "hosts:managed "+previousAliasHostname+" alias") {
		return "", errors.New("uninstall receipt hosts artifact name is unrelated")
	}
	// Intent/Done keys and authenticated artifact evidence are immutable.
	return retry.e.Name, nil
}

func (a *nativeUninstallArtifacts) captureCertificate(ctx context.Context, der []byte, scope string, retry *artifactRetry) error {
	if scope != "LocalMachine" {
		return errors.New("uninstall certificate store scope is invalid")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	flags := uint32(windows.CERT_SYSTEM_STORE_LOCAL_MACHINE | windows.CERT_STORE_OPEN_EXISTING_FLAG)
	root, _ := windows.UTF16PtrFromString("ROOT")
	store, err := windows.CertOpenStore(windows.CERT_STORE_PROV_SYSTEM, 0, 0, flags, uintptr(unsafe.Pointer(root)))
	if err != nil {
		return err
	}
	closed := false
	close := func() {
		if !closed {
			windows.CertCloseStore(store, 0)
			closed = true
		}
	}
	a.closers = append(a.closers, close)
	h := sha256.Sum256(der)
	name := "certificate:" + scope + " ROOT SHA256 " + hex.EncodeToString(h[:])
	if retry != nil && retry.e.Name != name {
		return errors.New("uninstall certificate evidence name differs")
	}
	find := func() (*windows.CertContext, error) {
		var previous *windows.CertContext
		for count := 0; count < 32768; count++ {
			next, e := windows.CertEnumCertificatesInStore(store, previous)
			if e != nil {
				if errors.Is(e, syscall.Errno(windows.CRYPT_E_NOT_FOUND)) || errors.Is(e, windows.ERROR_NO_MORE_FILES) {
					return nil, nil
				}
				return nil, e
			}
			previous = next
			if bytes.Equal(unsafe.Slice(next.EncodedCert, next.Length), der) {
				return next, nil
			}
		}
		if previous != nil {
			windows.CertFreeCertificateContext(previous)
		}
		return nil, errors.New("certificate store exceeds bounded uninstall inventory")
	}
	found, err := find()
	if err != nil {
		return err
	}
	if found == nil {
		close()
		if retry != nil && !retry.m.Intent[name] {
			return errors.New("uninstall root trust disappeared without recorded intent")
		}
		if retry == nil {
			return nil
		}
	} else {
		windows.CertFreeCertificateContext(found)
		if retry != nil && retry.m.Done[name] {
			return errors.New("uninstall removed root trust was reintroduced")
		}
	}
	evidence := uninstallArtifactEvidence{Name: name, Kind: "certificate", Path: scope, Evidence: base64.StdEncoding.EncodeToString(der)}
	if retry != nil {
		evidence = retry.e
	}
	a.evidence = append(a.evidence, evidence)
	a.summary = append(a.summary, name)
	a.effects = append(a.effects, uninstallEffect{Name: name, Apply: func(ctx context.Context) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if closed {
			return nil
		}
		for {
			match, e := find()
			if e != nil {
				return e
			}
			if match == nil {
				close()
				return nil
			}
			if e = windows.CertDeleteCertificateFromStore(match); e != nil {
				return e
			}
		}
	}})
	return nil
}

func uninstallShortcutDirectories() ([]string, error) {
	ids := []*windows.KNOWNFOLDERID{windows.FOLDERID_PublicDesktop, windows.FOLDERID_CommonPrograms}
	var paths []string
	for _, id := range ids {
		dir, e := windows.KnownFolderPath(id, windows.KF_FLAG_DEFAULT)
		if e != nil {
			return nil, e
		}
		paths = append(paths, filepath.Join(dir, "PraxisRX.url"))
	}
	return paths, nil
}
func (a *nativeUninstallArtifacts) captureShortcuts(ctx context.Context, origin string, retry *artifactRetry) error {
	paths, e := uninstallShortcutDirectories()
	if e != nil {
		return e
	}
	for _, path := range paths {
		if e = a.captureShortcut(ctx, path, origin, retry); e != nil {
			return e
		}
	}
	return nil
}
func (a *nativeUninstallArtifacts) captureShortcut(ctx context.Context, path, origin string, retry *artifactRetry) error {
	allowed, e := uninstallShortcutDirectories()
	if e != nil {
		return e
	}
	valid := false
	for _, candidate := range allowed {
		if strings.EqualFold(path, candidate) {
			valid = true
		}
	}
	if !valid {
		return errors.New("uninstall shortcut path is outside exact native locations")
	}
	if _, e = os.Lstat(path); os.IsNotExist(e) {
		if retry != nil && !retry.m.Intent[retry.e.Name] {
			return errors.New("uninstall shortcut disappeared without recorded intent")
		}
		if retry != nil {
			a.evidence = append(a.evidence, retry.e)
			a.summary = append(a.summary, retry.e.Name)
			a.effects = append(a.effects, uninstallEffect{Name: retry.e.Name, Apply: func(context.Context) error { return nil }})
		}
		return nil
	} else if e != nil {
		return e
	}
	pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path}})
	if e != nil {
		return e
	}
	closed := false
	close := func() {
		if !closed {
			pin.Close()
			closed = true
		}
	}
	a.closers = append(a.closers, close)
	b, e := pin.ReadFile(ctx, path, 64<<10)
	if e != nil {
		return e
	}
	expected := []byte("[InternetShortcut]\r\nURL=" + origin + "/\r\n")
	if !bytes.Equal(b, expected) {
		close()
		if retry != nil {
			return errors.New("uninstall shortcut changed")
		}
		a.retained = append(a.retained, "unrelated or manually modified shortcut: "+path)
		a.remaining = append(a.remaining, "manually modified shortcut requires local review: "+path)
		return nil
	}
	h := sha256.Sum256(b)
	name := "shortcut:" + path
	encoded := hex.EncodeToString(h[:])
	if retry != nil && (retry.e.Name != name || retry.e.Evidence != encoded || retry.m.Done[name]) {
		return errors.New("uninstall shortcut evidence changed or was reintroduced")
	}
	evidence := uninstallArtifactEvidence{Name: name, Kind: "shortcut", Path: path, Origin: origin, Evidence: encoded}
	a.evidence = append(a.evidence, evidence)
	a.summary = append(a.summary, name)
	a.effects = append(a.effects, uninstallEffect{Name: name, Apply: func(ctx context.Context) error {
		raw, e := pin.ReadFile(ctx, path, 64<<10)
		if e != nil {
			return e
		}
		if !bytes.Equal(raw, expected) {
			return errors.New("uninstall shortcut changed during confirmation")
		}
		if e = pin.Delete(ctx, path); e != nil {
			return e
		}
		close()
		return nil
	}})
	return nil
}

func (a *nativeUninstallArtifacts) captureHosts(ctx context.Context, p Plan, retry *artifactRetry) error {
	if !lanAliasApplies(p) {
		if retry != nil {
			return errors.New("uninstall receipt hosts artifact is unrelated")
		}
		return nil
	}
	name, e := uninstallHostsArtifactName(retry)
	if e != nil {
		return e
	}
	system, e := windows.GetSystemDirectory()
	if e != nil {
		return e
	}
	path := filepath.Join(system, "drivers", "etc", "hosts")
	f, e := openPinnedHosts(ctx, path)
	if e != nil {
		return e
	}
	closed := false
	close := func() {
		if !closed {
			f.Close()
			closed = true
		}
	}
	a.closers = append(a.closers, close)
	if e = verifyPinnedHostsAuthority(f, path, filepath.Dir(system)); e != nil {
		return e
	}
	raw, e := io.ReadAll(io.LimitReader(f, maxHostsBytes+1))
	if e != nil {
		return e
	}
	owned, manual, e := ownedAliasLines(raw)
	if e != nil {
		return e
	}
	if manual {
		a.retained = append(a.retained, "manual/unmarked PraxisRX hosts mappings")
		a.remaining = append(a.remaining, "manual/unmarked PraxisRX hosts mappings")
	}
	if len(owned) > 1 {
		return errors.New("uninstall found duplicate managed hosts mappings")
	}
	if len(owned) == 0 {
		close()
		if retry != nil {
			if !retry.m.Intent[name] {
				return errors.New("uninstall hosts mapping disappeared without recorded intent")
			}
			a.evidence = append(a.evidence, retry.e)
			a.effects = append(a.effects, uninstallEffect{Name: name, Apply: func(context.Context) error { return nil }})
			a.summary = append(a.summary, name)
		}
		return nil
	}
	before := sha256.Sum256(raw)
	replacement, _, e := removeLANAlias(raw)
	if e != nil {
		return e
	}
	after := sha256.Sum256(replacement)
	encoded := hex.EncodeToString(before[:]) + ":" + hex.EncodeToString(after[:])
	if retry != nil && (retry.e.Name != name || retry.e.Path != path || retry.e.Evidence != encoded || retry.m.Done[name]) {
		return errors.New("uninstall hosts evidence changed or was reintroduced")
	}
	evidence := uninstallArtifactEvidence{Name: name, Kind: "hosts", Path: path, Evidence: encoded}
	a.evidence = append(a.evidence, evidence)
	a.summary = append(a.summary, name)
	a.effects = append(a.effects, uninstallEffect{Name: name, Apply: func(ctx context.Context) error {
		_, e := rewritePinnedHosts(ctx, f, func(b []byte) ([]byte, bool, error) {
			if sha256.Sum256(b) != before {
				return b, false, errors.New("uninstall hosts bytes changed during confirmation")
			}
			return removeLANAlias(b)
		})
		if e == nil {
			clearLocalResolverCache()
			close()
		}
		return e
	}})
	return nil
}

type uninstallFirewallDescriptor struct {
	ID   string             `json:"id"`
	Rule firewallDescriptor `json:"rule"`
}

func queryUninstallFirewall(ctx context.Context) ([]uninstallFirewallDescriptor, error) {
	const script = `$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$found=@(Get-NetFirewallRule -PolicyStore PersistentStore -ErrorAction Stop | Where-Object {$_.DisplayName -eq 'PraxisRX Clinic LAN'});$result=@(foreach($r in $found){$p=$r|Get-NetFirewallPortFilter -ErrorAction Stop;$a=$r|Get-NetFirewallApplicationFilter -ErrorAction Stop;$d=$r|Get-NetFirewallAddressFilter -ErrorAction Stop;@{id=[string]$r.Name;rule=@{name=[string]$r.DisplayName;enabled=[string]$r.Enabled;action=[string]$r.Action;direction=[string]$r.Direction;profile=[string]$r.Profile;program=[string]$a.Program;protocol=[string]$p.Protocol;localPort=@($p.LocalPort);localAddress=@($d.LocalAddress);remoteAddress=@($d.RemoteAddress)}}});ConvertTo-Json -InputObject $result -Depth 5 -Compress`
	b, e := runUninstallPowerShell(ctx, script, nil)
	if e != nil {
		return nil, e
	}
	var descriptors []uninstallFirewallDescriptor
	if decodeRepairJSON(b, &descriptors, true) != nil || len(descriptors) > 16 {
		return nil, errors.New("uninstall firewall evidence is invalid")
	}
	return descriptors, nil
}
func runUninstallPowerShell(ctx context.Context, script string, env []string) ([]byte, error) {
	system, e := windows.GetSystemDirectory()
	if e != nil {
		return nil, e
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.Env = append(os.Environ(), env...)
	var out, fail boundedOutput
	cmd.Stdout = &out
	cmd.Stderr = &fail
	if e = cmd.Run(); e != nil {
		return nil, errors.New("uninstall firewall operation could not verify exact local rule evidence")
	}
	return out.Bytes(), nil
}
func (a *nativeUninstallArtifacts) captureFirewall(ctx context.Context, p Plan, retry *artifactRetry) error {
	name := "firewall:exact PraxisRX Clinic LAN rule"
	rules, e := queryUninstallFirewall(ctx)
	if e != nil {
		return e
	}
	if len(rules) == 0 {
		if retry != nil {
			if !retry.m.Intent[name] {
				return errors.New("uninstall firewall rule disappeared without recorded intent")
			}
			a.evidence = append(a.evidence, retry.e)
			a.effects = append(a.effects, uninstallEffect{Name: name, Apply: func(context.Context) error { return nil }})
			a.summary = append(a.summary, name)
		}
		return nil
	}
	if len(rules) != 1 || rules[0].ID == "" || validateFirewallRules([]firewallDescriptor{rules[0].Rule}, p) != nil {
		return errors.New("uninstall found an unrelated or ambiguous firewall rule; retained")
	}
	b, _ := json.Marshal(rules[0])
	encoded := base64.StdEncoding.EncodeToString(b)
	if retry != nil {
		saved, err := base64.StdEncoding.DecodeString(retry.e.Evidence)
		var original uninstallFirewallDescriptor
		if err != nil || decodeRepairJSON(saved, &original, true) != nil {
			return errors.New("uninstall saved firewall evidence is invalid")
		}
		if len(original.Rule.LocalAddress) == 0 && p.Network == nil {
			original.Rule.LocalAddress = []string{"Any"}
		}
		if retry.e.Name != name || !reflect.DeepEqual(original, rules[0]) || retry.m.Done[name] {
			return errors.New("uninstall firewall evidence changed or was reintroduced")
		}
		encoded = retry.e.Evidence
	}
	evidence := uninstallArtifactEvidence{Name: name, Kind: "firewall", Path: rules[0].ID, Evidence: encoded}
	a.evidence = append(a.evidence, evidence)
	a.summary = append(a.summary, name)
	a.effects = append(a.effects, uninstallEffect{Name: name, Apply: func(ctx context.Context) error {
		current, e := queryUninstallFirewall(ctx)
		if e != nil {
			return e
		}
		if !reflect.DeepEqual(current, rules) {
			return errors.New("uninstall firewall changed during confirmation")
		}
		const script = `$ErrorActionPreference='Stop';$r=@(Get-NetFirewallRule -PolicyStore PersistentStore -Name $env:PRAXISRX_UNINSTALL_RULE -ErrorAction Stop);if($r.Count -ne 1 -or $r[0].DisplayName -ne 'PraxisRX Clinic LAN'){throw 'changed rule'};$r[0]|Remove-NetFirewallRule -ErrorAction Stop`
		if _, e = runUninstallPowerShell(ctx, script, []string{"PRAXISRX_UNINSTALL_RULE=" + rules[0].ID}); e != nil {
			return e
		}
		remaining, e := queryUninstallFirewall(ctx)
		if e != nil {
			return e
		}
		if len(remaining) != 0 {
			return errors.New("uninstall firewall removal remains incomplete")
		}
		return nil
	}})
	return nil
}

func uninstallCertDescription(raw []byte) string {
	h := sha256.Sum256(raw)
	return fmt.Sprintf("clinic public CA SHA256 %x", h)
}
