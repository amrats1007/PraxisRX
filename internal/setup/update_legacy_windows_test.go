//go:build windows

package setup

import (
	"bytes"
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestUpdateNativeLegacyAuthenticationPreservesOriginalAuthority(t *testing.T) {
	loc, files, _ := repairFixture(t)
	path := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
	var j journal
	json.Unmarshal(files.files[path], &j)
	j.Plan.Runtime.StateDir = j.Plan.Runtime.DataDir
	j.Plan.Runtime.CertificateFile = filepath.Join(j.Plan.Runtime.StateDir, "tls", "server.crt")
	j.Plan.Runtime.PrivateKeyFile = filepath.Join(j.Plan.Runtime.StateDir, "tls", "server.key")
	files.files[path], _ = json.Marshal(j)
	files.files[j.Plan.ConfigFile], _ = json.Marshal(j.Plan.Runtime)
	before := bytes.Clone(files.files[path])
	runtime := bytes.Clone(files.files[j.Plan.ConfigFile])
	p, hashes, digest, err := authenticateUpdateSource(context.Background(), loc, files)
	if err != nil {
		t.Fatal(err)
	}
	if p.Runtime.StateDir != p.Runtime.DataDir || hashes[path] != updateHash(before) || hashes[p.ConfigFile] != updateHash(runtime) || digest != j.ReleaseSHA256 || !bytes.Equal(before, files.files[path]) || files.applied != 0 {
		t.Fatal("legacy authentication rewrote original authority")
	}
	if _, _, _, err = authenticateUninstall(context.Background(), loc, files); err == nil {
		t.Fatal("update-specific compatibility weakened generic uninstall authentication")
	}
	for _, kind := range []string{"external-state", "wrong-tls", "partial"} {
		t.Run(kind, func(t *testing.T) {
			modified := j
			switch kind {
			case "external-state":
				modified.Plan.Runtime.DataDir = filepath.Join(loc.ProgramData, "elsewhere")
				modified.Plan.Runtime.StateDir = modified.Plan.Runtime.DataDir
			case "wrong-tls":
				modified.Plan.Runtime.CertificateFile = filepath.Join(loc.ProgramData, "elsewhere", "server.crt")
			case "partial":
				modified.Complete = false
			}
			files.files[path], _ = json.Marshal(modified)
			if _, _, _, err := authenticateUpdateSource(context.Background(), loc, files); err == nil {
				t.Fatal("accepted unbound legacy installation")
			}
		})
	}
}
