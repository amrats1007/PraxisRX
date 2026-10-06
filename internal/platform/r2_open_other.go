//go:build !windows

package platform

import "os"

func openImmutableForUpload(path string) (*os.File, error) { return os.Open(path) }
