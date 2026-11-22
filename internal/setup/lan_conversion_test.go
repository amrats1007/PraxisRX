package setup

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

type conversionTestEffects struct {
	*phraseEffects
	network        *hostNetworkTestController
	certNames      []string
	renewals       int
	packages       int
	fail, panicAt  string
	checkedRuntime bool
}

func (f *conversionTestEffects) SetupNetworkController() NetworkController { return f.network }

func (f *conversionTestEffects) VerifyLANConversionTLS(_ context.Context, base, target Plan) (bool, error) {
	if f.service.Running {
		return false, errors.New("TLS CLI cannot verify while the service holds the instance lock")
	}
	if !isLANConversionOf(base, target) {
		return false, errors.New("unrelated conversion authority")
	}
	if f.fail == "tls-check" {
		return false, errors.New("synthetic TLS authority failure")
	}
	for _, name := range target.SANs {
		if !slices.Contains(f.certNames, name) {
			return false, nil
		}
	}
	return true, nil
}

func (f *conversionTestEffects) RunServer(ctx context.Context, p Plan, args []string, secret string) error {
	switch args[0] {
	case "tls-renew":
		f.commands = append(f.commands, args[0])
		if f.service.Running {
			return errors.New("renewal requires the stopped service")
		}
		if f.fail == "tls-renew" {
			return errors.New("synthetic TLS renewal failure")
		}
		f.renewals++
		f.certNames = strings.Split(args[len(args)-1], ",")
		return nil
	case "start":
		if f.fail == "start" && p.LAN {
			f.commands = append(f.commands, args[0])
			return errors.New("synthetic service start failure")
		}
	}
	return f.phraseEffects.RunServer(ctx, p, args, secret)
}

func (f *conversionTestEffects) CheckPublicationPath(ctx context.Context, p Plan, path string) error {
	// Fail exactly one publication: the staged network runtime or the staged
	// converted journal. Reads and the revert's own publications still work.
	for _, entry := range stagedFiles(p.ConfigDir) {
		if f.fail == "runtime" && path == p.ConfigFile {
			var candidate Runtime
			if json.Unmarshal(entry, &candidate) == nil && candidate.Listen == ":8443" {
				f.fail = ""
				return errors.New("synthetic runtime publication failure")
			}
		}
		if f.fail == "commit" && path == p.JournalFile {
			var candidate journal
			if json.Unmarshal(entry, &candidate) == nil && candidate.Complete && candidate.Plan.LAN {
				f.fail = ""
				return errors.New("synthetic conversion commit failure")
			}
		}
	}
	return f.phraseEffects.CheckPublicationPath(ctx, p, path)
}

func stagedFiles(dir string) [][]byte {
	entries, _ := os.ReadDir(dir)
	staged := [][]byte{}
	for _, entry := range entries {
		if strings.HasSuffix(entry.Name(), ".pending") {
			raw, _ := os.ReadFile(filepath.Join(dir, entry.Name()))
			staged = append(staged, raw)
		}
	}
	return staged
}

func (f *conversionTestEffects) AddFirewall(ctx context.Context, p Plan) (bool, error) {
	if !p.LAN {
		return false, errors.New("local mode must not open the firewall")
	}
	if f.fail == "firewall" {
		f.firewall = true
		return true, errors.New("synthetic firewall verification failure")
	}
	return f.testEffects.AddFirewall(ctx, p)
}

func (f *conversionTestEffects) WaitReady(ctx context.Context, p Plan) error {
	if !f.service.Running {
		return errors.New("service is not running")
	}
	raw, err := os.ReadFile(p.ConfigFile)
	if err != nil {
		return err
	}
	var saved Runtime
	if err = json.Unmarshal(raw, &saved); err != nil || saved != p.Runtime {
		return errors.New("running service configuration differs from the verified plan")
	}
	f.checkedRuntime = true
	if p.LAN && f.panicAt == "health" {
		panic("synthetic power loss")
	}
	if p.LAN && f.fail == "health" {
		return errors.New("synthetic network readiness failure")
	}
	return f.testEffects.WaitReady(ctx, p)
}

