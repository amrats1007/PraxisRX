//go:build windows

package platform

import (
	"bytes"
	"golang.org/x/sys/windows"
	"path/filepath"
	"testing"
)

func TestSetupRecoveryPhraseMachineProtectionAndPackageValidation(t *testing.T) {
	plain := []byte(`{"phrase":"automatic protected clinic phrase","binding":"immutable-plan"}`)
	wrapped, err := ProtectSetupRecoveryPhrase(plain)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(wrapped, plain) {
		t.Fatal("machine wrapper exposed phrase")
	}
	opened, err := UnprotectSetupRecoveryPhrase(wrapped)
	if err != nil || !bytes.Equal(opened, plain) {
		t.Fatal("machine wrapper failed roundtrip")
	}
	wrapped[len(wrapped)-1] ^= 1
	if _, err = UnprotectSetupRecoveryPhrase(wrapped); err == nil {
		t.Fatal("corrupt machine phrase accepted")
	}
	if _, err = ProtectSetupRecoveryPhrase(make([]byte, 4097)); err == nil {
		t.Fatal("unbounded phrase stash accepted")
	}
	phrase := "generated clinic recovery phrase"
	pkg, err := recoveryPackage(bytes.Repeat([]byte{9}, 32), phrase)
	if err != nil {
		t.Fatal(err)
	}
	if err = ValidateRecoveryPassphrase(pkg, phrase); err != nil {
		t.Fatal(err)
	}
	if ValidateRecoveryPassphrase(pkg, "unrelated recovery phrase") == nil {
		t.Fatal("wrong retained phrase accepted")
	}
}

func TestSetupRecoveryStashIsOnlyAllowedInPrivateConfigAuthority(t *testing.T) {
	base := t.TempDir()
	files, data := filepath.Join(base, "program-files"), filepath.Join(base, "program-data")
	if _, _, err := setupPublicationParents(filepath.Join(data, "PraxisRX", "config", "generated-recovery.dpapi"), files, data); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{filepath.Join(data, "PraxisRX", "state", "generated-recovery.dpapi"), filepath.Join(data, "other", "config", "generated-recovery.dpapi")} {
		if _, _, err := setupPublicationParents(path, files, data); err == nil {
			t.Fatal("stash publication outside immutable config accepted")
		}
	}
}

func TestSetupRecoveryStashDescriptorExcludesInheritedServiceRead(t *testing.T) {
	for _, sddl := range []string{"O:BAD:(A;;FA;;;BA)(A;;FA;;;SY)(A;;RC;;;OW)", "O:BAD:P(A;;FA;;;BA)(A;;FA;;;SY)(A;;RC;;;OW)(A;;FR;;;S-1-5-80-1-2-3-4-5)"} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if validateSetupPhraseDescriptor(sd) == nil {
			t.Fatal("phrase leaf permits inherited or service access")
		}
	}
	sd, err := windows.SecurityDescriptorFromString("O:BAD:P(A;;FA;;;BA)(A;;FA;;;SY)(A;;RC;;;OW)")
	if err != nil {
		t.Fatal(err)
	}
	if err = validateSetupPhraseDescriptor(sd); err != nil {
		t.Fatal(err)
	}
}
