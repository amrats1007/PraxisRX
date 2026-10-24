//go:build !windows

package app

import "testing"

func performanceProcessMemory(t *testing.T, phase string) {
	t.Helper()
	t.Logf("process_memory phase=%s native working-set sampling is Windows-only", phase)
}
