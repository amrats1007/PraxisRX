package platform

import (
	"crypto/sha256"
	"encoding/hex"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"os"
	"runtime"
	"runtime/debug"
	"sync"
)

type BuildIdentity struct {
	ProductVersion          string `json:"productVersion"`
	ExecutableSHA256        string `json:"executableSHA256,omitempty"`
	ExecutableIdentityState string `json:"executableIdentityState"`
	SourceRevision          string `json:"sourceRevision,omitempty"`
	SourceModified          *bool  `json:"sourceModified,omitempty"`
	GoVersion               string `json:"goVersion"`
	OS                      string `json:"os"`
	Architecture            string `json:"architecture"`
	SchemaVersion           int    `json:"schemaVersion"`
	SchemaDefinitionSHA256  string `json:"schemaDefinitionSHA256"`
}

var buildIdentityOnce sync.Once
var buildIdentity BuildIdentity

// This describes the running executable, not a source build or installed
// package. Hash it once per process; Windows prevents replacement while open.
func CurrentBuildIdentity() BuildIdentity {
	buildIdentityOnce.Do(func() {
		schema := sha256.Sum256([]byte(store.Schema))
		buildIdentity = BuildIdentity{ProductVersion: ProductVersion, ExecutableIdentityState: "unknown", GoVersion: runtime.Version(), OS: runtime.GOOS, Architecture: runtime.GOARCH, SchemaVersion: store.SchemaVersion, SchemaDefinitionSHA256: hex.EncodeToString(schema[:])}
		if info, ok := debug.ReadBuildInfo(); ok {
			for _, setting := range info.Settings {
				switch setting.Key {
				case "vcs.revision":
					buildIdentity.SourceRevision = setting.Value
				case "vcs.modified":
					if setting.Value == "true" || setting.Value == "false" {
						modified := setting.Value == "true"
						buildIdentity.SourceModified = &modified
					}
				}
			}
		}
		path, err := os.Executable()
		if err != nil {
			return
		}
		file, err := os.Open(path)
		if err != nil {
			return
		}
		defer file.Close()
		hash := sha256.New()
		if _, err = io.Copy(hash, file); err != nil {
			return
		}
		buildIdentity.ExecutableSHA256 = hex.EncodeToString(hash.Sum(nil))
		buildIdentity.ExecutableIdentityState = "measured"
	})
	result := buildIdentity
	if result.SourceModified != nil {
		value := *result.SourceModified
		result.SourceModified = &value
	}
	return result
}
