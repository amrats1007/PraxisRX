package setup

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func testPlan(t *testing.T) Plan {
	t.Helper()
	root := t.TempDir()
	p, err := NewPlan(Locations{ProgramFiles: filepath.Join(root, "program-files"), ProgramData: filepath.Join(root, "program-data")}, Options{Hostname: "CLINIC-PC"})
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func testPayload(t *testing.T) []byte {
	t.Helper()
	binary := []byte("synthetic clinic executable")
	h := sha256.Sum256(binary)
	meta, _ := json.Marshal(map[string]string{"version": "PraxisRX test", "sha256": hex.EncodeToString(h[:])})
	var out bytes.Buffer
	w := zip.NewWriter(&out)
	for _, file := range []struct {
		name string
		body []byte
	}{{"clinic-server.exe", binary}, {"release.json", meta}, {"third-party-notices.txt", []byte("test notices")}} {
		f, err := w.Create(file.name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.Write(file.body); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

type testEffects struct {
	service       ServiceInfo
	commands      []string
	secrets       []string
	failCommand   string
	failReady     bool
	failShortcuts bool
	rejectJournal bool
	prepared      bool
	trusted       bool
	firewall      bool
	opened        string
}

func (f *testEffects) Prepare(_ context.Context, p Plan) error {
	f.prepared = true
	for _, dir := range []string{p.AppDir, p.ConfigDir, p.Runtime.StateDir, filepath.Dir(p.RecoveryFile)} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			return err
		}
	}
	return nil
}
func (f *testEffects) CheckJournalOwnership(_ context.Context, p Plan) error {
	if f.rejectJournal {
		return errors.New("untrusted pre-created journal")
	}
	return nil
}
func (f *testEffects) CheckPublicationPath(_ context.Context, p Plan, path string) error {
	return RejectReparse(path)
}
func (f *testEffects) InspectService(context.Context) (ServiceInfo, error) { return f.service, nil }
func (f *testEffects) RunServer(_ context.Context, p Plan, args []string, secret string) error {
	f.commands = append(f.commands, args[0])
	f.secrets = append(f.secrets, secret)
	if args[0] == f.failCommand {
		return errors.New("synthetic command failure")
	}
	switch args[0] {
	case "tls", "tls-resume":
		if err := os.MkdirAll(filepath.Join(p.Runtime.StateDir, "tls"), 0700); err != nil {
			return err
		}
		return os.WriteFile(filepath.Join(p.Runtime.StateDir, "tls", "state.json"), []byte("synthetic TLS completion"), 0600)
	case "init":
		if err := os.MkdirAll(filepath.Join(p.Runtime.StateDir, "keys"), 0700); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg"), []byte("encrypted recovery"), 0600); err != nil {
			return err
		}
		if err := os.WriteFile(p.RecoveryFile, []byte("encrypted recovery"), 0600); err != nil {
			return err
		}
		return os.WriteFile(filepath.Join(p.Runtime.StateDir, "bootstrap.token"), []byte("private-setup-token"), 0600)
	case "install":
		f.service = ServiceInfo{Exists: true, Executable: p.Executable, Config: p.ConfigFile}
	case "start":
		f.service.Running = true
	case "stop":
		f.service.Running = false
	case "uninstall":
		f.service = ServiceInfo{}
	}
	return nil
}
func (f *testEffects) TrustRoot(context.Context, Plan) (bool, error) {
	created := !f.trusted
	f.trusted = true
	return created, nil
}
func (f *testEffects) RemoveRoot(context.Context, Plan) error { f.trusted = false; return nil }
func (f *testEffects) AddFirewall(context.Context, Plan) (bool, error) {
	created := !f.firewall
	f.firewall = true
	return created, nil
}
func (f *testEffects) RemoveFirewall(context.Context, Plan) error { f.firewall = false; return nil }
func (f *testEffects) Shortcuts(_ context.Context, p Plan) ([]string, error) {
	dir := filepath.Join(filepath.Dir(p.AppDir), "shortcuts")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "PraxisRX.url")
	if _, err := os.Stat(path); err == nil {
		return nil, nil
	}
	if err := os.WriteFile(path, []byte(p.Runtime.LANOrigin), 0600); err != nil {
		return nil, err
	}
	if f.failShortcuts {
		return []string{path}, errors.New("synthetic second shortcut failure")
	}
	return []string{path}, nil
}
func (f *testEffects) RemoveShortcut(_ context.Context, path string) error { return os.Remove(path) }
func (f *testEffects) WaitReady(context.Context, Plan) error {
	if f.failReady {
		return errors.New("synthetic startup failure")
	}
	return nil
}

