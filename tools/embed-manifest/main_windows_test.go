//go:build windows

package main

import (
	"bytes"
	"debug/pe"
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func TestManifestIsPublishedAsAResourceInARealWindowsExecutable(t *testing.T) {
	source, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	binary, err := os.ReadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(t.TempDir(), "setup.exe")
	if err = os.WriteFile(target, binary, 0600); err != nil {
		t.Fatal(err)
	}
	manifest := []byte(`<?xml version="1.0" encoding="UTF-8"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="requireAdministrator" uiAccess="false"/></requestedPrivileges></security></trustInfo></assembly>`)
	if err = embedManifest(target, manifest); err != nil {
		t.Fatal(err)
	}
	f, err := pe.Open(target)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var rva uint32
	switch h := f.OptionalHeader.(type) {
	case *pe.OptionalHeader64:
		rva = h.DataDirectory[2].VirtualAddress
	case *pe.OptionalHeader32:
		rva = h.DataDirectory[2].VirtualAddress
	default:
		t.Fatal("not a Windows PE image")
	}
	if rva == 0 {
		t.Fatal("manifest is not a PE resource")
	}
	for _, section := range f.Sections {
		if section.VirtualAddress <= rva && rva < section.VirtualAddress+section.Size {
			contents, err := section.Data()
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Contains(contents, manifest) {
				t.Fatal("resource does not contain the requested UAC manifest")
			}
			return
		}
	}
	t.Fatal("resource directory does not point into a real PE section")
}

func symbolRepairFixture(t *testing.T) (string, []byte, string, uint32) {
	t.Helper()
	source, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	original, err := os.ReadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	image, err := pe.Open(source)
	if err != nil {
		t.Fatal(err)
	}
	sectionName := ""
	var delta uint32
	for _, section := range image.Sections {
		if section.Offset <= image.PointerToSymbolTable && image.PointerToSymbolTable < section.Offset+section.Size {
			sectionName = section.Name
			delta = image.PointerToSymbolTable - section.Offset
			break
		}
	}
	image.Close()
	if sectionName == "" {
		t.Fatal("real Go PE fixture has no COFF symbol section")
	}
	peOffset := int(binary.LittleEndian.Uint32(original[60:64]))
	input := bytes.Clone(original)
	// Simulate the stale pointer left after Windows moves the symbol section.
	binary.LittleEndian.PutUint32(input[peOffset+12:peOffset+16], 0)
	target := filepath.Join(t.TempDir(), "setup.exe")
	if err = os.WriteFile(target, input, 0600); err != nil {
		t.Fatal(err)
	}
	return target, original, sectionName, delta
}

func TestSymbolRepairWaitsForTransientWindowsWriterSharingLock(t *testing.T) {
	target, original, sectionName, delta := symbolRepairFixture(t)
	encoded, err := windows.UTF16PtrFromString(target)
	if err != nil {
		t.Fatal(err)
	}
	// A scanner's real Windows read handle permits PE inspection but denies
	// writer opens until released, reproducing ERROR_SHARING_VIOLATION.
	lock, err := windows.CreateFile(encoded, windows.GENERIC_READ, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if lock != windows.InvalidHandle {
			windows.CloseHandle(lock)
		}
	}()
	probe, probeErr := windows.CreateFile(encoded, windows.GENERIC_WRITE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if probeErr == nil {
		windows.CloseHandle(probe)
		t.Fatal("native fixture did not deny a writer")
	}
	if !errors.Is(probeErr, windows.ERROR_SHARING_VIOLATION) {
		t.Fatalf("native fixture error=%v, want sharing violation", probeErr)
	}
	result := make(chan error, 1)
	go func() { result <- repairSymbolLocation(target, sectionName, delta) }()
	select {
	case err := <-result:
		t.Fatalf("repair stopped while transient native writer lock was held: %v", err)
	case <-time.After(150 * time.Millisecond):
	}
	if err = windows.CloseHandle(lock); err != nil {
		t.Fatal(err)
	}
	lock = windows.InvalidHandle
	select {
	case err := <-result:
		if err != nil {
			t.Fatalf("repair did not resume after lock release: %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("repair retry exceeded its bound")
	}
	actual, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(actual, original) {
		t.Fatal("symbol repair changed bytes beyond the four-byte pointer")
	}
}

func TestSymbolRepairWriterRetryIsBoundedForPermanentWindowsLock(t *testing.T) {
	target, _, sectionName, delta := symbolRepairFixture(t)
	before, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := windows.UTF16PtrFromString(target)
	if err != nil {
		t.Fatal(err)
	}
	lock, err := windows.CreateFile(encoded, windows.GENERIC_READ, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(lock)
	started := time.Now()
	err = repairSymbolLocation(target, sectionName, delta)
	elapsed := time.Since(started)
	if !errors.Is(err, windows.ERROR_SHARING_VIOLATION) {
		t.Fatalf("permanent writer lock error=%v", err)
	}
	if elapsed < time.Second || elapsed > 4*time.Second {
		t.Fatalf("permanent lock retry duration=%v, want bounded retry", elapsed)
	}
	after, readErr := os.ReadFile(target)
	if readErr != nil || !bytes.Equal(before, after) {
		t.Fatal("failed header publication altered executable bytes")
	}
}

func TestSymbolRepairWaitsForTransientWindowsByteRangeLock(t *testing.T) {
	target, original, sectionName, delta := symbolRepairFixture(t)
	encoded, err := windows.UTF16PtrFromString(target)
	if err != nil {
		t.Fatal(err)
	}
	lock, err := windows.CreateFile(encoded, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(lock)
	peOffset := binary.LittleEndian.Uint32(original[60:64])
	rangeOffset := windows.Overlapped{Offset: peOffset + 12}
	// A shared native range lock permits the initial PE read and denies writes
	// through another handle, exercising ERROR_LOCK_VIOLATION from WriteAt.
	if err = windows.LockFileEx(lock, windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 4, 0, &rangeOffset); err != nil {
		t.Fatal(err)
	}
	locked := true
	defer func() {
		if locked {
			windows.UnlockFileEx(lock, 0, 4, 0, &rangeOffset)
		}
	}()
	result := make(chan error, 1)
	go func() { result <- repairSymbolLocation(target, sectionName, delta) }()
	select {
	case err := <-result:
		t.Fatalf("repair stopped while transient byte-range lock was held: %v", err)
	case <-time.After(150 * time.Millisecond):
	}
	if err = windows.UnlockFileEx(lock, 0, 4, 0, &rangeOffset); err != nil {
		t.Fatal(err)
	}
	locked = false
	select {
	case err := <-result:
		if err != nil {
			t.Fatalf("repair did not resume after range lock release: %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("range-lock retry exceeded its bound")
	}
	actual, err := os.ReadFile(target)
	if err != nil || !bytes.Equal(actual, original) {
		t.Fatal("range-lock repair did not preserve the executable")
	}
}

func TestManifestUpdateRefusesNonExecutableWithoutChangingIt(t *testing.T) {
	target := filepath.Join(t.TempDir(), "not-an-executable.exe")
	original := []byte("ordinary file")
	os.WriteFile(target, original, 0600)
	if embedManifest(target, []byte("<assembly/>")) == nil {
		t.Fatal("non-PE input accepted")
	}
	actual, _ := os.ReadFile(target)
	if !bytes.Equal(actual, original) {
		t.Fatal("invalid input was modified")
	}
}
