//go:build bundled && amd64

package tunnel

import _ "embed"

// Placed by deployment/fetch-cloudflared.ps1 after its pinned SHA256 matches.
//
//go:embed .local/cloudflared-amd64.exe
var bundledExecutable []byte

//go:embed .local/cloudflared.version
var bundledVersion string

func bundledBytes() ([]byte, string) { return bundledExecutable, bundledVersion }
