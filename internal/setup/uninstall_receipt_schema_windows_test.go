//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
)

// Exercise the durable receipt decoder without requiring administrator-owned
// filesystem fixtures. Native publication/recovery remains a separate check.
func TestUninstallReceiptSchemaPreservesExactRootAndControlScope(t *testing.T) {
	loc, files, _ := repairFixture(t)
	p, hashes, digest, err := authenticateUninstall(context.Background(), loc, files)
	if err != nil {
		t.Fatal(err)
	}
	m := uninstallManifest{Version: 1, Mode: UninstallFull, Plan: p, ControlHashes: hashes, ReleaseSHA256: digest, Intent: map[string]bool{}, Done: map[string]bool{}}
	paths := []string{p.AppDir, filepath.Dir(p.ConfigDir), p.Runtime.DataDir, p.Runtime.BackupDir, p.Runtime.StateDir, p.ConfigDir, filepath.Dir(p.RecoveryFile)}
	for _, path := range paths {
		m.RootEntries = append(m.RootEntries, platform.UninstallEntry{Path: path, Directory: true, FileIndexLow: uint32(len(m.RootEntries) + 1)})
	}
	for path := range hashes {
		m.RootEntries = append(m.RootEntries, platform.UninstallEntry{Path: path, FileIndexLow: uint32(len(m.RootEntries) + 1)})
	}
	raw, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = decodeUninstallReceipt(raw); err != nil {
		t.Fatalf("valid durable receipt rejected: %v", err)
	}
	for _, change := range []string{"missing root", "outside root", "reused identity", "done without intent", "wrong control digest"} {
		t.Run(change, func(t *testing.T) {
			var altered uninstallManifest
			if err := json.Unmarshal(raw, &altered); err != nil {
				t.Fatal(err)
			}
			switch change {
			case "missing root":
				altered.RootEntries = altered.RootEntries[1:]
			case "outside root":
				altered.RootEntries[0].Path = `C:\OtherClinic`
			case "reused identity":
				altered.RootEntries[0].FileIndexLow = altered.RootEntries[1].FileIndexLow
			case "done without intent":
				altered.Done["service:PraxisRX"] = true
			case "wrong control digest":
				altered.ControlHashes[p.ConfigFile] = "invalid"
			}
			b, _ := json.Marshal(altered)
			if _, err := decodeUninstallReceipt(b); err == nil {
				t.Fatal("unrelated or incomplete durable custody accepted")
			}
		})
	}
}
