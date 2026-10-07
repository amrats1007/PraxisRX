package platform

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

type DiskIdentity struct {
	Number  uint32
	Serial  string
	BusType uint32
}
type StorageAssessment struct {
	Edition                                    string
	WindowsMajor, WindowsMinor                 uint32
	Build                                      uint32
	DataProtected, BackupProtected             bool
	DataProtectionKnown, BackupProtectionKnown bool
	DataDisk, BackupDisk                       DiskIdentity
	DataDiskKnown, BackupDiskKnown             bool
	DataFileSystem, BackupFileSystem           string
	DataACLs, BackupACLs                       bool
	DataReadOnly, BackupReadOnly               bool
}

// Validate checks runtime compatibility. Encryption is an explicit optional
// deployment policy; edition, release lifecycle and device layout are metadata.
func (a StorageAssessment) Validate(requireBitLocker ...bool) error {
	if a.WindowsMajor < 10 {
		return errors.New("production requires Windows 10 or later")
	}
	if strings.TrimSpace(a.DataFileSystem) == "" || strings.TrimSpace(a.BackupFileSystem) == "" {
		return errors.New("data and backup repositories require verifiable local filesystem information")
	}
	if a.DataReadOnly || a.BackupReadOnly {
		return errors.New("data and backup repositories require writable local filesystems")
	}
	if len(requireBitLocker) > 0 && requireBitLocker[0] && (!a.DataProtectionKnown || !a.BackupProtectionKnown || !a.DataProtected || !a.BackupProtected) {
		return errors.New("both storage volumes must be fully encrypted with active BitLocker protection when requireBitLocker is enabled")
	}
	return nil
}

type rotatingLog struct {
	mu       sync.Mutex
	path     string
	file     *os.File
	limit    int64
	retained int
}

func OpenRotatingLog(dataDir string, maxBytes int64, retained int) (io.WriteCloser, error) {
	if maxBytes < 1 || retained < 1 || retained > 20 {
		return nil, fmt.Errorf("invalid log rotation limits")
	}
	dir := filepath.Join(dataDir, "logs")
	if err := rejectSymlink(dir); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "service.log")
	if err := rejectSymlink(path); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return nil, err
	}
	return &rotatingLog{path: path, file: f, limit: maxBytes, retained: retained}, nil
}
func (l *rotatingLog) Write(b []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file == nil {
		return 0, os.ErrClosed
	}
	original := len(b)
	if int64(len(b)) > l.limit {
		b = b[:l.limit]
	}
	info, err := l.file.Stat()
	if err != nil {
		return 0, err
	}
	if info.Size()+int64(len(b)) > l.limit {
		if err = l.file.Close(); err != nil {
			return 0, err
		}
		l.file = nil
		oldest := fmt.Sprintf("%s.%d", l.path, l.retained)
		if err = rejectSymlink(oldest); err != nil {
			return 0, err
		}
		if err = os.Remove(oldest); err != nil && !os.IsNotExist(err) {
			return 0, err
		}
		for i := l.retained - 1; i >= 1; i-- {
			old, new := fmt.Sprintf("%s.%d", l.path, i), fmt.Sprintf("%s.%d", l.path, i+1)
			if rejectSymlink(old) != nil || rejectSymlink(new) != nil {
				return 0, fmt.Errorf("unsafe log rotation path")
			}
			if err = os.Rename(old, new); err != nil && !os.IsNotExist(err) {
				return 0, err
			}
		}
		if err = os.Rename(l.path, l.path+".1"); err != nil {
			return 0, err
		}
		l.file, err = os.OpenFile(l.path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return 0, err
		}
	}
	if _, err = l.file.Write(b); err != nil {
		return 0, err
	}
	return original, nil
}
func (l *rotatingLog) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file == nil {
		return nil
	}
	err := l.file.Close()
	l.file = nil
	return err
}
