//go:build !windows

package platform

import "fmt"

func secureProductionDirectory(string) error {
	return fmt.Errorf("production private ACLs require Windows")
}
