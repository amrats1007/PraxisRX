//go:build windows

package platform

import (
	"context"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestLocalUpdateArchiveUsesOriginalMachineDPAPIWithoutRecoveryPhrase(t *testing.T) {
	if !IsAdministrator() {
		t.Skip("private production fixture requires elevated Administrator")
	}
	f := makeLocalUpdateFixture(t, false, false)
	if err := VerifyLocalUpdateArchive(context.Background(), f.archive, f.state, false); err != nil {
		t.Fatal(err)
	}
	if err := RestoreLocalUpdateArchive(context.Background(), f.archive, filepath.Join(f.base, "restored-production"), f.state, false); err != nil {
		t.Fatal(err)
	}
	f.assertOriginalRetained(t)
	if err := VerifyLocalUpdateArchive(context.Background(), f.archive, f.state, true); err == nil {
		t.Fatal("development accepted machine-protected original keys")
	}
}

// Directory junctions exercise real reparse paths without symlink privilege.
func TestLocalUpdateArchiveRejectsWindowsJunctionAncestors(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	link := filepath.Join(t.TempDir(), "junction")
	if output, err := exec.Command("cmd.exe", "/d", "/c", "mklink", "/J", link, f.base).CombinedOutput(); err != nil {
		t.Fatalf("create owned junction fixture: %v %s", err, output)
	}
	if err := VerifyLocalUpdateArchive(context.Background(), filepath.Join(link, "checkpoint.zip"), f.state, true); err == nil {
		t.Fatal("junction archive ancestor accepted")
	}
	if err := VerifyLocalUpdateArchive(context.Background(), f.archive, filepath.Join(link, "state"), true); err == nil {
		t.Fatal("junction state ancestor accepted")
	}
	if err := RestoreLocalUpdateArchive(context.Background(), f.archive, filepath.Join(link, "restored"), f.state, true); err == nil {
		t.Fatal("junction destination ancestor accepted")
	}
	f.assertOriginalRetained(t)
}
