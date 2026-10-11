//go:build windows

package platform

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestUpdateBarrierPinnedPrivateControlAuthority(t *testing.T) {
	root := uninstallFileFixture(t)
	id := "86af8e90-76ca-4a08-b5a3-652b88c5bf2d"
	journal := filepath.Join(root, "setup-state.json")
	barrier := filepath.Join(root, "update-state.json")
	if err := os.WriteFile(journal, []byte(`{"version":1,"activeUpdateID":"`+id+`"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(barrier, []byte(`{"version":1,"id":"`+id+`","targetVersion":"PraxisRX 1.0.0","targetSHA256":"`+strings.Repeat("a", 64)+`","phase":"maintenance","token":"`+strings.Repeat("b", 43)+`"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadUpdateBarrier(root); err == nil {
		t.Fatal("untrusted fixture authority accepted")
	}
	uninstallFixturePrivateAuthority(t, root)
	uninstallFixturePrivateAuthority(t, journal)
	uninstallFixturePrivateAuthority(t, barrier)
	if got, err := ReadUpdateBarrier(root); err != nil || got == nil {
		t.Fatalf("private barrier rejected %v", err)
	}
	if err := os.Remove(barrier); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadUpdateBarrier(root); err == nil {
		t.Fatal("missing active barrier opened requests")
	}
}
