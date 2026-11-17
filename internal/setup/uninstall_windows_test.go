//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"github.com/misktech/praxisrx/internal/platform"
	"io"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A trusted journal authorizes only its native paths and exact release bytes.
func TestUninstallAuthenticatesCompleteRetainedAuthority(t *testing.T) {
	loc, files, _ := repairFixture(t)
	p, hashes, release, err := authenticateUninstall(context.Background(), loc, files)
	if err != nil {
		t.Fatal(err)
	}
	if p.Runtime.DataDir == "" || release == "" || len(hashes) != 4 || files.applied != 0 {
		t.Fatal("invalid read-only authority")
	}
}

func TestUninstallAuthenticatesInterruptedInitializedInstallation(t *testing.T) {
	loc, files, _ := repairFixture(t)
	path := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
	var j journal
	if err := json.Unmarshal(files.files[path], &j); err != nil {
		t.Fatal(err)
	}
	j.Complete, j.Installed = false, false
	files.files[path], _ = json.Marshal(j)
	p, hashes, release, err := authenticateUninstall(context.Background(), loc, files)
	if err != nil {
		t.Fatalf("failed initialized setup cannot be removed: %v", err)
	}
	if p.Executable != j.Plan.Executable || len(hashes) != 4 || release != j.ReleaseSHA256 || files.applied != 0 {
		t.Fatal("partial setup bypassed retained release authentication or changed files")
	}
}

func TestPartialUninstallDoesNotAuthorizeUpdate(t *testing.T) {
	for _, installed := range []bool{false, true} {
		loc, files, _ := repairFixture(t)
		path := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
		var j journal
		if err := json.Unmarshal(files.files[path], &j); err != nil {
			t.Fatal(err)
		}
		j.Complete, j.Installed = false, installed
		files.files[path], _ = json.Marshal(j)
		if _, _, _, err := authenticateUninstall(context.Background(), loc, files); err != nil {
			t.Fatalf("partial removal rejected: %v", err)
		}
		if _, _, _, err := authenticateUpdateSource(context.Background(), loc, files); err == nil {
			t.Fatal("partial removal eligibility authorized an update source")
		}
	}
}

func TestUninstallInventoryPreservesUnknownFiles(t *testing.T) {
	loc, _, _ := repairFixture(t)
	p, err := NewPlan(loc, Options{})
	if err != nil {
		t.Fatal(err)
	}
	uuid := "12345678-1234-4234-8234-123456789abc"
	for _, entry := range []struct {
		path string
		dir  bool
	}{{p.AppDir, true}, {p.Executable, false}, {p.Runtime.DataDir, true}, {filepath.Join(p.Runtime.DataDir, "installation.marker"), false}, {filepath.Join(p.Runtime.DataDir, "clinic.db-wal"), false}, {filepath.Join(p.Runtime.DataDir, "blobs", uuid+".blob"), false}, {filepath.Join(p.Runtime.BackupDir, "objects", strings.Repeat("a", 64)+".blob"), false}, {filepath.Join(p.ConfigDir, "protection", "current.json."+uuid+".tmp"), false}} {
		if err = validateUninstallInventory(p, []platform.UninstallEntry{{Path: entry.path, Directory: entry.dir}}); err != nil {
			t.Fatalf("owned producer artifact rejected: %s %v", entry.path, err)
		}
	}
	for _, path := range []string{filepath.Join(p.Runtime.DataDir, "my-notes.docx"), filepath.Join(p.Runtime.BackupDir, "holiday.jpg"), filepath.Join(p.Runtime.StateDir, "keys", "private-other.pem"), filepath.Join(p.ConfigDir, "other.json"), filepath.Join(p.AppDir, "another.exe")} {
		if err = validateUninstallInventory(p, []platform.UninstallEntry{{Path: path}}); err == nil {
			t.Fatalf("unrelated file claimed: %s", path)
		}
	}
}

