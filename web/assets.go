package web

import (
	"embed"
	"io/fs"
)

// Assets contains the locally bundled frontend, including its fonts.
//
//go:embed all:dist
var Assets embed.FS

func Files() (fs.FS, error) { return fs.Sub(Assets, "dist") }