func (f *conversionTestEffects) PublishClientPackage(_ context.Context, p Plan) (string, error) {
	if !p.LAN {
		return "", nil
	}
	f.packages++
	dir := filepath.Join(p.AppDir, "ClientSetup")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, "PraxisRX-Client-Package.zip")
	return path, os.WriteFile(path, []byte("client package"), 0600)
}

func testLocations(p Plan) Locations {
	return Locations{ProgramFiles: filepath.Dir(p.AppDir), ProgramData: filepath.Dir(filepath.Dir(p.ConfigDir))}
}

// testExistingPlan mirrors ExistingPlan without the native ProgramData
// authority check, which only accepts the real managed namespace.
func testExistingPlan(loc Locations) (Plan, bool, error) {
	j, err := readJournal(filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json"))
	if err != nil {
		return Plan{}, false, err
	}
	p, err := effectiveJournalPlan(j)
	return p, err == nil, err
}

func conversionRequest() LANConversionRequest {
	return LANConversionRequest{Hostname: "CLINIC-PC", LANIPs: []string{"192.168.10.20"}, Network: hostNetworkFixture()}
}

// A complete This computer only installation with a generated recovery phrase.
func localConversionFixture(t *testing.T) (Plan, []byte, *conversionTestEffects, string) {
	t.Helper()
	p, payload := testPlan(t), testPayload(t)
	f := &conversionTestEffects{phraseEffects: &phraseEffects{testEffects: &testEffects{}}, network: &hostNetworkTestController{plan: p, before: hostNetworkBefore()}, certNames: []string{"PraxisRX"}}
	result, err := Install(context.Background(), p, payload, "", f, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.RecoveryPassphrase == "" || !f.service.Running || f.firewall {
		t.Fatal("fixture is not a running local-only installation with a generated phrase")
	}
	if err = os.WriteFile(filepath.Join(p.Runtime.DataDir, "clinical-record.fixture"), []byte("retained clinical data"), 0600); err != nil {
		t.Fatal(err)
	}
	f.commands = nil
	return p, payload, f, result.RecoveryPassphrase
}

func assertLocalModeRetained(t *testing.T, p Plan, f *conversionTestEffects, binding string) {
	t.Helper()
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(j.Plan, p) || j.LANConversion != nil || j.Network != nil || !j.Complete || j.RecoveryBinding != binding {
		t.Fatalf("local installation authority was not restored: %+v", j)
	}
	raw, _ := os.ReadFile(p.ConfigFile)
	var saved Runtime
	if json.Unmarshal(raw, &saved) != nil || saved != p.Runtime {
		t.Fatalf("local runtime was not restored: %s", raw)
	}
	if f.firewall || f.network.applied || !f.service.Running {
		t.Fatalf("host changes remain after revert: firewall=%v network=%v running=%v", f.firewall, f.network.applied, f.service.Running)
	}
	if complete, err := existingHostComplete(testLocations(p), testExistingPlan, readJournal); err != nil || !complete {
		t.Fatalf("restored local installation is not complete: %v", err)
	}
	if b, _ := os.ReadFile(filepath.Join(p.Runtime.DataDir, "clinical-record.fixture")); string(b) != "retained clinical data" {
		t.Fatal("clinical data changed")
	}
}

func TestLANConversionSwitchesInstalledClinicToNetworkMode(t *testing.T) {
	p, payload, f, phrase := localConversionFixture(t)
	before, _ := readJournal(p.JournalFile)
	binding := recoveryPhraseBinding(before)
	stash, _ := os.ReadFile(filepath.Join(p.ConfigDir, "generated-recovery.dpapi"))
	result, err := ConvertToLAN(context.Background(), p, conversionRequest(), payload, f, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !result.ConvertedToLAN || !result.Existing || result.Origin != "https://PraxisRX:8443" || result.ClientPackageFile == "" || result.RecoveryPassphrase != phrase {
		t.Fatalf("unexpected conversion result: %+v", result)
	}
	target, err := LANConversionPlan(p, conversionRequest())
	if err != nil {
		t.Fatal(err)
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(j.Plan, target) || !j.Complete || j.LANConversion != nil || j.Network == nil || j.Network.Phase != "applied" || j.RecoveryBinding != binding {
		t.Fatalf("converted journal is inconsistent: %+v", j)
	}
	raw, _ := os.ReadFile(p.ConfigFile)
	var saved Runtime
	if json.Unmarshal(raw, &saved) != nil || saved != target.Runtime || saved.Listen != ":8443" || saved.LANOrigin != p.Runtime.LANOrigin || saved.DataDir != p.Runtime.DataDir {
		t.Fatalf("converted runtime is inconsistent: %s", raw)
	}
	for _, name := range []string{"PraxisRX", "CLINIC-PC", "192.168.10.20", "192.168.10.50"} {
		if !slices.Contains(f.certNames, name) {
			t.Fatalf("certificate lacks %s: %v", name, f.certNames)
		}
	}
	if f.renewals != 1 || !f.firewall || !f.network.applied || !f.service.Running || f.packages != 1 || f.wraps != 1 {
		t.Fatalf("host effects incomplete: renewals=%d firewall=%v network=%v running=%v packages=%d wraps=%d", f.renewals, f.firewall, f.network.applied, f.service.Running, f.packages, f.wraps)
	}
	if after, _ := os.ReadFile(filepath.Join(p.ConfigDir, "generated-recovery.dpapi")); !bytes.Equal(stash, after) {
		t.Fatal("conversion replaced the retained recovery phrase")
	}
	existing, ok, err := testExistingPlan(testLocations(p))
	if err != nil || !ok || !reflect.DeepEqual(existing, target) {
		t.Fatalf("existing plan after conversion: %v", err)
	}
	if b, _ := os.ReadFile(filepath.Join(p.Runtime.DataDir, "clinical-record.fixture")); string(b) != "retained clinical data" {
		t.Fatal("clinical data changed")
	}
	// The converted installation resumes like any LAN installation.
	again, err := Install(context.Background(), target, payload, "", f, nil)
	if err != nil || again.RecoveryPassphrase != phrase || f.renewals != 1 {
		t.Fatalf("converted installation did not resume cleanly: %v", err)
	}
	if _, err = ConvertToLAN(context.Background(), target, conversionRequest(), payload, f, nil); err == nil {
		t.Fatal("a network installation was converted again")
	}
}

func TestLANConversionFailureRestoresThisComputerOnlyMode(t *testing.T) {
	for _, failure := range []string{"tls-check", "tls-renew", "runtime", "network", "firewall", "start", "health", "commit"} {
		t.Run(failure, func(t *testing.T) {
			p, payload, f, phrase := localConversionFixture(t)
			before, _ := readJournal(p.JournalFile)
			binding := recoveryPhraseBinding(before)
			f.fail = failure
			f.network.fail = failure == "network"
			_, err := ConvertToLAN(context.Background(), p, conversionRequest(), payload, f, nil)
			if !errors.Is(err, ErrLANConversionReverted) {
				t.Fatalf("failure did not report a restored local mode: %v", err)
			}
			assertLocalModeRetained(t, p, f, binding)
			if failure == "network" && !f.network.restored {
				t.Fatal("applied adapter settings were not restored")
			}
			f.fail, f.network.fail = "", false
			resumed, err := Install(context.Background(), p, payload, "", f, nil)
			if err != nil || resumed.RecoveryPassphrase != phrase {
				t.Fatalf("restored local installation cannot resume: %v", err)
			}
			if _, err = ConvertToLAN(context.Background(), p, conversionRequest(), payload, f, nil); err != nil {
				t.Fatalf("conversion retry failed: %v", err)
			}
		})
	}
}

func TestInterruptedLANConversionIsRestoredOnResume(t *testing.T) {
	p, payload, f, phrase := localConversionFixture(t)
	before, _ := readJournal(p.JournalFile)
	binding := recoveryPhraseBinding(before)
	f.panicAt = "health"
	func() {
		defer func() {
			if recover() == nil {
				t.Fatal("synthetic interruption did not occur")
			}
		}()
		ConvertToLAN(context.Background(), p, conversionRequest(), payload, f, nil)
	}()
	f.panicAt = ""
	j, err := readJournal(p.JournalFile)
	if err != nil || j.LANConversion == nil || j.Complete || !reflect.DeepEqual(j.Plan, p) {
		t.Fatalf("interruption did not leave a pending conversion record: %+v %v", j, err)
	}
	if !f.firewall || !f.network.applied || !f.service.Running {
		t.Fatal("fixture did not interrupt after host changes")
	}
	existing, ok, err := testExistingPlan(testLocations(p))
	if err != nil || !ok || !reflect.DeepEqual(existing, p) {
		t.Fatalf("pending conversion does not resume as the local plan: %v", err)
	}
	if _, err = ConvertToLAN(context.Background(), p, conversionRequest(), payload, f, nil); !errors.Is(err, ErrLANConversionPending) {
		t.Fatalf("a second conversion started over a pending one: %v", err)
	}
	result, err := Install(context.Background(), existing, payload, "", f, nil)
	if err != nil || result.RecoveryPassphrase != phrase || result.ClientPackageFile != "" {
		t.Fatalf("resume did not restore and complete local mode: %+v %v", result, err)
	}
	assertLocalModeRetained(t, p, f, binding)
	if _, err = ConvertToLAN(context.Background(), p, conversionRequest(), payload, f, nil); err != nil {
		t.Fatalf("conversion after restored interruption failed: %v", err)
	}
}

func TestLANConversionPreconditionsLeaveInstallationUnchanged(t *testing.T) {
	cases := map[string]struct {
		prepare func(*testing.T, Plan, *conversionTestEffects) ([]byte, LANConversionRequest)
		want    error
	}{
		"incomplete": {func(t *testing.T, p Plan, f *conversionTestEffects) ([]byte, LANConversionRequest) {
			j, _ := readJournal(p.JournalFile)
			j.Complete = false
			if err := saveJournal(p.JournalFile, j); err != nil {
				t.Fatal(err)
			}
			return testPayload(t), conversionRequest()
		}, ErrLANConversionIncomplete},
		"service": {func(t *testing.T, p Plan, f *conversionTestEffects) ([]byte, LANConversionRequest) {
			f.service = ServiceInfo{}
			return testPayload(t), conversionRequest()
		}, ErrLANConversionService},
		"release": {func(t *testing.T, p Plan, f *conversionTestEffects) ([]byte, LANConversionRequest) {
			return otherReleasePayload(t), conversionRequest()
		}, nil},
		"public-network": {func(t *testing.T, p Plan, f *conversionTestEffects) ([]byte, LANConversionRequest) {
			f.network.before.Category = "Public"
			request := conversionRequest()
			request.Network.MakePrivate = false
			return testPayload(t), request
		}, nil},
		"no-network": {func(t *testing.T, p Plan, f *conversionTestEffects) ([]byte, LANConversionRequest) {
			request := conversionRequest()
			request.Network = nil
			return testPayload(t), request
		}, nil},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			p, _, f, _ := localConversionFixture(t)
			payload, request := test.prepare(t, p, f)
			journalBefore, _ := os.ReadFile(p.JournalFile)
			runtimeBefore, _ := os.ReadFile(p.ConfigFile)
			_, err := ConvertToLAN(context.Background(), p, request, payload, f, nil)
			if err == nil || (test.want != nil && !errors.Is(err, test.want)) || errors.Is(err, ErrLANConversionReverted) {
				t.Fatalf("precondition was not refused before changes: %v", err)
			}
			journalAfter, _ := os.ReadFile(p.JournalFile)
			runtimeAfter, _ := os.ReadFile(p.ConfigFile)
			if !bytes.Equal(journalBefore, journalAfter) || !bytes.Equal(runtimeBefore, runtimeAfter) || f.firewall || f.network.applied || f.renewals != 0 || slices.Contains(f.commands, "stop") {
				t.Fatal("refused conversion changed the installation")
			}
		})
	}
}

// A different executable digest is a different release.
func otherReleasePayload(t *testing.T) []byte {
	t.Helper()
	binary := []byte("another synthetic clinic executable")
	h := sha256.Sum256(binary)
	meta, _ := json.Marshal(map[string]string{"version": "PraxisRX test", "sha256": hex.EncodeToString(h[:])})
	var out bytes.Buffer
	w := zip.NewWriter(&out)
	for name, body := range map[string][]byte{"clinic-server.exe": binary, "release.json": meta, "third-party-notices.txt": []byte("test notices")} {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.Write(body); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestUpdateHistoryBindingAcceptsOnlyExactLANConversion(t *testing.T) {
	p := testPlan(t)
	target, err := LANConversionPlan(p, conversionRequest())
	if err != nil {
		t.Fatal(err)
	}
	if !sameUpdateHistoryPlan(p, p) || !sameUpdateHistoryPlan(target, target) || !sameUpdateHistoryPlan(target, p) {
		t.Fatal("same installation history was rejected")
	}
	if sameUpdateHistoryPlan(p, target) {
		t.Fatal("network-mode history was accepted for a local plan")
	}
	for name, change := range map[string]func(*Plan){
		"data":     func(q *Plan) { q.Runtime.DataDir = filepath.Join(filepath.Dir(q.Runtime.DataDir), "other") },
		"backup":   func(q *Plan) { q.Runtime.BackupDir = filepath.Join(filepath.Dir(q.Runtime.BackupDir), "other") },
		"origin":   func(q *Plan) { q.Runtime.LANOrigin = "https://other:8443" },
		"primary":  func(q *Plan) { q.SANs[0] = "other" },
		"listener": func(q *Plan) { q.Runtime.Listen = "0.0.0.0:8443" },
		"steps":    func(q *Plan) { q.Steps = q.Steps[1:] },
		"bitlock":  func(q *Plan) { q.Runtime.RequireBitLocker = true },
	} {
		t.Run(name, func(t *testing.T) {
			changed := target
			changed.SANs = append([]string(nil), target.SANs...)
			changed.Steps = append([]string(nil), target.Steps...)
			change(&changed)
			if sameUpdateHistoryPlan(changed, p) {
				t.Fatal("history from a different installation was accepted")
			}
		})
	}
}

func TestJournalRejectsInconsistentLANConversionRecord(t *testing.T) {
	p, _, _, _ := localConversionFixture(t)
	j, _ := readJournal(p.JournalFile)
	target, err := LANConversionPlan(p, conversionRequest())
	if err != nil {
		t.Fatal(err)
	}
	for name, change := range map[string]func(*journal){
		"complete":   func(j *journal) { j.Complete = true },
		"no-binding": func(j *journal) { j.RecoveryBinding = "" },
		"foreign":    func(j *journal) { j.LANConversion.Target.Runtime.DataDir = filepath.Join(t.TempDir(), "foreign") },
		"update":     func(j *journal) { j.ActiveUpdateID = "00000000-0000-4000-8000-000000000000" },
	} {
		t.Run(name, func(t *testing.T) {
			candidate := j
			candidate.Complete = false
			candidate.RecoveryBinding = recoveryPhraseBinding(j)
			candidate.LANConversion = &lanConversion{Target: target}
			change(&candidate)
			if err := validateLANConversionJournal(candidate); err == nil {
				t.Fatal("inconsistent conversion record was accepted")
			}
		})
	}
	valid := j
	valid.Complete = false
	valid.RecoveryBinding = recoveryPhraseBinding(j)
	valid.LANConversion = &lanConversion{Target: target}
	if err := validateLANConversionJournal(valid); err != nil {
		t.Fatalf("valid conversion record rejected: %v", err)
	}
}
