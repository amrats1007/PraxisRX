//go:build bundled

package main

import (
	_ "embed"
	"fmt"

	"github.com/misktech/praxisrx/internal/clientkit"
)

// This build-generated ZIP contains only the two client tools and their hashes.
// It is independent from the architecture-specific clinic server payload.
//
//go:embed .local/client-payload.zip
var clientExecutablePayload []byte

func bundledClientExecutables() (x86, x64 []byte, err error) {
	x86, x64, err = clientkit.ParseExecutablePayload(clientExecutablePayload)
	if err != nil {
		return nil, nil, fmt.Errorf("bundled client executables are invalid; rebuild deployment/build-installers.ps1: %w", err)
	}
	return x86, x64, nil
}
