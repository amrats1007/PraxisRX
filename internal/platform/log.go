package platform

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type DiskIdentity struct {
	Number  uint32
	Serial  string
	BusType uint32
}
type StorageAssessment struct {
	Edition                          string
	Build                            uint32
	DataProtected, BackupProtected   bool
	DataDisk, BackupDisk             DiskIdentity
	DataFileSystem, BackupFileSystem string
}

func (a StorageAssessment) Validate() error {
	return a.validateAt(time.Now())
}

func (a StorageAssessment) validateAt(now time.Time) error {
	// Offline servicing policy, verified against Microsoft's release table on
	// 2026-10-06. Unknown releases fail closed until this allowlist is updated.
	endDates := map[uint32]string{26100: "2026-10-14", 26200: "2027-10-13", 26300: "2028-10-11", 28000: "2028-03-15"}
	end, known := endDates[a.Build]
	expires, _ := time.Parse("2006-01-02", end)
	if a.Edition != "Professional" && a.Edition != "ProfessionalN" || !known || !now.UTC().Before(expires) {
		return errors.New("production requires supported Windows 11 Pro")
	}
	if !a.DataProtected || !a.BackupProtected {
		return errors.New("both storage devices must be fully encrypted with active BitLocker protection")
	}
	if !strings.EqualFold(a.DataFileSystem, "NTFS") || !strings.EqualFold(a.BackupFileSystem, "NTFS") {
		return errors.New("data and backup repositories require local NTFS for SQLite WAL and protected ACLs")
	}
	if a.DataDisk.Number == a.BackupDisk.Number || a.DataDisk.Serial == "" || a.BackupDisk.Serial == "" || strings.EqualFold(strings.TrimSpace(a.DataDisk.Serial), strings.TrimSpace(a.BackupDisk.Serial)) {
		return errors.New("data and backup repositories require verifiably distinct physical devices")
	}
	for _, d := range []DiskIdentity{a.DataDisk, a.BackupDisk} {
		switch d.BusType {
		case 1, 2, 3, 6, 7, 10, 11, 12, 13, 17, 18:
		default:
			return errors.New("virtual, RAID, Storage Spaces, or unidentified disks cannot prove physical independence")
		}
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
