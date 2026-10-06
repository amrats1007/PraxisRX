package platform

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestStorageAssessmentRejectsSamePhysicalDiskAndUnsupportedWindows(t *testing.T) {
	a := StorageAssessment{Edition: "Professional", Build: 26200, DataFileSystem: "NTFS", BackupFileSystem: "NTFS", DataProtected: true, BackupProtected: true, DataDisk: DiskIdentity{Number: 0, Serial: "disk-a", BusType: 17}, BackupDisk: DiskIdentity{Number: 0, Serial: "disk-a", BusType: 17}}
	if a.Validate() == nil {
		t.Fatal("same physical device accepted")
	}
	a.BackupDisk = DiskIdentity{Number: 1, Serial: "disk-b", BusType: 7}
	if err := a.Validate(); err != nil {
		t.Fatal(err)
	}
	a.Edition = "Core"
	if a.Validate() == nil {
		t.Fatal("Home accepted")
	}
	a.Edition = "Professional"
	a.Build = 22631
	if a.Validate() == nil {
		t.Fatal("unsupported Windows 11 release accepted")
	}
	a.Build = 26200
	a.BackupDisk.Serial = "disk-a"
	if a.Validate() == nil {
		t.Fatal("same hardware via namespace accepted")
	}
}

func TestOfflineWindowsSupportPolicyExpiresOnPublishedLifecycleBoundary(t *testing.T) {
	a := StorageAssessment{Edition: "Professional", Build: 26100, DataFileSystem: "NTFS", BackupFileSystem: "NTFS", DataProtected: true, BackupProtected: true, DataDisk: DiskIdentity{0, "a", 17}, BackupDisk: DiskIdentity{1, "b", 17}}
	if a.validateAt(time.Date(2026, 10, 13, 23, 59, 59, 0, time.UTC)) != nil {
		t.Fatal("last support day rejected")
	}
	if a.validateAt(time.Date(2026, 10, 14, 0, 0, 0, 0, time.UTC)) == nil {
		t.Fatal("expired release accepted")
	}
	a.Build = 99999
	if a.validateAt(time.Date(2026, 10, 6, 0, 0, 0, 0, time.UTC)) == nil {
		t.Fatal("unknown release silently accepted")
	}
}

func TestStorageAssessmentRequiresNativeNTFSForWALAndBackupACLs(t *testing.T) {
	a := StorageAssessment{Edition: "Professional", Build: 26200, DataProtected: true, BackupProtected: true, DataDisk: DiskIdentity{Number: 0, Serial: "a", BusType: 17}, BackupDisk: DiskIdentity{Number: 1, Serial: "b", BusType: 7}}
	if a.Validate() == nil {
		t.Fatal("missing filesystem evidence accepted")
	}
	a.DataFileSystem = "NTFS"
	a.BackupFileSystem = "exFAT"
	if a.Validate() == nil {
		t.Fatal("backup without NTFS ACLs accepted")
	}
	a.BackupFileSystem = "NTFS"
	if err := a.Validate(); err != nil {
		t.Fatal(err)
	}
}
func TestProductionRuntimeRejectsSharedRemoteOriginAndTLSOutsideData(t *testing.T) {
	base := t.TempDir()
	c := Runtime{DataDir: filepath.Join(base, "data"), BackupDir: filepath.Join(base, "backup"), Listen: "127.0.0.1:8443", LANOrigin: "https://clinic.lan:8443", CertificateFile: filepath.Join(base, "data", "tls", "server.crt"), PrivateKeyFile: filepath.Join(base, "data", "tls", "server.key"), RemoteStaffListen: "127.0.0.1:9081", RemoteGuardianListen: "127.0.0.1:9082", StaffOrigin: "https://same.example", GuardianOrigin: "https://same.example"}
	if c.Validate() == nil {
		t.Fatal("shared origins accepted")
	}
	c.GuardianOrigin = "https://guardian.example"
	c.PrivateKeyFile = filepath.Join(base, "outside.key")
	if c.Validate() == nil {
		t.Fatal("unprotected key accepted")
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
