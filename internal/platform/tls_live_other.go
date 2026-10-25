//go:build !windows

package platform

import (
	"os"
	"path/filepath"
	"syscall"
)

func pinTLSRenewalDirectory(dir string) (func(), error) {
	if err := rejectSymlink(dir); err != nil {
		return nil, err
	}
	file, err := os.Open(dir)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil || !info.IsDir() {
		file.Close()
		return nil, ErrTLSRenewalInvalidAuthority
	}
	return func() { file.Close() }, nil
}

func openTLSRegularFile(path string) (*os.File, error) {
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return nil, err
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || stat.Nlink != 1 || !info.Mode().IsRegular() {
		file.Close()
		return nil, ErrTLSRenewalInvalidAuthority
	}
	return file, nil
}

func replaceTLSFile(source, destination string, check func() error) error {
	return publishTLSFile(source, destination, true, check)
}

func publishTLSFile(source, destination string, replace bool, check func() error) error {
	if filepath.Dir(source) != filepath.Dir(destination) {
		return ErrTLSRenewalInvalidAuthority
	}
	if err := check(); err != nil {
		return err
	}
	if !replace {
		// A hard-link publication provides native no-replacement semantics;
		// removing the stage immediately restores a single-link managed file.
		if err := os.Link(source, destination); err != nil {
			return err
		}
		if err := os.Remove(source); err != nil {
			return err
		}
	} else if err := os.Rename(source, destination); err != nil {
		return err
	}
	dir, err := os.Open(filepath.Dir(destination))
	if err != nil {
		return err
	}
	defer dir.Close()
	return dir.Sync()
}