func TestUninstallReceiptSelectsOnlyMonotonicSameInstallationProgress(t *testing.T) {
	base := uninstallManifest{Version: 1, Mode: UninstallFull, ReleaseSHA256: strings.Repeat("a", 64), Intent: map[string]bool{"service:PraxisRX": true}, Done: map[string]bool{}}
	stage := base
	stage.Done = map[string]bool{"service:PraxisRX": true}
	got, err := selectUninstallReceiptProgress(&base, []uninstallManifest{stage})
	if err != nil || !got.Done["service:PraxisRX"] {
		t.Fatal("durable newer completion was lost")
	}
	changed := stage
	changed.ReleaseSHA256 = strings.Repeat("b", 64)
	if _, err = selectUninstallReceiptProgress(&base, []uninstallManifest{changed}); err == nil {
		t.Fatal("stage from another installation adopted")
	}
	changed = stage
	changed.RootEntries = []platform.UninstallEntry{{Path: "changed", Directory: true, FileIndexLow: 9}}
	if _, err = selectUninstallReceiptProgress(&base, []uninstallManifest{changed}); err == nil {
		t.Fatal("staging replaced original root identity")
	}
	branch := base
	branch.Intent = map[string]bool{"service:PraxisRX": true, "file:data": true}
	if _, err = selectUninstallReceiptProgress(&base, []uninstallManifest{stage, branch}); err == nil {
		t.Fatal("conflicting stage branches adopted")
	}
}
func TestUninstallRejectsChangedOrAmbiguousControlFiles(t *testing.T) {
	for _, kind := range []string{"unknown", "duplicate", "changed binary", "UNC storage", "drive root", "runtime mismatch", "unpublished release", "TLS incomplete", "initialization incomplete", "inconsistent completion"} {
		t.Run(kind, func(t *testing.T) {
			loc, f, _ := repairFixture(t)
			path := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
			var j journal
			json.Unmarshal(f.files[path], &j)
			switch kind {
			case "unknown":
				f.files[path] = bytes.Replace(f.files[path], []byte(`"version":1`), []byte(`"version":1,"extra":true`), 1)
			case "duplicate":
				f.files[path] = bytes.Replace(f.files[path], []byte(`"version":1`), []byte(`"version":1,"version":1`), 1)
			case "changed binary":
				f.files[j.Plan.Executable][100]++
			case "UNC storage":
				j.Plan.Runtime.DataDir = `\\server\share\records`
				f.files[path], _ = json.Marshal(j)
			case "drive root":
				j.Plan.Runtime.DataDir = `C:\`
				f.files[path], _ = json.Marshal(j)
			case "runtime mismatch":
				f.files[j.Plan.ConfigFile] = []byte(`{"dataDir":"elsewhere"}`)
			case "unpublished release":
				j.Copied = false
				f.files[path], _ = json.Marshal(j)
			case "TLS incomplete":
				j.TLS = false
				f.files[path], _ = json.Marshal(j)
			case "initialization incomplete":
				j.Initialized = false
				f.files[path], _ = json.Marshal(j)
			case "inconsistent completion":
				j.Installed = false
				f.files[path], _ = json.Marshal(j)
			}
			_, _, _, err := authenticateUninstall(context.Background(), loc, f)
			if err == nil || f.applied != 0 {
				t.Fatal("ambiguous authority accepted")
			}
		})
	}
}
func TestUninstallRootCustodyPinsConsentIdentity(t *testing.T) {
	root := filepath.Join(t.TempDir(), "owned")
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	pins, err := pinUninstallRootCustody(context.Background(), []string{root}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer pins.Close()
	if err = os.Rename(root, root+"-moved"); err == nil {
		t.Fatal("confirmed root could be replaced while proposal exists")
	}
	if len(pins.Entries()) != 1 || !pins.Entries()[0].Directory {
		t.Fatal("missing root identity")
	}
}
func TestUninstallAuthorityTransferRejectsSameBytesReplacement(t *testing.T) {
	old := []platform.UninstallEntry{{Path: "owned", Directory: true, FileIndexLow: 4}, {Path: "owned/control", FileIndexLow: 5}}
	changed := append([]platform.UninstallEntry(nil), old...)
	changed[1].FileIndexLow = 6
	if err := verifyUninstallAuthorityTransfer(old, changed, &uninstallManifest{}); err == nil {
		t.Fatal("replacement control adopted after consent")
	}
}

func TestUninstallFullUsesExistingInstanceLockWithoutLeavingLockedFile(t *testing.T) {
	root := filepath.Join(t.TempDir(), "owned-data")
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{".instance.lock", "clinic.db"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("synthetic"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	p := &UninstallProposal{summary: UninstallSummary{Role: "host", Mode: UninstallFull, DeletePaths: []string{root}}, manifest: uninstallManifest{Version: 1, Mode: UninstallFull, Plan: Plan{Runtime: Runtime{DataDir: root}}, Intent: map[string]bool{}, Done: map[string]bool{}}}
	p.deps = uninstallDependencies{verify: func(context.Context) error { return nil }, save: func(context.Context, *uninstallManifest) error { return nil }, lock: func(ctx context.Context) (io.Closer, error) {
		return acquireUninstallInstanceLock(ctx, root, &p.manifest)
	}, inventory: func(ctx context.Context) (uninstallFiles, error) {
		return platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: root}})
	}}
	r, err := p.Apply(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(root); !os.IsNotExist(err) || len(r.Remaining) != 0 {
		t.Fatalf("lock prevented owned root removal: %+v %v", r, err)
	}
}
func TestUninstallLockDoesNotCreateMissingStorage(t *testing.T) {
	path := filepath.Join(t.TempDir(), "absent")
	if lock, err := acquireUninstallInstanceLock(context.Background(), path, &uninstallManifest{}); err == nil {
		lock.Close()
		t.Fatal("missing storage lock adopted")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("uninstall created storage while checking lock")
	}
}

func TestUninstallInstanceLockCannotBeReplacedWhileHeld(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, ".instance.lock")
	if err := os.WriteFile(path, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	lock, err := acquireUninstallInstanceLock(context.Background(), root, &uninstallManifest{})
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Close()
	replacement := path + "-moved"
	if err = os.Rename(path, replacement); err == nil {
		os.Rename(replacement, path)
		t.Fatal("another process could replace the byte-locked instance file")
	}
}

func TestUninstallPublicCAAcceptsExpiredExactCertificate(t *testing.T) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	c := &x509.Certificate{SerialNumber: big.NewInt(12), Subject: pkix.Name{CommonName: "fixture clinic"}, NotBefore: time.Now().Add(-48 * time.Hour), NotAfter: time.Now().Add(-24 * time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	der, err := x509.CreateCertificate(rand.Reader, c, c, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	raw := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	got, err := uninstallPublicDER(raw)
	if err != nil || !bytes.Equal(got, der) {
		t.Fatal("expired exact root unavailable for trust removal")
	}
	if _, err = uninstallPublicDER(append(raw, raw...)); err == nil {
		t.Fatal("multiple roots accepted")
	}
}