func TestPlanDefaultsToPrivateLocalModeAndOptionalBitLocker(t *testing.T) {
	p := testPlan(t)
	if p.Runtime.Listen != "127.0.0.1:8443" || p.Runtime.LANOrigin != "https://PraxisRx:8443" || p.Runtime.RequireBitLocker || !reflect.DeepEqual(p.SANs, []string{"PraxisRx"}) {
		t.Fatalf("unexpected defaults: %+v", p.Runtime)
	}
	if p.Runtime.DataDir == p.Runtime.BackupDir || filepath.VolumeName(p.Runtime.DataDir) != filepath.VolumeName(p.Runtime.BackupDir) {
		t.Fatal("default repositories should be separate folders on the same disk")
	}
	if p.Runtime.CertificateFile != filepath.Join(p.Runtime.StateDir, "tls", "server.crt") {
		t.Fatal("TLS key authority is outside protected state")
	}
	if p.Runtime.StateDir == p.Runtime.DataDir {
		t.Fatal("secret state must be separate")
	}
}

func TestLocalPlanValidationAllowsOnlyBrandedAndLegacyLoopbackOrigins(t *testing.T) {
	p := testPlan(t)
	for _, origin := range []string{"https://PraxisRx:8443", "https://localhost:8443"} {
		p.Runtime.LANOrigin = origin
		if err := p.Validate(); err != nil {
			t.Fatalf("owned local origin rejected: %q: %v", origin, err)
		}
	}
	for _, origin := range []string{"https://CLINIC-PC:8443", "https://192.168.1.50:8443", "http://PraxisRx:8443", "https://PraxisRx", "https://PraxisRx:443", "https://PraxisRx:8443/", "https://PraxisRx:8443/path", "https://PraxisRx:8443?next=remote", "https://user@PraxisRx:8443"} {
		p.Runtime.LANOrigin = origin
		if err := p.Validate(); err == nil {
			t.Fatalf("non-local authority accepted: %q", origin)
		}
	}
	p.Runtime.LANOrigin = "https://PraxisRx:8443"
	for _, listen := range []string{":8443", "0.0.0.0:8443", "192.168.1.50:8443", "127.0.0.1:443"} {
		p.Runtime.Listen = listen
		if err := p.Validate(); err == nil {
			t.Fatalf("local plan accepted non-loopback listener: %q", listen)
		}
	}
}

func TestLANPlanIncludesHostAndDetectedIPs(t *testing.T) {
	p := testPlan(t)
	got, err := NewPlan(Locations{ProgramFiles: filepath.Dir(p.AppDir), ProgramData: filepath.Dir(filepath.Dir(p.ConfigDir))}, Options{LAN: true, Hostname: "CLINIC-PC", LANIPs: []string{"192.168.1.4", "127.0.0.1", "192.168.1.4"}})
	if err != nil {
		t.Fatal(err)
	}
	if got.Runtime.Listen != ":8443" || got.Runtime.LANOrigin != "https://PraxisRx:8443" || !reflect.DeepEqual(got.SANs, []string{"PraxisRx", "CLINIC-PC", "192.168.1.4"}) {
		t.Fatalf("incorrect LAN plan: %+v", got)
	}
}

func TestLANPlanUsesFixedNameWhenOriginalHostnameIsUnavailableAndKeepsLegacyPlans(t *testing.T) {
	p := testPlan(t)
	loc := Locations{ProgramFiles: filepath.Dir(p.AppDir), ProgramData: filepath.Dir(filepath.Dir(p.ConfigDir))}
	for _, original := range []string{"", "invalid host name", "praxisrx"} {
		got, err := NewPlan(loc, Options{LAN: true, Hostname: original})
		if err != nil || got.Runtime.LANOrigin != "https://PraxisRx:8443" || !reflect.DeepEqual(got.SANs, []string{"PraxisRx"}) {
			t.Fatalf("fixed alias requires a detected hostname: %+v %v", got, err)
		}
	}
	legacy, err := NewPlan(loc, Options{LAN: true, Hostname: "CLINIC-PC"})
	if err != nil {
		t.Fatal(err)
	}
	legacy.Runtime.LANOrigin, legacy.SANs = "https://CLINIC-PC:8443", []string{"CLINIC-PC"}
	if err := legacy.Validate(); err != nil {
		t.Fatalf("existing hostname plan no longer validates: %v", err)
	}
}

func TestPassphraseAcceptsArabicByRunesAndRejectsMalformedOrOversizeInput(t *testing.T) {
	if err := ValidatePassphrase("كلمةسريةطويلةللعيادة", "كلمةسريةطويلةللعيادة"); err != nil {
		t.Fatal(err)
	}
	for _, v := range []string{"short", string([]byte{0xff}), strings.Repeat("ع", 257), "sixteencharacters\n"} {
		if ValidatePassphrase(v, v) == nil {
			t.Fatalf("invalid secret accepted: %q", v)
		}
	}
	if ValidatePassphrase("sixteencharacters", "differentcharacters") == nil {
		t.Fatal("mismatch accepted")
	}
}

