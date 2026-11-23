//go:build !windows

package tunnel

import (
	"io"
	"syscall"
)

type noJob struct{}

func (noJob) Close() error { return nil }

func attachKillOnClose(int) (io.Closer, error) { return noJob{}, nil }

func hiddenProcess() *syscall.SysProcAttr { return nil }
