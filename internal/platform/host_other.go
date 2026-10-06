//go:build !windows

package platform

import (
	"fmt"
	"io"
	"os"
)

func AcquireInstanceLock(string) (io.Closer, error) {
	return nil, fmt.Errorf("instance lock requires Windows")
}
func CloudflaredStatus(string) map[string]any {
	return map[string]any{"state": "unsupported", "connectionVerified": false}
}
func PublishExclusive(source, destination string) error {
	if err := os.Link(source, destination); err != nil {
		return err
	}
	return os.Remove(source)
}
