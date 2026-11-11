package platform

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestResumeRestoredTLSRecoversEveryPartialPublicationWithOriginalCA(t *testing.T) {
	for _, keep := range []int{0, 1, 2, 3, 4} {
		t.Run(string(rune('0'+keep)), func(t *testing.T) {
			v, err := OpenVault(t.TempDir(), true, true)
			if err != nil {
				t.Fatal(err)
			}
			first, err := ProvisionTLS(v, "https://PraxisRX:8443", []string{"192.168.5.12"})
			if err != nil {
				t.Fatal(err)
			}
			before, _ := os.ReadFile(first.PrivateKeyFile)
			names := []string{"root-ca.crt", "server.crt", "server.key", "state.json"}
			for _, name := range names[keep:] {
				if err = os.Remove(filepath.Join(v.StateDir(), "tls", name)); err != nil {
					t.Fatal(err)
				}
			}
			next, err := ResumeRestoredTLS(v, first.CAPrivateBlobKey, "https://PraxisRX:8443", []string{"192.168.5.12"})
			if err != nil {
				t.Fatal(err)
			}
			if next.Fingerprint != first.Fingerprint {
				t.Fatal("root identity changed")
			}
			if err = ValidateTLS(v, "https://PraxisRX:8443", first.CAPrivateBlobKey); err != nil {
				t.Fatal(err)
			}
			if keep == 4 {
				after, _ := os.ReadFile(next.PrivateKeyFile)
				if !bytes.Equal(before, after) {
					t.Fatal("completed TLS replayed")
				}
			}
		})
	}
}

func TestResumeRestoredTLSRefusesUnmanagedFilesWithoutDeletion(t *testing.T) {
	v, err := OpenVault(t.TempDir(), true, true)
	if err != nil {
		t.Fatal(err)
	}
	first, err := ProvisionTLS(v, "https://PraxisRX:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(filepath.Join(v.StateDir(), "tls", "state.json")); err != nil {
		t.Fatal(err)
	}
	extra := filepath.Join(v.StateDir(), "tls", "operator-notes.txt")
	if err = os.WriteFile(extra, []byte("retain"), 0600); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(first.PrivateKeyFile)
	if _, err = ResumeRestoredTLS(v, first.CAPrivateBlobKey, "https://PraxisRX:8443", nil); err == nil {
		t.Fatal("unmanaged material accepted")
	}
	after, _ := os.ReadFile(first.PrivateKeyFile)
	if !bytes.Equal(before, after) {
		t.Fatal("unmanaged failure changed TLS")
	}
}
