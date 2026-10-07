//go:build windows

package main

import (
	"bytes"
	"debug/pe"
	"os"
	"path/filepath"
	"testing"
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
