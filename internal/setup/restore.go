package setup

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"

	"github.com/misktech/praxisrx/internal/platform"
)

var (
	ErrRestoreInput    = errors.New("restore requires a portable export and its original recovery phrase")
	ErrRestoreArchive  = errors.New("restore archive or original recovery phrase could not be verified")
	ErrRestoreIdentity = errors.New("restore source differs from the retained restoration attempt")
	ErrRestorePending  = errors.New("restore publication was interrupted; retained data requires local review before continuing")
)

// RestoreRequest is transient operator input, never a persisted configuration.
type RestoreRequest struct {
	Archive    string `json:"archive"`
	Passphrase string `json:"-"`
}

type restoreState struct {
	ArchiveSHA256 string `json:"archiveSHA256"`
	Started       bool   `json:"started"`
	Complete      bool   `json:"complete"`
}

func InstallFromBackup(ctx context.Context, p Plan, payload []byte, input RestoreRequest, fx Effects, progress func(string)) (Result, error) {
	return install(ctx, p, payload, input.Passphrase, &input, fx, progress)
}

// PendingRestore requests the archive and phrase only before data publication.
// Completed publication resumes the host setup without replaying any old data.
func PendingRestore(p Plan) (bool, error) {
	if err := verifyJournalAuthority(p.JournalFile); err != nil {
		return false, err
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		return false, err
	}
	if j.Restore != nil && j.Restore.Started && !j.Restore.Complete {
		return false, ErrRestorePending
	}
	return j.Restore != nil && !j.Restore.Complete, nil
}

func restoreArchiveHash(ctx context.Context, path string) (string, error) {
	if err := RejectReparse(path); err != nil {
		return "", err
	}
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", ErrRestoreArchive
	}
	hash := sha256.New()
	buffer := make([]byte, 128<<10)
	for {
		if err = ctx.Err(); err != nil {
			return "", err
		}
		n, e := f.Read(buffer)
		if n > 0 {
			hash.Write(buffer[:n])
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			return "", e
		}
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

func checkRestoreInput(ctx context.Context, input *RestoreRequest) (string, []byte, error) {
	if input == nil || input.Archive == "" || ValidatePassphrase(input.Passphrase, input.Passphrase) != nil {
		return "", nil, ErrRestoreInput
	}
	pkg, err := platform.PortableRecoveryPackage(input.Archive)
	if err != nil {
		return "", nil, ErrRestoreArchive
	}
	if err = platform.ValidateRecoveryPassphrase(pkg, input.Passphrase); err != nil {
		return "", nil, ErrRestoreArchive
	}
	hash, err := restoreArchiveHash(ctx, input.Archive)
	if err != nil {
		return "", nil, ErrRestoreArchive
	}
	return hash, pkg, nil
}

type restoreInputReader struct {
	context.Context
	io.Reader
}

func (r restoreInputReader) Read(b []byte) (int, error) {
	if err := r.Context.Err(); err != nil {
		return 0, err
	}
	return r.Reader.Read(b)
}

// Copy the encrypted input into administrator-owned config before invoking a
// child process. A hash before/after reads of an external pathname cannot prove
// which bytes the child consumed if the external file is concurrently replaced.
func stageRestoreSource(ctx context.Context, p Plan, input string, expected string, fx Effects) (string, error) {
	path := filepath.Join(p.ConfigDir, "restore-source.zip")
	check := func(target string) error { return fx.CheckPublicationPath(ctx, p, target) }
	if err := check(path); err != nil {
		return "", err
	}
	if _, err := os.Lstat(path); err == nil {
		hash, e := restoreArchiveHash(ctx, path)
		if e != nil || hash != expected {
			return "", ErrRestoreIdentity
		}
		return path, nil
	} else if !os.IsNotExist(err) {
		return "", err
	}
	if err := RejectReparse(input); err != nil {
		return "", err
	}
	source, err := os.Open(input)
	if err != nil {
		return "", err
	}
	defer source.Close()
	info, err := source.Stat()
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", ErrRestoreArchive
	}
	file, err := os.CreateTemp(p.ConfigDir, ".setup-*.pending")
	if err != nil {
		return "", err
	}
	stage := file.Name()
	defer os.Remove(stage)
	hash := sha256.New()
	_, err = io.CopyBuffer(io.MultiWriter(file, hash), restoreInputReader{ctx, source}, make([]byte, 128<<10))
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		return "", err
	}
	if hex.EncodeToString(hash.Sum(nil)) != expected {
		return "", ErrRestoreIdentity
	}
	if err = publishStage(stage, path, false, check); err != nil {
		return "", err
	}
	return path, nil
}

func removeRestoreSource(ctx context.Context, p Plan, expected string, fx Effects) error {
	path := filepath.Join(p.ConfigDir, "restore-source.zip")
	if err := fx.CheckPublicationPath(ctx, p, path); err != nil {
		return err
	}
	if _, err := os.Lstat(path); os.IsNotExist(err) {
		return nil
	} else if err != nil {
		return err
	}
	hash, err := restoreArchiveHash(ctx, path)
	if err != nil {
		return err
	}
	if hash != expected {
		return ErrRestoreIdentity
	}
	return os.Remove(path)
}
