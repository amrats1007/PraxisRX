package core

import (
	"errors"
	"runtime"
	"syscall"
)

// ClassifyStorageError translates provider codes without exposing SQL or paths.
func ClassifyStorageError(err error) error {
	var domain *Error
	if errors.As(err, &domain) {
		return err
	}
	if errors.Is(err, syscall.ENOSPC) || (runtime.GOOS == "windows" && (errors.Is(err, syscall.Errno(112)) || errors.Is(err, syscall.Errno(39)))) {
		return E("storage_capacity", 507)
	}
	var sqlite interface{ Code() int }
	if !errors.As(err, &sqlite) {
		return err
	}
	switch sqlite.Code() & 0xff {
	case 5, 6:
		return E("storage_busy", 503)
	case 13:
		return E("storage_capacity", 507)
	case 10, 11, 26:
		return E("storage_unavailable", 503)
	}
	return err
}
