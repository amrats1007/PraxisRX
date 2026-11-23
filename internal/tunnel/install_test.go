package tunnel

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestInstallWritesOnceAndReplacesDamagedOrStaleCopies(t *testing.T) {
	dir := t.TempDir()
	b := newBundled([]byte("connector-v1"), "2026.11.0\n")
	if b.Version != "2026.11.0" {
		t.Fatalf("version = %q", b.Version)
	}
	path, err := Install(dir, b)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(path) != "cloudflared-"+b.SHA256+".exe" {
		t.Fatalf("path = %s", path)
	}
	if err = os.WriteFile(path, []byte("tampered"), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err = Install(dir, b); err != nil {
		t.Fatal(err)
	}
	if raw, _ := os.ReadFile(path); string(raw) != "connector-v1" {
		t.Fatal("damaged copy was not replaced")
	}
	next := newBundled([]byte("connector-v2"), "2026.12.0")
	if _, err = Install(dir, next); err != nil {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(dir)
	for _, entry := range entries {
		if strings.Contains(entry.Name(), b.SHA256) || strings.HasSuffix(entry.Name(), ".pending") {
			t.Fatalf("stale file kept: %s", entry.Name())
		}
	}
}

func TestOpenVerifiedRejectsDigestMismatch(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x.exe")
	if err := os.WriteFile(path, []byte("abc"), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := openVerified(path, strings.Repeat("0", 64)); err == nil {
		t.Fatal("mismatched executable accepted")
	}
	lock, err := openVerified(path, newBundled([]byte("abc"), "v").SHA256)
	if err != nil {
		t.Fatal(err)
	}
	lock.Close()
}

func TestUnbundledBuildReportsUnavailable(t *testing.T) {
	if _, err := Binary(); err != ErrBinaryUnavailable {
		t.Fatalf("development build returned %v", err)
	}
}
