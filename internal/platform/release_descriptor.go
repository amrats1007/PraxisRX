package platform

import (
	"github.com/misktech/praxisrx/internal/store"
	"runtime"
)

// ProductVersion changes only for an explicitly requested product release.
const ProductVersion = "1.0.0"

type ReleaseDescriptor struct {
	Version      string `json:"version"`
	Architecture string `json:"architecture"`
	// SchemaVersion is the schema the release writes. It opens and migrates
	// installed databases from MinSchemaVersion through MaxSchemaVersion,
	// which equals SchemaVersion: no release opens a newer database.
	SchemaVersion    int    `json:"schemaVersion"`
	MinSchemaVersion int    `json:"minSchemaVersion"`
	MaxSchemaVersion int    `json:"maxSchemaVersion"`
	UpdateProtocol   int    `json:"updateProtocol"`
}

func CurrentReleaseDescriptor(version string) ReleaseDescriptor {
	return ReleaseDescriptor{Version: "PraxisRX " + version, Architecture: runtime.GOARCH, SchemaVersion: store.SchemaVersion, MinSchemaVersion: store.MinimumSchemaVersion, MaxSchemaVersion: store.SchemaVersion, UpdateProtocol: 1}
}
