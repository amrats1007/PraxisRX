package internetaccess

import (
	"errors"
	"os"
	"path/filepath"

	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/platform"
)

// TokenStore keeps the tunnel token on this computer only. It lives in the
// protected state directory and is excluded from clinic backups.
type TokenStore struct {
	dir         string
	development bool
}

func NewTokenStore(stateDir string, development bool) TokenStore {
	return TokenStore{dir: filepath.Join(stateDir, "tunnel"), development: development}
}

func (s TokenStore) Dir() string  { return s.dir }
func (s TokenStore) path() string { return filepath.Join(s.dir, "token.dpapi") }

func (s TokenStore) Save(token string) error {
	if _, err := ParseToken(token); err != nil {
		return err
	}
	wrapped, err := platform.ProtectSecret([]byte(token), s.development)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(s.dir, 0o700); err != nil {
		return err
	}
	pending := filepath.Join(s.dir, ".token-"+uuid.NewString()+".pending")
	f, err := os.OpenFile(pending, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(wrapped)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(pending, s.path())
	}
	if err != nil {
		os.Remove(pending)
	}
	return err
}

func (s TokenStore) Load() (string, TunnelToken, error) {
	raw, err := os.ReadFile(s.path())
	if errors.Is(err, os.ErrNotExist) {
		return "", TunnelToken{}, nil
	}
	if err != nil {
		return "", TunnelToken{}, err
	}
	plain, err := platform.UnprotectSecret(raw, s.development)
	if err != nil {
		return "", TunnelToken{}, err
	}
	parsed, err := ParseToken(string(plain))
	if err != nil {
		return "", TunnelToken{}, err
	}
	return string(plain), parsed, nil
}

func (s TokenStore) Remove() error {
	if err := os.Remove(s.path()); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}
