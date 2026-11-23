package platform

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/localstorage"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const MaxBlobSize = 50 << 20

var ErrIntegrity = errors.New("encrypted content integrity check failed")

type Vault struct {
	dir         string
	stateDir    string
	key         []byte
	development bool
}

func OpenVault(dataDir string, development, create bool) (*Vault, error) {
	return OpenVaultWithState(dataDir, "", development, create)
}

// OpenVaultWithState keeps machine-wrapped keys in protected state while blobs
// remain in the selected data directory. An omitted stateDir uses the legacy layout.
func OpenVaultWithState(dataDir, stateDir string, development, create bool) (*Vault, error) {
	if err := localstorage.Validate(dataDir); err != nil {
		return nil, err
	}
	if stateDir != "" {
		if err := localstorage.Validate(stateDir); err != nil {
			return nil, err
		}
	}
	dir, err := filepath.Abs(dataDir)
	if err != nil {
		return nil, err
	}
	if err = rejectSymlink(dir); err != nil {
		return nil, err
	}
	state := dir
	if stateDir != "" {
		state, err = filepath.Abs(stateDir)
		if err != nil {
			return nil, err
		}
		if err = validateSeparateStateDirectory(dir, "", state); err != nil {
			return nil, err
		}
	}
	secure := func() error {
		if development {
			return nil
		}
		if err := secureProductionDirectory(dir); err != nil {
			return err
		}
		if stateDir != "" {
			return secureRequiredProductionDirectory(state)
		}
		// Legacy layouts still store machine-wrapped authority here and require
		// private ACLs even when selected clinical data storage supports no ACLs.
		return secureRequiredProductionDirectory(dir)
	}
	keyPath := filepath.Join(state, "keys", "runtime.key")
	if err = rejectSymlink(keyPath); err != nil {
		return nil, err
	}
	wrapped, err := os.ReadFile(keyPath)
	var key []byte
	if err == nil {
		if err = secure(); err != nil {
			return nil, err
		}
		key, err = unwrapKey(wrapped, development)
		if err != nil {
			return nil, fmt.Errorf("runtime key unavailable: %w", err)
		}
	} else if os.IsNotExist(err) {
		if !create {
			return nil, fmt.Errorf("runtime key missing")
		}
		entries, e := os.ReadDir(dir)
		if e != nil && !os.IsNotExist(e) {
			return nil, e
		}
		for _, entry := range entries {
			if entry.Name() != "keys" && entry.Name() != ".instance.lock" {
				return nil, fmt.Errorf("existing data without runtime key; restore recovery package")
			}
		}
		if stateDir != "" {
			entries, e = os.ReadDir(state)
			if e != nil && !os.IsNotExist(e) {
				return nil, e
			}
			for _, entry := range entries {
				if entry.Name() != "keys" {
					return nil, fmt.Errorf("existing state without runtime key; restore recovery package")
				}
			}
			if entries, e := os.ReadDir(filepath.Join(dir, "keys")); e == nil && len(entries) > 0 {
				return nil, fmt.Errorf("existing data keys require explicit recovery to separate state")
			}
		}
		if entries, e := os.ReadDir(filepath.Join(state, "keys")); e == nil && len(entries) > 0 {
			return nil, fmt.Errorf("existing keys without runtime key")
		} else if e != nil && !os.IsNotExist(e) {
			return nil, e
		}
		if err = secure(); err != nil {
			return nil, err
		}
		key = make([]byte, 32)
		if _, err = rand.Read(key); err != nil {
			return nil, err
		}
		wrapped, err = wrapKey(key, development)
		if err != nil {
			return nil, err
		}
		if err = os.MkdirAll(filepath.Dir(keyPath), 0700); err != nil {
			return nil, err
		}
		if err = exclusiveFile(keyPath, wrapped); err != nil {
			return nil, err
		}
	} else {
		return nil, err
	}
	if len(key) != 32 {
		return nil, fmt.Errorf("invalid runtime key")
	}
	if err = os.MkdirAll(filepath.Join(dir, "blobs"), 0700); err != nil {
		return nil, err
	}
	return &Vault{dir: dir, stateDir: state, key: key, development: development}, nil
}

