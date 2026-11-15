//go:build !windows

package documents

import (
	"os"
	"os/exec"
)

// Non-Windows development gets subprocess wall-time and parser limits. Native
// Windows is the qualified deployment with a hard OS memory/process limit.
func configurePDFWorker(cmd *exec.Cmd)                     {}
func containPDFWorker(process *os.Process) (func(), error) { return func() {}, nil }
