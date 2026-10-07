//go:build windows

package platform

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func TestPublishDirectoryWaitsForTransientChildHandle(t *testing.T) {
	base := t.TempDir()
	stage, target := filepath.Join(base, "stage"), filepath.Join(base, "published")
	if err := os.Mkdir(stage, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(stage, "clinical-file")
	if err := os.WriteFile(file, []byte("staged"), 0600); err != nil {
		t.Fatal(err)
	}
	name, err := windows.UTF16PtrFromString(file)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(name, windows.GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	var closeOnce sync.Once
	closeHandle := func() { closeOnce.Do(func() { windows.CloseHandle(handle) }) }
	defer closeHandle()
	err = os.Rename(stage, target)
	if !errors.Is(err, windows.ERROR_ACCESS_DENIED) && !errors.Is(err, windows.ERROR_SHARING_VIOLATION) {
		t.Fatalf("fixture did not block directory rename: %v", err)
	}
	timer := time.AfterFunc(50*time.Millisecond, closeHandle)
	defer timer.Stop()
	if err = publishDirectoryExclusive(stage, target); err != nil {
		t.Fatalf("temporary child handle prevented publication: %v", err)
	}
	if raw, err := os.ReadFile(filepath.Join(target, "clinical-file")); err != nil || string(raw) != "staged" {
		t.Fatalf("published content lost: %v", err)
	}
}

func TestPublishDirectoryNeverReplacesExistingDestination(t *testing.T) {
	base := t.TempDir()
	stage, target := filepath.Join(base, "stage"), filepath.Join(base, "existing")
	for _, path := range []string{stage, target} {
		if err := os.Mkdir(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(stage, "staged"), []byte("new"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "retained"), []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := publishDirectoryExclusive(stage, target); err == nil {
		t.Fatal("existing directory overwritten")
	}
	if raw, err := os.ReadFile(filepath.Join(target, "retained")); err != nil || string(raw) != "keep" {
		t.Fatalf("existing directory changed: %v", err)
	}
	if raw, err := os.ReadFile(filepath.Join(stage, "staged")); err != nil || string(raw) != "new" {
		t.Fatalf("refused staged directory changed: %v", err)
	}
	if err := os.Remove(filepath.Join(target, "retained")); err != nil {
		t.Fatal(err)
	}
	if err := publishDirectoryExclusive(stage, target); err == nil {
		t.Fatal("existing empty directory replaced")
	}
}

func TestPublishDirectoryPermanentHandleFailurePreservesSource(t *testing.T) {
	base := t.TempDir()
	stage, target := filepath.Join(base, "stage"), filepath.Join(base, "published")
	if err := os.Mkdir(stage, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(stage, "retained-key")
	if err := os.WriteFile(file, []byte("retained"), 0600); err != nil {
		t.Fatal(err)
	}
	name, err := windows.UTF16PtrFromString(file)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(name, windows.GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(handle)
	result := make(chan error, 1)
	go func() { result <- publishDirectoryExclusive(stage, target) }()
	select {
	case err = <-result:
		if !errors.Is(err, windows.ERROR_ACCESS_DENIED) && !errors.Is(err, windows.ERROR_SHARING_VIOLATION) && !errors.Is(err, windows.ERROR_LOCK_VIOLATION) {
			t.Fatalf("permanent failure lost native error: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("permanent directory handle failure was not bounded")
	}
	if raw, err := os.ReadFile(file); err != nil || string(raw) != "retained" {
		t.Fatalf("permanent failure changed source: %v", err)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("permanent failure created target: %v", err)
	}
}
