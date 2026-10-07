package platform

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type storageEvidence struct {
	Version       int               `json:"version"`
	CreatedAt     string            `json:"createdAt"`
	Configuration string            `json:"configuration"`
	Assessment    StorageAssessment `json:"assessment"`
	Signature     string            `json:"signature,omitempty"`
}

func storageBinding(c Runtime) string {
	h := sha256.Sum256([]byte(fmt.Sprintf("%s\x00%s\x00%s\x00%t", filepath.Clean(c.DataDir), filepath.Clean(c.BackupDir), filepath.Clean(c.EffectiveStateDir()), c.RequireBitLocker)))
	return hex.EncodeToString(h[:])
}
func InitializeStorageGuard(c Runtime) error {
	if c.Development || c.AttestationDir == "" {
		return fmt.Errorf("production attestation directory required")
	}
	if err := rejectSymlink(c.AttestationDir); err != nil {
		return err
	}
	privatePath := filepath.Join(c.AttestationDir, "signing.dpapi")
	publicPath := filepath.Join(c.AttestationDir, "verification.pem")
	if _, err := os.Stat(privatePath); err == nil {
		if _, err = os.Stat(publicPath); err != nil {
			return fmt.Errorf("storage attestation key pair incomplete")
		}
		return nil
	} else if !os.IsNotExist(err) {
		return err
	}
	if _, err := os.Stat(publicPath); !os.IsNotExist(err) {
		return fmt.Errorf("storage attestation public key already exists")
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return err
	}
	wrapped, err := wrapKey(der, false)
	if err != nil {
		return err
	}
	public, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(c.AttestationDir, 0700); err != nil {
		return err
	}
	if err = exclusiveFile(privatePath, wrapped); err != nil {
		return err
	}
	if err = exclusiveFile(publicPath, pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: public})); err != nil {
		os.Remove(privatePath)
		return err
	}
	return nil
}
func writeStorageEvidence(c Runtime, a StorageAssessment, now time.Time) error {
	wrapped, err := os.ReadFile(filepath.Join(c.AttestationDir, "signing.dpapi"))
	if err != nil {
		return err
	}
	der, err := unwrapKey(wrapped, false)
	if err != nil {
		return err
	}
	parsed, err := x509.ParsePKCS8PrivateKey(der)
	if err != nil {
		return err
	}
	key, ok := parsed.(*ecdsa.PrivateKey)
	if !ok {
		return fmt.Errorf("unexpected attestation key")
	}
	e := storageEvidence{Version: 1, CreatedAt: now.UTC().Format(time.RFC3339Nano), Configuration: storageBinding(c), Assessment: a}
	plain, err := json.Marshal(e)
	if err != nil {
		return err
	}
	digest := sha256.Sum256(plain)
	signature, err := ecdsa.SignASN1(rand.Reader, key, digest[:])
	if err != nil {
		return err
	}
	e.Signature = base64.StdEncoding.EncodeToString(signature)
	b, err := json.Marshal(e)
	if err != nil {
		return err
	}
	return atomicFile(filepath.Join(c.AttestationDir, "current.json"), b)
}
func verifyStorageEvidence(c Runtime, now time.Time) (StorageAssessment, error) {
	var e storageEvidence
	if c.AttestationDir == "" {
		return e.Assessment, fmt.Errorf("installer-managed storage guard required")
	}
	for _, name := range []string{"verification.pem", "current.json"} {
		if err := rejectSymlink(filepath.Join(c.AttestationDir, name)); err != nil {
			return e.Assessment, err
		}
	}
	public, err := os.ReadFile(filepath.Join(c.AttestationDir, "verification.pem"))
	if err != nil {
		return e.Assessment, fmt.Errorf("storage guard public key unavailable; run installer")
	}
	block, _ := pem.Decode(public)
	if block == nil {
		return e.Assessment, fmt.Errorf("invalid storage guard public key")
	}
	parsed, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return e.Assessment, err
	}
	key, ok := parsed.(*ecdsa.PublicKey)
	if !ok {
		return e.Assessment, fmt.Errorf("invalid storage guard key")
	}
	raw, err := os.ReadFile(filepath.Join(c.AttestationDir, "current.json"))
	if err != nil || len(raw) > 16<<10 {
		return e.Assessment, fmt.Errorf("fresh storage guard evidence unavailable")
	}
	if json.Unmarshal(raw, &e) != nil || e.Version != 1 || e.Configuration != storageBinding(c) {
		return e.Assessment, fmt.Errorf("storage guard configuration mismatch")
	}
	stamp, err := time.Parse(time.RFC3339Nano, e.CreatedAt)
	if err != nil || now.Sub(stamp) > 60*time.Second || stamp.Sub(now) > 10*time.Second {
		return e.Assessment, fmt.Errorf("storage guard evidence stale; check PraxisRXStorageGuard service")
	}
	signature, err := base64.StdEncoding.DecodeString(e.Signature)
	if err != nil {
		return e.Assessment, err
	}
	e.Signature = ""
	plain, _ := json.Marshal(e)
	digest := sha256.Sum256(plain)
	if !ecdsa.VerifyASN1(key, digest[:], signature) {
		return e.Assessment, fmt.Errorf("storage guard signature invalid")
	}
	return e.Assessment, e.Assessment.Validate(c.RequireBitLocker)
}
func StorageHealth(c Runtime) map[string]any {
	if c.Development {
		return map[string]any{"verified": false, "development": true, "code": "development_storage"}
	}
	a, err := protectedStorageAssessment(c)
	if err != nil {
		return map[string]any{"verified": false, "code": "storage_protection_unverified"}
	}
	var bitlocker, independent any
	if a.DataProtectionKnown && a.BackupProtectionKnown {
		bitlocker = a.DataProtected && a.BackupProtected
	}
	if a.DataDiskKnown && a.BackupDiskKnown {
		if a.DataDisk.Number == a.BackupDisk.Number {
			independent = false
		} else if physicalBus(a.DataDisk.BusType) && physicalBus(a.BackupDisk.BusType) && a.DataDisk.Serial != "" && a.BackupDisk.Serial != "" {
			independent = !strings.EqualFold(strings.TrimSpace(a.DataDisk.Serial), strings.TrimSpace(a.BackupDisk.Serial))
		}
	}
	warnings := []string{}
	if bitlocker != true {
		warnings = append(warnings, "disk_encryption_not_verified")
	}
	if !a.DataACLs {
		warnings = append(warnings, "local_database_access_not_isolated_by_filesystem")
	}
	if !a.BackupACLs {
		warnings = append(warnings, "backup_repository_access_not_isolated_by_filesystem")
	}
	if independent == false || strings.EqualFold(filepath.VolumeName(c.DataDir), filepath.VolumeName(c.BackupDir)) {
		warnings = append(warnings, "backup_may_share_primary_device")
	}
	return map[string]any{"verified": true, "code": "storage_compatible", "windowsEdition": a.Edition, "windowsMajor": a.WindowsMajor, "windowsMinor": a.WindowsMinor, "windowsBuild": a.Build, "requireBitLocker": c.RequireBitLocker, "bitlockerProtected": bitlocker, "physicalDevicesDistinct": independent, "dataFileSystem": a.DataFileSystem, "backupFileSystem": a.BackupFileSystem, "dataFileSystemACLs": a.DataACLs, "backupFileSystemACLs": a.BackupACLs, "databaseApplicationEncrypted": false, "privateStateSeparate": !strings.EqualFold(filepath.Clean(c.EffectiveStateDir()), filepath.Clean(c.DataDir)), "warnings": warnings}
}

func physicalBus(bus uint32) bool {
	switch bus {
	case 1, 2, 3, 6, 7, 10, 11, 12, 13, 17, 18:
		return true
	}
	return false
}
func StorageGuardLoop(ctx context.Context, c Runtime) error {
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	ready := false
	for {
		assessment, err := probeStorageDirect(c)
		if err == nil {
			err = writeStorageEvidence(c, assessment, time.Now())
		}
		if err != nil {
			return fmt.Errorf("storage guard assessment failed")
		}
		if !ready {
			NotifyServiceReady(ctx)
			ready = true
		}
		select {
		case <-ctx.Done():
			return nil
		case <-tick.C:
		}
	}
}
