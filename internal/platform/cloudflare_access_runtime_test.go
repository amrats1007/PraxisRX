package platform

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestCloudflareAccessRuntimeRejectsInvalidOptIn(t *testing.T) {
	for _, raw := range []string{
		`{}`, `{"issuer":"https://clinic.cloudflareaccess.com"}`, `{"issuer":"http://clinic.cloudflareaccess.com","audience":"staff"}`,
		`{"issuer":"https://attacker.example","audience":"staff"}`, `{"issuer":"https://clinic.cloudflareaccess.com/path","audience":"staff"}`,
		`{"issuer":"https://clinic.cloudflareaccess.com:443","audience":"staff"}`, `{"issuer":"https://clinic.cloudflareaccess.com/","audience":"staff"}`,
		`{"issuer":"https://clinic.cloudflareaccess.com#","audience":"staff"}`, `{"issuer":"https://clinic.cloudflareaccess.com?","audience":"staff"}`,
	} {
		t.Run(raw, func(t *testing.T) {
			base := t.TempDir()
			c := Runtime{DataDir: filepath.Join(base, "data"), BackupDir: filepath.Join(base, "backup"), Listen: "127.0.0.1:8443", LANOrigin: "https://clinic.lan:8443", CertificateFile: filepath.Join(base, "data", "tls", "server.crt"), PrivateKeyFile: filepath.Join(base, "data", "tls", "server.key"), RemoteStaffListen: "127.0.0.1:9081", StaffOrigin: "https://staff.example"}
			if err := json.Unmarshal([]byte(`{"cloudflareAccess":`+raw+`}`), &c); err != nil {
				t.Fatal(err)
			}
			if err := c.Validate(); err == nil {
				t.Fatal("invalid Access opt-in accepted")
			}
		})
	}
}

func TestCloudflareAccessRuntimeKeepsLegacyAndLocalIndependent(t *testing.T) {
	base := t.TempDir()
	production := Runtime{DataDir: filepath.Join(base, "data"), BackupDir: filepath.Join(base, "backup"), Listen: "127.0.0.1:8443", LANOrigin: "https://clinic.lan:8443", CertificateFile: filepath.Join(base, "data", "tls", "server.crt"), PrivateKeyFile: filepath.Join(base, "data", "tls", "server.key"), RemoteStaffListen: "127.0.0.1:9081", StaffOrigin: "https://staff.example"}
	if err := production.Validate(); err != nil {
		t.Fatalf("legacy remote configuration: %v", err)
	}
	production.CloudflareAccess = &CloudflareAccessConfig{Issuer: accessTestIssuer, Audience: "staff-aud"}
	if err := production.Validate(); err != nil {
		t.Fatalf("configured staff boundary: %v", err)
	}
	production.RemoteStaffListen = ""
	if production.Validate() == nil {
		t.Fatal("Access configuration without staff listener accepted")
	}
	local := Runtime{Development: true, DataDir: filepath.Join(base, "local"), BackupDir: filepath.Join(base, "local-backup")}
	if err := local.Validate(); err != nil {
		t.Fatal(err)
	}
	local.CloudflareAccess = &CloudflareAccessConfig{Issuer: accessTestIssuer, Audience: "staff-aud"}
	if local.Validate() == nil {
		t.Fatal("Access configuration on development accepted")
	}
	if v, err := NewCloudflareAccessVerifier(nil); v != nil || err != nil {
		t.Fatal("omitted Access config must not initialize a verifier")
	}
}