func TestInstallRunsCommandsPrivatelyAndRepeatRetainsClinicFiles(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{}
	payload := testPayload(t)
	secret := "كلمةسريةطويلةللعيادة"
	result, err := Install(context.Background(), p, payload, secret, fx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(fx.commands, []string{"tls", "init", "install", "start"}) {
		t.Fatalf("commands: %v", fx.commands)
	}
	for i, s := range fx.secrets {
		if (fx.commands[i] == "init") != (s == secret) {
			t.Fatal("passphrase was sent to a non-init command")
		}
	}
	if fx.firewall || result.BootstrapToken != "private-setup-token" || result.RecoveryFile != p.RecoveryFile {
		t.Fatalf("incorrect private completion: %+v", result)
	}
	if err = os.WriteFile(filepath.Join(p.Runtime.DataDir, "clinical-records"), []byte("retained"), 0600); err != nil {
		t.Fatal(err)
	}
	fx.commands = nil
	if _, err = Install(context.Background(), p, payload, "", fx, nil); err != nil {
		t.Fatal(err)
	}
	if len(fx.commands) != 0 {
		t.Fatalf("completed reinstall reinitialized clinic: %v", fx.commands)
	}
	if b, err := os.ReadFile(filepath.Join(p.Runtime.DataDir, "clinical-records")); err != nil || string(b) != "retained" {
		t.Fatal("clinical data lost")
	}
}

func TestFailedStartupRollsBackOnlyNewServicesAndResumesOwnedState(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{failReady: true}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err == nil {
		t.Fatal("startup failure ignored")
	}
	if fx.service.Exists || fx.trusted || fx.firewall {
		t.Fatal("new privileged effects survived startup rollback")
	}
	for _, path := range []string{p.RecoveryFile, filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg")} {
		if _, err := os.Stat(path); err != nil {
			t.Fatal("encrypted recovery was removed")
		}
	}
	fx.failReady = false
	fx.commands = nil
	if _, err := Install(context.Background(), p, payload, "", fx, nil); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(fx.commands, []string{"install", "start"}) {
		t.Fatalf("resume recreated keys/TLS: %v", fx.commands)
	}
}

func TestInstallerRefusesUnownedExistingServiceOrClinicFolders(t *testing.T) {
	for _, kind := range []string{"service", "data", "backup", "state", "config", "app"} {
		t.Run(kind, func(t *testing.T) {
			p := testPlan(t)
			fx := &testEffects{}
			if kind == "service" {
				fx.service = ServiceInfo{Exists: true, Executable: "unrelated.exe"}
			} else {
				dir := map[string]string{"data": p.Runtime.DataDir, "backup": p.Runtime.BackupDir, "state": p.Runtime.StateDir, "config": p.ConfigDir, "app": p.AppDir}[kind]
				if err := os.MkdirAll(dir, 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(filepath.Join(dir, "existing"), []byte("retain"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := Install(context.Background(), p, testPayload(t), "sixteencharacters", fx, nil); err == nil {
				t.Fatal("unowned installation was accepted")
			}
			if len(fx.commands) != 0 {
				t.Fatal("unowned content triggered execution")
			}
		})
	}
}

func TestPayloadHashAndUnexpectedArchiveNamesFailBeforeExecution(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{}
	var out bytes.Buffer
	w := zip.NewWriter(&out)
	f, _ := w.Create("../clinic-server.exe")
	f.Write([]byte("bad"))
	w.Close()
	if _, err := Install(context.Background(), p, out.Bytes(), "sixteencharacters", fx, nil); err == nil {
		t.Fatal("path traversal payload accepted")
	}
	if len(fx.commands) != 0 {
		t.Fatal("unverified payload executed")
	}
}

func TestResumeValidatesRetainedTLSInsteadOfRecreatingClinicCA(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err != nil {
		t.Fatal(err)
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	j.TLS = false
	j.Complete = false
	if err = saveJournal(p.JournalFile, j); err != nil {
		t.Fatal(err)
	}
	fx.commands = nil
	if _, err = Install(context.Background(), p, payload, "", fx, nil); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(fx.commands, []string{"tls-resume"}) {
		t.Fatalf("retained clinic CA was reprovisioned: %v", fx.commands)
	}
}

func TestResumeRepublishesExistingRecoveryWithoutChangingPassphrase(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err != nil {
		t.Fatal(err)
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	j.Initialized = false
	j.Complete = false
	if err = saveJournal(p.JournalFile, j); err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(p.RecoveryFile); err != nil {
		t.Fatal(err)
	}
	fx.commands = nil
	if _, err = Install(context.Background(), p, payload, "", fx, nil); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(fx.commands, []string{"backup"}) {
		t.Fatalf("recovery key was recreated: %v", fx.commands)
	}
	if b, err := os.ReadFile(p.RecoveryFile); err != nil || string(b) != "encrypted recovery" {
		t.Fatal("retained encrypted recovery package was lost")
	}
}

func TestFailureDuringExistingInstallationDoesNotUninstallPriorService(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err != nil {
		t.Fatal(err)
	}
	fx.failReady = true
	fx.commands = nil
	if _, err := Install(context.Background(), p, payload, "", fx, nil); err == nil {
		t.Fatal("readiness failure ignored")
	}
	if !fx.service.Exists || !fx.trusted || len(fx.commands) != 0 {
		t.Fatal("existing clinical service or trust was removed")
	}
}

func TestChangedReleaseDoesNotOverwritePriorClinicalInstallation(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err != nil {
		t.Fatal(err)
	}
	changed := append([]byte{}, payload...)
	reader, _ := zip.NewReader(bytes.NewReader(changed), int64(len(changed)))
	var out bytes.Buffer
	writer := zip.NewWriter(&out)
	for _, entry := range reader.File {
		r, _ := entry.Open()
		b, _ := io.ReadAll(r)
		r.Close()
		if entry.Name == "clinic-server.exe" {
			b = []byte("different executable")
		}
		if entry.Name == "release.json" {
			h := sha256.Sum256([]byte("different executable"))
			b, _ = json.Marshal(map[string]string{"version": "new", "sha256": hex.EncodeToString(h[:])})
		}
		w, _ := writer.Create(entry.Name)
		w.Write(b)
	}
	writer.Close()
	fx.commands = nil
	if _, err := Install(context.Background(), p, out.Bytes(), "", fx, nil); err == nil {
		t.Fatal("different release overwrote installation")
	}
	if !fx.service.Exists || len(fx.commands) != 0 {
		t.Fatal("release refusal changed running clinic")
	}
	if b, err := os.ReadFile(p.Executable); err != nil || string(b) != "synthetic clinic executable" {
		t.Fatal("prior server was lost")
	}
}

func TestFailedSetupRemovesOnlyNewShortcuts(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{failShortcuts: true}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err == nil {
		t.Fatal("shortcut failure ignored")
	}
	path := filepath.Join(filepath.Dir(p.AppDir), "shortcuts", "PraxisRX.url")
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("new partial shortcut was not rolled back")
	}
	if _, err := os.Stat(p.RecoveryFile); err != nil {
		t.Fatal("shortcut failure deleted recovery")
	}
}

func TestJournalResumeCleansOnlyPrivateTemporaryReleaseFiles(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{failCommand: "tls"}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err == nil {
		t.Fatal("synthetic failure ignored")
	}
	stage := filepath.Join(p.AppDir, ".setup-12345.pending")
	if err := os.WriteFile(stage, []byte("interrupted release write"), 0600); err != nil {
		t.Fatal(err)
	}
	fx.failCommand = ""
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(stage); !os.IsNotExist(err) {
		t.Fatal("stale release staging file blocked resume")
	}
}

func TestUntrustedPrecreatedJournalCannotBeAdoptedOrRepaired(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{rejectJournal: true}
	payload := testPayload(t)
	if err := os.MkdirAll(p.ConfigDir, 0700); err != nil {
		t.Fatal(err)
	}
	h := sha256.Sum256([]byte("synthetic clinic executable"))
	j := journal{Version: 1, Plan: p, ReleaseSHA256: hex.EncodeToString(h[:]), Copied: true, TLS: true, Initialized: true, Installed: true, Complete: true}
	if err := saveJournal(p.JournalFile, j); err != nil {
		t.Fatal(err)
	}
	if _, err := Install(context.Background(), p, payload, "", fx, nil); err == nil {
		t.Fatal("attacker journal adopted")
	}
	if fx.prepared || len(fx.commands) != 0 {
		t.Fatal("untrusted namespace was repaired or attacker bytes were executed")
	}
}

func TestResumeWithPartialTLSFilesUsesOwnedTLSRecovery(t *testing.T) {
	p := testPlan(t)
	fx := &testEffects{failCommand: "tls"}
	payload := testPayload(t)
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err == nil {
		t.Fatal("synthetic interrupted TLS command succeeded")
	}
	tlsDir := filepath.Join(p.Runtime.StateDir, "tls")
	if err := os.MkdirAll(tlsDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tlsDir, "server.key"), []byte("partially published key"), 0600); err != nil {
		t.Fatal(err)
	}
	fx.failCommand = ""
	fx.commands = nil
	if _, err := Install(context.Background(), p, payload, "sixteencharacters", fx, nil); err != nil {
		t.Fatal(err)
	}
	if len(fx.commands) == 0 || fx.commands[0] != "tls-resume" {
		t.Fatalf("partial clinic authority was blindly reprovisioned: %v", fx.commands)
	}
}
