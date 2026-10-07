//go:build windows

package setup

import (
	"bytes"
	"errors"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func holdWithoutDeleteSharing(t *testing.T, path string) windows.Handle {
	t.Helper()
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(name, windows.GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	return handle
}

func TestJournalReplacementWaitsForBriefNativeReadHandle(t *testing.T) {
	path := filepath.Join(t.TempDir(), "setup-state.json")
	old := journal{Version: 1, ReleaseSHA256: "old"}
	if err := saveJournal(path, old); err != nil {
		t.Fatal(err)
	}
	handle := holdWithoutDeleteSharing(t, path)
	released := make(chan struct{})
	go func() { time.Sleep(150 * time.Millisecond); windows.CloseHandle(handle); close(released) }()
	updated := old
	updated.Complete = true
	err := saveJournal(path, updated)
	<-released
	if err != nil {
		t.Fatalf("brief native handle blocked journal update: %v", err)
	}
	read, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(read) == "" || !bytesContainsComplete(read) {
		t.Fatal("journal update was not published after the native handle closed")
	}
}

func bytesContainsComplete(b []byte) bool { return bytes.Contains(b, []byte(`"complete": true`)) }

func TestJournalReplacementPermanentBlockRetainsPriorFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "setup-state.json")
	if err := saveJournal(path, journal{Version: 1, ReleaseSHA256: "old"}); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	handle := holdWithoutDeleteSharing(t, path)
	defer windows.CloseHandle(handle)
	started := time.Now()
	if err = saveJournal(path, journal{Version: 1, ReleaseSHA256: "new"}); err == nil {
		t.Fatal("permanently blocked replacement unexpectedly succeeded")
	}
	if elapsed := time.Since(started); elapsed < 1900*time.Millisecond || elapsed > 3*time.Second {
		t.Fatalf("replacement retry duration was not bounded near two seconds: %s", elapsed)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("permanently blocked update removed or changed the previous journal")
	}
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil || len(entries) != 1 {
		t.Fatal("failed replacement left a partial published or staging file")
	}
}

func TestNewPublicationCannotReplaceCompetingDestination(t *testing.T) {
	path := filepath.Join(t.TempDir(), "release.json")
	checked := 0
	guard := func(destination string) error {
		checked++
		return os.WriteFile(destination, []byte("competing retained file"), 0600)
	}
	if err := atomicWrite(path, []byte("installer release"), false, guard); err == nil {
		t.Fatal("competing destination was overwritten")
	}
	data, err := os.ReadFile(path)
	if err != nil || string(data) != "competing retained file" || checked != 1 {
		t.Fatal("no-overwrite publication did not retain the competing file")
	}
}

func TestPublicationRechecksAuthorityBetweenNativeRetries(t *testing.T) {
	path := filepath.Join(t.TempDir(), "setup-state.json")
	if err := os.WriteFile(path, []byte("retained old journal"), 0600); err != nil {
		t.Fatal(err)
	}
	handle := holdWithoutDeleteSharing(t, path)
	defer windows.CloseHandle(handle)
	checks := 0
	guard := func(string) error {
		checks++
		if checks > 1 {
			return errors.New("publication authority changed")
		}
		return nil
	}
	if err := atomicWrite(path, []byte("replacement"), true, guard); err == nil || !strings.Contains(err.Error(), "authority changed") {
		t.Fatal("authority change did not abort blocked replacement")
	}
	if checks != 2 {
		t.Fatal("private path authority was not checked again before retry")
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != "retained old journal" {
		t.Fatal("authority refusal changed old journal")
	}
}
