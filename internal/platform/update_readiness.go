package platform

import (
	"crypto/hmac"
	"io"
	"os"
	"path/filepath"
)

// UpdateReadiness rechecks retained key/recovery bytes and repository identity
// without snapshots, clinical mutation, ACL repair or phrase disclosure.
func (b *Backup) UpdateReadiness() (keys, recovery, repository bool) {
	if b == nil || b.v == nil {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	read := func(path string, max int64) ([]byte, error) {
		if err := rejectSymlink(path); err != nil {
			return nil, err
		}
		f, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil || !st.Mode().IsRegular() || st.Size() < 0 || st.Size() > max {
			return nil, ErrIntegrity
		}
		raw, err := io.ReadAll(io.LimitReader(f, max+1))
		if len(raw) > int(max) {
			return nil, ErrIntegrity
		}
		return raw, err
	}
	wrapped, err := read(filepath.Join(b.v.StateDir(), "keys", "runtime.key"), 16384)
	if err == nil {
		key, e := unwrapKey(wrapped, b.v.development)
		keys = e == nil && hmac.Equal(key, b.v.key)
		for i := range key {
			key[i] = 0
		}
	}
	wrapped, err = read(filepath.Join(b.v.StateDir(), "keys", "backup.key"), 16384)
	backupKeyOK := false
	if err == nil {
		key, e := unwrapKey(wrapped, b.v.development)
		backupKeyOK = e == nil && hmac.Equal(key, b.key) && len(key) == 32
		for i := range key {
			key[i] = 0
		}
	}
	pkg, err := read(filepath.Join(b.v.StateDir(), "keys", "recovery.pkg"), 4096)
	tag, e := read(filepath.Join(b.v.StateDir(), "keys", "recovery.tag"), 32)
	recovery = backupKeyOK && err == nil && e == nil && hmac.Equal(tag, recoveryTag(b.key, pkg))
	owner, err := read(filepath.Join(b.repository, ".praxisrx-owner"), 128)
	repository = err == nil && string(owner) == b.v.Fingerprint("backup repository owner v1")
	for _, name := range []string{"snapshots", "objects"} {
		path := filepath.Join(b.repository, name)
		if rejectSymlink(path) != nil {
			repository = false
			continue
		}
		f, e := os.Open(path)
		if e != nil {
			repository = false
			continue
		}
		_, e = f.Readdirnames(1)
		f.Close()
		if e != nil && e != io.EOF {
			repository = false
		}
	}
	return
}
