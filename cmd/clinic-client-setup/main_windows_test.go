//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestClientLoadExplainsHowToRecoverMissingPackageFiles(t *testing.T) {
	for _, missing := range []string{"manifest.json", "root-ca.crt"} {
		t.Run(missing, func(t *testing.T) {
			directory := t.TempDir()
			if missing == "root-ca.crt" {
				manifest := `{"version":1,"origin":"https://PraxisRX:8443","host_ipv4":"192.168.1.20","prefix_length":24,"root_sha256":"0000000000000000000000000000000000000000000000000000000000000000"}`
				if err := os.WriteFile(filepath.Join(directory, "manifest.json"), []byte(manifest), 0600); err != nil {
					t.Fatal(err)
				}
			}
			w := wizard{o: options{kit: directory}}
			err := w.load()
			if !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("missing package file must remain identifiable: %v", err)
			}
			for _, detail := range []string{missing, filepath.Clean(directory), "ClientSetup", "PraxisRX-Client-Package.zip", "استخراج الكل", "extract all"} {
				if !strings.Contains(err.Error(), detail) {
					t.Errorf("missing recovery instruction %q: %v", detail, err)
				}
			}
		})
	}
}

func TestClientLoadPreservesInvalidManifestError(t *testing.T) {
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "manifest.json"), []byte(`{}`), 0600); err != nil {
		t.Fatal(err)
	}
	w := wizard{o: options{kit: directory}}
	err := w.load()
	if err == nil || errors.Is(err, os.ErrNotExist) || strings.Contains(err.Error(), "PraxisRX-Client-Package.zip") {
		t.Fatalf("invalid metadata must retain its validation error: %v", err)
	}
}

func TestCLIParsesStaticAndRemovalWithoutLosingValues(t *testing.T) {
	o, e := parse([]string{"--kit", `C:\public kit`, "--manual-network", "--adapter", "adapter-id", "--ipv4", "192.168.4.3", "--prefix", "24", "--gateway", "", "--dns", "", "--uninstall"})
	if e != nil || !o.remove || !o.manual || o.kit != `C:\public kit` || o.ip != "192.168.4.3" {
		t.Fatalf("%+v %v", o, e)
	}
}
func TestCLIRejectsUnknownArgument(t *testing.T) {
	if _, e := parse([]string{"--erase-browser"}); e == nil {
		t.Fatal("unknown option accepted")
	}
}
func TestStagedRemovalArguments(t *testing.T) {
	o, e := parse([]string{"--uninstall-staged", "--parent-pid", "123"})
	if e != nil || !o.staged || o.parentPID != 123 {
		t.Fatalf("%+v %v", o, e)
	}
}
func TestParentWaitRejectsInvalidPIDWithoutProcessAccess(t *testing.T) {
	if waitParent(0, "") == nil {
		t.Fatal("invalid PID accepted")
	}
}
