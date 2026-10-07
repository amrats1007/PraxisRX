package platform

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"golang.org/x/crypto/argon2"
	"os"
	"path/filepath"
	"unicode/utf8"
)

type recoveryEnvelope struct {
	Version    int    `json:"version"`
	Salt       string `json:"salt"`
	Ciphertext string `json:"ciphertext"`
	Memory     uint32 `json:"memoryKiB"`
	Time       uint32 `json:"iterations"`
	Threads    uint8  `json:"parallelism"`
}

func recoveryPackage(key []byte, passphrase string) ([]byte, error) {
	if utf8.RuneCountInString(passphrase) < 16 || len(passphrase) > 512 {
		return nil, fmt.Errorf("recovery passphrase must have 16 to 512 characters")
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	derived := argon2.IDKey([]byte(passphrase), salt, 3, 65536, 1, 32)
	ciphertext, err := seal(derived, key, []byte("PraxisRX portable recovery v1"))
	if err != nil {
		return nil, err
	}
	return json.Marshal(recoveryEnvelope{1, base64.StdEncoding.EncodeToString(salt), base64.StdEncoding.EncodeToString(ciphertext), 65536, 3, 1})
}
func unlockRecovery(pkg []byte, passphrase string) ([]byte, error) {
	if len(pkg) > 4096 || len(passphrase) > 512 {
		return nil, ErrIntegrity
	}
	var p recoveryEnvelope
	if json.Unmarshal(pkg, &p) != nil || p.Version != 1 || p.Memory != 65536 || p.Time != 3 || p.Threads != 1 {
		return nil, ErrIntegrity
	}
	salt, err := base64.StdEncoding.DecodeString(p.Salt)
	if err != nil || len(salt) != 16 {
		return nil, ErrIntegrity
	}
	ciphertext, err := base64.StdEncoding.DecodeString(p.Ciphertext)
	if err != nil {
		return nil, ErrIntegrity
	}
	derived := argon2.IDKey([]byte(passphrase), salt, p.Time, p.Memory, p.Threads, 32)
	key, err := unseal(derived, ciphertext, []byte("PraxisRX portable recovery v1"))
	if err != nil || len(key) != 32 {
		return nil, ErrIntegrity
	}
	return key, nil
}

// AuthorizeRecovery proves custody of this clinic's portable envelope without
// returning backup/runtime keys. OS administrator and auth lifecycle checks
// remain mandatory at the offline recovery command boundary.
func (b *Backup) AuthorizeRecovery(pkg []byte, passphrase string) error {
	if b == nil || !b.Ready() {
		return ErrIntegrity
	}
	b.mu.Lock()
	expected := append([]byte(nil), b.key...)
	b.mu.Unlock()
	defer func() {
		for i := range expected {
			expected[i] = 0
		}
	}()
	actual, err := unlockRecovery(pkg, passphrase)
	if err != nil {
		return ErrIntegrity
	}
	defer func() {
		for i := range actual {
			actual[i] = 0
		}
	}()
	if subtle.ConstantTimeCompare(actual, expected) != 1 {
		return ErrIntegrity
	}
	return nil
}
func (b *Backup) InitializeRecovery(passphrase string) ([]byte, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.ready.Load() {
		return nil, fmt.Errorf("recovery already initialized; use the retained offline package")
	}
	keyPath := filepath.Join(b.v.StateDir(), "keys", "backup.key")
	pkgPath := filepath.Join(b.v.StateDir(), "keys", "recovery.pkg")
	if _, err := os.Stat(keyPath); !os.IsNotExist(err) {
		return nil, fmt.Errorf("backup key exists without validated recovery state")
	}
	if _, err := os.Stat(pkgPath); !os.IsNotExist(err) {
		return nil, fmt.Errorf("recovery package exists")
	}
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	pkg, err := recoveryPackage(key, passphrase)
	if err != nil {
		return nil, err
	}
	wrapped, err := wrapKey(key, b.v.development)
	if err != nil {
		return nil, err
	}
	if err = exclusiveFile(keyPath, wrapped); err != nil {
		return nil, err
	}
	if err = exclusiveFile(pkgPath, pkg); err != nil {
		os.Remove(keyPath)
		return nil, err
	}
	if err = exclusiveFile(filepath.Join(b.v.StateDir(), "keys", "recovery.tag"), recoveryTag(key, pkg)); err != nil {
		os.Remove(pkgPath)
		os.Remove(keyPath)
		return nil, err
	}
	b.key = key
	b.ready.Store(true)
	return pkg, nil
}

func recoveryTag(key, pkg []byte) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte("PraxisRX recovery package integrity v1\x00"))
	h.Write(pkg)
	return h.Sum(nil)
}
func verifyRecoveryTag(dataDir string, key, pkg []byte) error {
	path := filepath.Join(dataDir, "keys", "recovery.tag")
	if err := rejectSymlink(path); err != nil {
		return err
	}
	tag, err := os.ReadFile(path)
	if err != nil || !hmac.Equal(tag, recoveryTag(key, pkg)) {
		return fmt.Errorf("portable recovery package integrity failed")
	}
	return nil
}
