//go:build windows

package internetaccess

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestProductionTokenStoreNeverWritesPlaintext(t *testing.T) {
	store := NewTokenStore(t.TempDir(), false)
	token := testToken(t)
	if err := store.Save(token); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(store.Dir(), "token.dpapi"))
	if err != nil || bytes.Contains(raw, []byte(token)) || !bytes.HasPrefix(raw, []byte("PRXDPAP1")) {
		t.Fatalf("token file is not machine protected (err %v)", err)
	}
	if loaded, _, err := store.Load(); err != nil || loaded != token {
		t.Fatalf("round trip failed: %v", err)
	}
}
