//go:build !windows

package platform

import "fmt"

func protectMachine([]byte) ([]byte, error) {
	return nil, fmt.Errorf("production key protection requires Windows DPAPI")
}
func unprotectMachine([]byte) ([]byte, error) {
	return nil, fmt.Errorf("production key protection requires Windows DPAPI")
}
