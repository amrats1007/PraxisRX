//go:build windows

package tunnel

import (
	"os"
	"path/filepath"
	"testing"
)

func TestOpenVerifiedBlocksWritesWhileHeld(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x.exe")
	if err := os.WriteFile(path, []byte("abc"), 0o700); err != nil {
		t.Fatal(err)
	}
	lock, err := openVerified(path, newBundled([]byte("abc"), "v").SHA256)
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Close()
	if err = os.WriteFile(path, []byte("swap"), 0o700); err == nil {
		t.Fatal("executable could be replaced while verified")
	}
	if err = os.Remove(path); err == nil {
		t.Fatal("executable could be deleted while verified")
	}
}
