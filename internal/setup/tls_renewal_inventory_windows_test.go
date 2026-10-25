//go:build windows

package setup

import (
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
)

func TestUninstallInventoryRecognizesOnlyExactTLSRenewalPendingFiles(t *testing.T) {
	base := t.TempDir()
	p := Plan{AppDir: filepath.Join(base, "app"), ConfigDir: filepath.Join(base, "config")}
	p.Runtime.DataDir = filepath.Join(base, "data")
	p.Runtime.BackupDir = filepath.Join(base, "backup")
	p.Runtime.StateDir = filepath.Join(base, "state")
	for _, name := range []string{"renewal.json", ".tls-renew-0123456789abcdef0123456789abcdef.crt.pending", ".tls-renew-0123456789abcdef0123456789abcdef.state.pending"} {
		path := filepath.Join(p.Runtime.StateDir, "tls", name)
		if !uninstallOwnedObject(p, platform.UninstallEntry{Path: path}) {
			t.Fatalf("owned pending TLS stage rejected: %s", name)
		}
		if uninstallOwnedObject(p, platform.UninstallEntry{Path: path, Directory: true}) {
			t.Fatalf("directory impersonated TLS stage: %s", name)
		}
	}
	for _, name := range []string{".tls-renew-short.crt.pending", ".tls-renew-0123456789abcdef0123456789abcdef.key.pending", ".tls-renew-0123456789abcdef0123456789abcdef.crt.pending.extra"} {
		if uninstallOwnedObject(p, platform.UninstallEntry{Path: filepath.Join(p.Runtime.StateDir, "tls", name)}) {
			t.Fatalf("unmanaged file accepted: %s", name)
		}
	}
}
