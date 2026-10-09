//go:build windows

package platform

import (
	"path/filepath"
	"testing"
)

func TestClientPackagePublicationUsesProtectedApplicationParents(t *testing.T) {
	files, data := `C:\Fixture\ProgramFiles`, `C:\Fixture\ProgramData`
	app := filepath.Join(files, "PraxisRX")
	strict, inherited, err := setupPublicationParents(filepath.Join(app, "ClientSetup", "PraxisRX-Client-Package.zip"), files, data)
	if err != nil || len(strict) != 1 || strict[0] != app || len(inherited) != 1 || inherited[0] != filepath.Join(app, "ClientSetup") {
		t.Fatalf("public kit parent authority: %v %v %v", strict, inherited, err)
	}
	if _, _, err = setupPublicationParents(filepath.Join(app, "ClientSetup", "unrelated.zip"), files, data); err == nil {
		t.Fatal("unrelated package gained publication authority")
	}
}
