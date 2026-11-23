package internetaccess

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const testTunnelID = "6f1d5c3e-6f7a-4a4b-9c55-1b2c3d4e5f60"

func testToken(t *testing.T) string {
	t.Helper()
	secret := base64.StdEncoding.EncodeToString([]byte(strings.Repeat("s", 32)))
	return base64.StdEncoding.EncodeToString([]byte(`{"a":"0123456789abcdef0123456789abcdef","t":"` + testTunnelID + `","s":"` + secret + `"}`))
}

func TestParseTokenReadsTunnelIdentity(t *testing.T) {
	token, err := ParseToken(testToken(t))
	if err != nil {
		t.Fatal(err)
	}
	if token.TunnelID != testTunnelID || token.AccountTag != "0123456789abcdef0123456789abcdef" {
		t.Fatalf("token = %+v", token)
	}
}

func TestParseTokenRejectsMalformedValues(t *testing.T) {
	short := base64.StdEncoding.EncodeToString([]byte("x"))
	for name, raw := range map[string]string{
		"empty":        "",
		"padded":       " " + testToken(t),
		"not base64":   strings.Repeat("!", 64),
		"short secret": base64.StdEncoding.EncodeToString([]byte(`{"a":"0123456789abcdef0123456789abcdef","t":"` + testTunnelID + `","s":"` + short + `"}`)),
		"bad tunnel":   base64.StdEncoding.EncodeToString([]byte(`{"a":"0123456789abcdef0123456789abcdef","t":"nope","s":"` + short + `"}`)),
		"bad account":  base64.StdEncoding.EncodeToString([]byte(`{"a":"ZZ","t":"` + testTunnelID + `","s":"` + short + `"}`)),
	} {
		if _, err := ParseToken(raw); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
}

func TestTokenStoreRoundTripReplaceAndRemove(t *testing.T) {
	store := NewTokenStore(t.TempDir(), true)
	if token, _, err := store.Load(); err != nil || token != "" {
		t.Fatalf("empty store = %q %v", token, err)
	}
	if err := store.Save("not-a-token"); err == nil {
		t.Fatal("invalid token stored")
	}
	first := testToken(t)
	if err := store.Save(first); err != nil {
		t.Fatal(err)
	}
	if err := store.Save(first); err != nil {
		t.Fatal("replacing a stored token failed:", err)
	}
	token, parsed, err := store.Load()
	if err != nil || token != first || parsed.TunnelID != testTunnelID {
		t.Fatalf("loaded %q %+v %v", token, parsed, err)
	}
	entries, _ := os.ReadDir(store.Dir())
	if len(entries) != 1 || entries[0].Name() != "token.dpapi" {
		t.Fatalf("unexpected files: %v", entries)
	}
	if err := store.Remove(); err != nil {
		t.Fatal(err)
	}
	if token, _, _ := store.Load(); token != "" {
		t.Fatal("token survived removal")
	}
	if err := store.Remove(); err != nil {
		t.Fatal("removing an absent token failed:", err)
	}
}

func TestTokenStoreRejectsDamagedFile(t *testing.T) {
	store := NewTokenStore(t.TempDir(), true)
	if err := os.MkdirAll(store.Dir(), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(store.Dir(), "token.dpapi"), []byte("garbage"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.Load(); err == nil {
		t.Fatal("damaged token file accepted")
	}
}