func (v *Vault) StateDir() string {
	if v.stateDir != "" {
		return v.stateDir
	}
	return v.dir
}
func (v *Vault) Fingerprint(secret string) string {
	h := hmac.New(sha256.New, v.key)
	h.Write([]byte("PraxisRX password command fingerprint v1\x00"))
	h.Write([]byte(secret))
	return hex.EncodeToString(h.Sum(nil))
}
func validBlobKey(k string) bool { u, e := uuid.Parse(k); return e == nil && u.String() == k }
func (v *Vault) blobPath(key string) (string, error) {
	if !validBlobKey(key) {
		return "", fmt.Errorf("invalid blob key")
	}
	dir := filepath.Join(v.dir, "blobs")
	if err := rejectSymlink(dir); err != nil {
		return "", err
	}
	return filepath.Join(dir, key+".blob"), nil
}
func (v *Vault) Put(plain []byte) (string, error) {
	if len(plain) > MaxBlobSize {
		return "", fmt.Errorf("blob exceeds 50 MB")
	}
	u, err := uuid.NewV7()
	if err != nil {
		return "", err
	}
	id := u.String()
	path, err := v.blobPath(id)
	if err != nil {
		return "", err
	}
	encrypted, err := seal(v.key, plain, []byte("PraxisRX blob v1/"+id))
	if err != nil {
		return "", err
	}
	tmp := filepath.Join(filepath.Dir(path), "."+id+".pending")
	defer os.Remove(tmp)
	if err = exclusiveFile(tmp, encrypted); err != nil {
		return "", err
	}
	if _, err = os.Lstat(path); err == nil {
		return "", fmt.Errorf("blob key collision")
	} else if !os.IsNotExist(err) {
		return "", err
	}
	if err = os.Rename(tmp, path); err != nil {
		return "", err
	}
	return id, nil
}
func (v *Vault) Get(id string) ([]byte, error) {
	path, err := v.blobPath(id)
	if err != nil {
		return nil, err
	}
	if err = rejectSymlink(path); err != nil {
		return nil, err
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, MaxBlobSize+100))
	if err != nil {
		return nil, err
	}
	if len(b) > MaxBlobSize+64 {
		return nil, fmt.Errorf("oversized encrypted blob")
	}
	return unseal(v.key, b, []byte("PraxisRX blob v1/"+id))
}

// Delete removes one validated blob. Repeated deletion is safe after a crash
// between physical deletion and removal of its database cleanup entry.
func (v *Vault) Delete(id string) error {
	path, err := v.blobPath(id)
	if err != nil {
		return err
	}
	if err = rejectSymlink(path); err != nil {
		return err
	}
	if err = os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}
func seal(key, plain, aad []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	return g.Seal(append([]byte("PRXGCM1"), nonce...), nonce, plain, aad), nil
}
func unseal(key, b, aad []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(b) < 7+g.NonceSize()+g.Overhead() || string(b[:7]) != "PRXGCM1" {
		return nil, ErrIntegrity
	}
	p, err := g.Open(nil, b[7:7+g.NonceSize()], b[7+g.NonceSize():], aad)
	if err != nil {
		return nil, ErrIntegrity
	}
	return p, nil
}
func exclusiveFile(path string, b []byte) error {
	if err := rejectSymlink(filepath.Dir(path)); err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		f.Close()
		if !ok {
			os.Remove(path)
		}
	}()
	if _, err = f.Write(b); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	ok = true
	return nil
}
func rejectSymlink(path string) error {
	abs, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	p := abs
	for {
		info, e := os.Lstat(p)
		if e == nil && info.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("symlink or reparse path is not permitted")
		}
		if e != nil && !os.IsNotExist(e) {
			return e
		}
		next := filepath.Dir(p)
		if next == p {
			break
		}
		p = next
	}
	return nil
}
func wrapKey(key []byte, development bool) ([]byte, error) {
	if development {
		return append([]byte("PRXDEV1"), key...), nil
	}
	wrapped, err := protectMachine(key)
	if err != nil {
		return nil, err
	}
	return append([]byte("PRXDPAP1"), wrapped...), nil
}
func unwrapKey(b []byte, development bool) ([]byte, error) {
	if development {
		if !strings.HasPrefix(string(b), "PRXDEV1") || len(b) != 39 {
			return nil, fmt.Errorf("development key format mismatch")
		}
		return append([]byte{}, b[7:]...), nil
	}
	if !strings.HasPrefix(string(b), "PRXDPAP1") {
		return nil, fmt.Errorf("production key must be machine protected")
	}
	return unprotectMachine(b[8:])
}

// ProtectSecret wraps a host-bound secret with the same machine protection as
// runtime keys. Development keeps a labelled plaintext form.
func ProtectSecret(secret []byte, development bool) ([]byte, error) {
	if development {
		return append([]byte("PRXDEVS1"), secret...), nil
	}
	wrapped, err := protectMachine(secret)
	if err != nil {
		return nil, err
	}
	return append([]byte("PRXDPAP1"), wrapped...), nil
}

func UnprotectSecret(b []byte, development bool) ([]byte, error) {
	if development {
		if !strings.HasPrefix(string(b), "PRXDEVS1") {
			return nil, fmt.Errorf("development secret format mismatch")
		}
		return append([]byte{}, b[8:]...), nil
	}
	if !strings.HasPrefix(string(b), "PRXDPAP1") {
		return nil, fmt.Errorf("production secret must be machine protected")
	}
	return unprotectMachine(b[8:])
}
