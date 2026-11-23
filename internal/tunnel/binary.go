// Package tunnel embeds, installs and supervises the Cloudflare connector.
package tunnel

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
)

var ErrBinaryUnavailable = errors.New("tunnel connector is not bundled in this build")

// Bundled is the cloudflared executable embedded at build time.
type Bundled struct {
	Version string
	SHA256  string
	bytes   []byte
}

func newBundled(raw []byte, version string) Bundled {
	sum := sha256.Sum256(raw)
	return Bundled{Version: strings.TrimSpace(version), SHA256: hex.EncodeToString(sum[:]), bytes: raw}
}

var bundled = sync.OnceValues(func() (Bundled, error) {
	raw, version := bundledBytes()
	if len(raw) == 0 {
		return Bundled{}, ErrBinaryUnavailable
	}
	return newBundled(raw, version), nil
})

// Binary returns the connector embedded in this build.
func Binary() (Bundled, error) { return bundled() }
