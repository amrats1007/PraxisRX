//go:build windows

package setup

import (
	"github.com/misktech/praxisrx/internal/platform"
	"path/filepath"
	"testing"
)

func TestFullHostInventoryRecognizesOnlyGeneratedClientPackage(t *testing.T) {
	p := testPlan(t)
	for _, entry := range []platform.UninstallEntry{{Path: filepath.Join(p.AppDir, "ClientSetup"), Directory: true}, {Path: filepath.Join(p.AppDir, "ClientSetup", "PraxisRX-Client-Package.zip")}} {
		if !uninstallOwnedObject(p, entry) {
			t.Fatalf("generated public kit rejected: %s", entry.Path)
		}
	}
	if uninstallOwnedObject(p, platform.UninstallEntry{Path: filepath.Join(p.AppDir, "ClientSetup", "manual.zip")}) {
		t.Fatal("unrelated client kit object accepted")
	}
}
