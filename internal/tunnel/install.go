package tunnel

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
)

var errDigestMismatch = errors.New("tunnel connector digest mismatch")

// Install keeps exactly one verified copy of the connector in dir, named by its
// digest, and returns its path. Damaged copies and older versions are removed.
func Install(dir string, b Bundled) (string, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	target := filepath.Join(dir, "cloudflared-"+b.SHA256+".exe")
	if fileDigest(target) != b.SHA256 {
		pending := filepath.Join(dir, ".cloudflared-"+uuid.NewString()+".pending")
		if err := os.WriteFile(pending, b.bytes, 0o700); err != nil {
			os.Remove(pending)
			return "", err
		}
		if fileDigest(pending) != b.SHA256 {
			os.Remove(pending)
			return "", errors.New("tunnel connector copy is corrupt")
		}
		os.Remove(target)
		if err := os.Rename(pending, target); err != nil {
			os.Remove(pending)
			return "", err
		}
	}
	entries, _ := os.ReadDir(dir)
	for _, entry := range entries {
		name := entry.Name()
		if name != filepath.Base(target) && (strings.HasPrefix(name, "cloudflared-") && strings.HasSuffix(name, ".exe") || strings.HasPrefix(name, ".cloudflared-") && strings.HasSuffix(name, ".pending")) {
			os.Remove(filepath.Join(dir, name)) // best effort: a running copy stays locked
		}
	}
	return target, nil
}

func fileDigest(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	digest, _ := readerDigest(f)
	return digest
}

func readerDigest(r io.Reader) (string, error) {
	h := sha256.New()
	if _, err := io.Copy(h, r); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
