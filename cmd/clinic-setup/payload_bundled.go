//go:build bundled

package main

import _ "embed"

//go:embed payload/payload.zip
var releasePayload []byte
