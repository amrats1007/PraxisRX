//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

func nativeReceiptFixture(t *testing.T) (*nativeUninstallReceipt, uninstallManifest) {
	t.Helper()
	if !platform.IsAdministrator() {
		t.Skip("private receipt fixture requires administrator file ownership; no host effects")
	}
	loc, files, _ := repairFixture(t)
	p, hashes, digest, err := authenticateUninstall(context.Background(), loc, files)
	if err != nil {
		t.Fatal(err)
	}
	data := t.TempDir()
	r := newNativeUninstallReceipt(data)
	m := uninstallManifest{Version: 1, Mode: UninstallFull, Plan: p, ControlHashes: hashes, ReleaseSHA256: digest, Intent: map[string]bool{}, Done: map[string]bool{}}
	paths := []string{p.AppDir, filepath.Dir(p.ConfigDir), p.Runtime.DataDir, p.Runtime.BackupDir, p.Runtime.StateDir, p.ConfigDir, filepath.Dir(p.RecoveryFile)}
	for i, path := range paths {
		m.RootEntries = append(m.RootEntries, platform.UninstallEntry{Path: path, Directory: true, FileIndexLow: uint32(i + 1)})
	}
	for path := range hashes {
		m.RootEntries = append(m.RootEntries, platform.UninstallEntry{Path: path, FileIndexLow: uint32(len(m.RootEntries) + 1)})
	}
	if err = r.Save(context.Background(), &m); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(r.Close)
	return r, m
}
func TestUninstallNativeReceiptRecoversStagedProgressReadOnly(t *testing.T) {
	r, m := nativeReceiptFixture(t)
	m.Intent["service:PraxisRX"] = true
	m.Done["service:PraxisRX"] = true
	b, _ := json.Marshal(m)
	path := filepath.Join(r.dir, ".setup-12345.pending")
	if err := os.WriteFile(path, b, 0600); err != nil {
		t.Fatal(err)
	}
	r.Close()
	recovered := newNativeUninstallReceipt(filepath.Dir(r.dir))
	defer recovered.Close()
	got, err := recovered.Load(context.Background())
	if err != nil || !got.Done["service:PraxisRX"] {
		t.Fatalf("staged completion not recovered: %+v %v", got, err)
	}
	if _, err = os.Stat(path); err != nil {
		t.Fatal("inspection mutated stage")
	}
	if err = recovered.Save(context.Background(), got); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("consented publication did not clean captured stage")
	}
}
func TestUninstallNativeReceiptFinalFailureRestoresCommittedAuthority(t *testing.T) {
	r, m := nativeReceiptFixture(t)
	m.Intent["service:PraxisRX"] = true
	m.Done["service:PraxisRX"] = true
	if err := r.Save(context.Background(), &m); err != nil {
		t.Fatal(err)
	}
	ptr, _ := windows.UTF16PtrFromString(r.dir)
	hold, err := windows.CreateFile(ptr, windows.FILE_LIST_DIRECTORY, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(hold)
	if err = r.Finish(context.Background()); err == nil {
		t.Fatal("external root lock did not yield partial completion")
	}
	b, err := os.ReadFile(r.path)
	if err != nil {
		t.Fatal("final cleanup lost retry authority")
	}
	got, err := decodeUninstallReceipt(b)
	if err != nil || !got.Done["service:PraxisRX"] {
		t.Fatal("restored receipt differs from committed progress")
	}
}
func TestUninstallNativeEmptyTerminalReceiptHasNoServerScope(t *testing.T) {
	r, _ := nativeReceiptFixture(t)
	pin, err := platform.PinUninstallFiles(context.Background(), []platform.UninstallRoot{{Path: r.path, Private: true}})
	if err != nil {
		t.Fatal(err)
	}
	if err = pin.Delete(context.Background(), r.path); err != nil {
		t.Fatal(err)
	}
	pin.Close()
	r.Close()
	terminal := newNativeUninstallReceipt(filepath.Dir(r.dir))
	defer terminal.Close()
	if _, err = terminal.Load(context.Background()); !errors.Is(err, errUninstallReceiptOnly) {
		t.Fatalf("orphan terminal namespace adopted plan: %v", err)
	}
	outside := filepath.Join(filepath.Dir(r.dir), "preserved-record")
	if err = os.WriteFile(outside, []byte("outside"), 0600); err != nil {
		t.Fatal(err)
	}
	p := inspectUninstallReceiptOnly(terminal)
	result, err := p.Apply(context.Background(), nil)
	if err != nil || len(result.Remaining) != 1 {
		t.Fatalf("terminal cleanup claimed full completion: %+v %v", result, err)
	}
	if _, err = os.Stat(outside); err != nil {
		t.Fatal("receipt cleanup crossed directory scope")
	}
}
func TestUninstallNativeReceiptRefusesUnknownObjects(t *testing.T) {
	r, _ := nativeReceiptFixture(t)
	path := filepath.Join(r.dir, "unrelated.txt")
	if err := os.WriteFile(path, []byte("retain"), 0600); err != nil {
		t.Fatal(err)
	}
	r.Close()
	again := newNativeUninstallReceipt(filepath.Dir(r.dir))
	defer again.Close()
	if _, err := again.Load(context.Background()); err == nil {
		t.Fatal("unrelated receipt object adopted")
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatal("unknown receipt object deleted")
	}
}
