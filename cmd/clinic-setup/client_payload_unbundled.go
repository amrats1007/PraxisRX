//go:build !bundled

package main

import "errors"

func bundledClientExecutables() (x86, x64 []byte, err error) {
	return nil, nil, errors.New("client executables are unavailable in this development installer; build the bundled installer with deployment/build-installers.ps1")
}
