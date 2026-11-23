//go:build windows

package setup

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
)

func TestUninstallInventoryRecognizesOnlyTunnelFiles(t *testing.T) {
	base := t.TempDir()
	p := Plan{AppDir: filepath.Join(base, "app"), ConfigDir: filepath.Join(base, "config")}
	p.Runtime.DataDir = filepath.Join(base, "data")
	p.Runtime.BackupDir = filepath.Join(base, "backup")
	p.Runtime.StateDir = filepath.Join(base, "state")
	tunnel := filepath.Join(p.Runtime.StateDir, "tunnel")
	if !uninstallOwnedObject(p, platform.UninstallEntry{Path: tunnel, Directory: true}) {
		t.Fatal("tunnel directory rejected")
	}
	digest := strings.Repeat("ab", 32)
	for _, name := range []string{"token.dpapi", "cloudflared-" + digest + ".exe", ".token-0123abcd-0123-4abc-8def-0123456789ab.pending", ".cloudflared-0123abcd-0123-4abc-8def-0123456789ab.pending"} {
		if !uninstallOwnedObject(p, platform.UninstallEntry{Path: filepath.Join(tunnel, name)}) {
			t.Fatalf("owned tunnel file rejected: %s", name)
		}
	}
	for _, name := range []string{"cloudflared.exe", "cloudflared-short.exe", "token.txt", "notes/token.dpapi"} {
		if uninstallOwnedObject(p, platform.UninstallEntry{Path: filepath.Join(tunnel, name)}) {
			t.Fatalf("unmanaged file accepted: %s", name)
		}
	}
	if uninstallOwnedObject(p, platform.UninstallEntry{Path: filepath.Join(tunnel, "token.dpapi"), Directory: true}) {
		t.Fatal("directory impersonated the token file")
	}
}
