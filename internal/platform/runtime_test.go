package platform

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func TestStorageAssessmentAcceptsWindows10And11EditionsWithoutReleaseOrStorageAllowlist(t *testing.T) {
	for _, edition := range []string{"Core", "CoreN", "Professional", "ProfessionalN", "Enterprise", "Education", "IoTEnterprise", "ServerStandard", "FutureEdition", ""} {
		for _, build := range []uint32{10240, 14393, 19045, 22000, 22631, 26100, 26200, 99999} {
			for _, fs := range []string{"NTFS", "ReFS", "exFAT", "FAT32", "FAT", "FutureLocalFS"} {
				a := StorageAssessment{Edition: edition, Build: build, DataFileSystem: fs, BackupFileSystem: fs, DataDisk: DiskIdentity{0, "", 0}, BackupDisk: DiskIdentity{0, "", 0}}
				if err := json.Unmarshal([]byte(`{"WindowsMajor":10}`), &a); err != nil {
					t.Fatal(err)
				}
				if err := a.Validate(); err != nil {
					t.Fatalf("edition=%q build=%d filesystem=%s: %v", edition, build, fs, err)
				}
			}
		}
	}
}

func TestStorageAssessmentStillRequiresWindows10AndFilesystemEvidence(t *testing.T) {
	a := StorageAssessment{Edition: "Professional", Build: 26200, DataFileSystem: "NTFS", BackupFileSystem: "NTFS", DataProtected: true, BackupProtected: true, DataDisk: DiskIdentity{0, "a", 17}, BackupDisk: DiskIdentity{1, "b", 17}}
	json.Unmarshal([]byte(`{"WindowsMajor":6}`), &a)
	if a.Validate() == nil {
		t.Fatal("pre-Windows 10 host accepted")
	}
	json.Unmarshal([]byte(`{"WindowsMajor":10}`), &a)
	a.DataFileSystem = ""
	if a.Validate() == nil {
		t.Fatal("missing data filesystem evidence accepted")
	}
	a.DataFileSystem = "NTFS"
	a.BackupFileSystem = ""
	if a.Validate() == nil {
		t.Fatal("missing backup filesystem evidence accepted")
	}
}

func TestBitLockerPolicyIsExplicitAndFailsClosedOnlyWhenRequired(t *testing.T) {
	a := StorageAssessment{WindowsMajor: 10, Edition: "Core", Build: 19045, DataFileSystem: "exFAT", BackupFileSystem: "FAT32"}
	if err := a.Validate(false); err != nil {
		t.Fatal(err)
	}
	if a.Validate(true) == nil {
		t.Fatal("strict encryption policy accepted unknown protection")
	}
	a.DataProtectionKnown, a.BackupProtectionKnown = true, true
	a.DataProtected = true
	if a.Validate(true) == nil {
		t.Fatal("strict encryption policy accepted an unprotected backup volume")
	}
	a.BackupProtected = true
	if err := a.Validate(true); err != nil {
		t.Fatal(err)
	}
	a.BackupReadOnly = true
	if a.Validate(false) == nil {
		t.Fatal("read-only backup volume accepted")
	}
}
func TestProductionRuntimeRejectsTLSOutsideState(t *testing.T) {
	base := t.TempDir()
	c := Runtime{DataDir: filepath.Join(base, "data"), BackupDir: filepath.Join(base, "backup"), Listen: "127.0.0.1:8443", LANOrigin: "https://clinic.lan:8443", CertificateFile: filepath.Join(base, "data", "tls", "server.crt"), PrivateKeyFile: filepath.Join(base, "outside.key")}
	if c.Validate() == nil {
		t.Fatal("unprotected key accepted")
	}
}
func TestLoadRuntimeIgnoresAndReportsLegacyTunnelFields(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"data", "backup"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(root, "runtime.json")
	raw := `{"development":true,"dataDir":` + strconv.Quote(filepath.Join(root, "data")) + `,"backupDir":` + strconv.Quote(filepath.Join(root, "backup")) + `,"listen":"127.0.0.1:8080","remoteStaffListen":"127.0.0.1:9081","staffOrigin":"https://staff.example.com","cloudflareAccess":{"issuer":"https://x.cloudflareaccess.com","audience":"a"}}`
	if err := os.WriteFile(path, []byte(raw), 0o600); err != nil {
		t.Fatal(err)
	}
	c, err := LoadRuntime(path)
	if err != nil {
		t.Fatal("legacy tunnel fields must not block startup:", err)
	}
	if c.LegacyTunnelFields != "cloudflareAccess,remoteStaffListen,staffOrigin" {
		t.Fatalf("legacy fields = %q", c.LegacyTunnelFields)
	}
}
func TestRotatingLogPreservesBoundedOwnedFiles(t *testing.T) {
	dir := t.TempDir()
	w, err := OpenRotatingLog(dir, 64, 2)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 30; i++ {
		if _, err = w.Write([]byte("redacted operational message\n")); err != nil {
			t.Fatal(err)
		}
	}
	w.Close()
	files, err := os.ReadDir(filepath.Join(dir, "logs"))
	if err != nil {
		t.Fatal(err)
	}
	if len(files) > 3 {
		t.Fatal("retention unbounded")
	}
	for _, f := range files {
		info, _ := f.Info()
		if info.Size() > 64 {
			t.Fatal("size unbounded")
		}
	}
}
