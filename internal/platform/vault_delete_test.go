package platform

import (
	"os"
	"path/filepath"
	"testing"
)

func TestVaultDeleteValidatesKeyAndIsIdempotent(t *testing.T) {
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	key, err := v.Put([]byte("retired file"))
	if err != nil {
		t.Fatal(err)
	}
	for _, unsafe := range []string{"../keys/runtime.key", filepath.Join(dir, "keys", "runtime.key"), ""} {
		if err = v.Delete(unsafe); err == nil {
			t.Fatalf("unsafe key accepted: %q", unsafe)
		}
	}
	if _, err = os.Stat(filepath.Join(dir, "keys", "runtime.key")); err != nil {
		t.Fatal("invalid deletion changed the runtime key", err)
	}
	if err = v.Delete(key); err != nil {
		t.Fatal(err)
	}
	if _, err = v.Get(key); !os.IsNotExist(err) {
		t.Fatalf("deleted blob still exists: %v", err)
	}
	if err = v.Delete(key); err != nil {
		t.Fatal("repeated deletion failed", err)
	}
}
