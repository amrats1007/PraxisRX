package platform

import (
	"archive/zip"
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// PortableRecoveryPackage reads only the bounded recovery envelope from a
// structurally valid portable export. The caller must authenticate the phrase;
// RestoreWithState authenticates the snapshot and every referenced object.
func PortableRecoveryPackage(path string) ([]byte, error) {
	if err := rejectSymlink(path); err != nil {
		return nil, err
	}
	archive, err := zip.OpenReader(path)
	if err != nil {
		return nil, err
	}
	defer archive.Close()
	parts, _, err := recoveryArchiveParts(archive.File)
	if err != nil {
		return nil, err
	}
	reader, err := parts["recovery.pkg"].Open()
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	pkg, err := io.ReadAll(io.LimitReader(reader, 4097))
	if err != nil || len(pkg) == 0 || len(pkg) > 4096 {
		return nil, ErrIntegrity
	}
	return pkg, nil
}

// Restore decrypts a portable export into an empty destination, then rewraps both keys for this host.
// Development must be explicitly requested; production always uses Windows machine DPAPI.
func Restore(ctx context.Context, archivePath, destination string, pkg []byte, passphrase string, development ...bool) (err error) {
	dev := len(development) > 0 && development[0]
	return RestoreWithState(ctx, archivePath, destination, "", pkg, passphrase, dev)
}

// RestoreWithState restores clinical data and blobs into destination and
// machine-wrapped keys into a separate fresh protected state directory.
// An omitted stateDir retains the portable archive's legacy restore layout.
func RestoreWithState(ctx context.Context, archivePath, destination, stateDir string, pkg []byte, passphrase string, development bool) (err error) {
	dev := development
	if !dev && !IsAdministrator() {
		return fmt.Errorf("production restore requires an OS-elevated administrator before plaintext staging")
	}
	dest, err := filepath.Abs(destination)
	if err != nil {
		return err
	}
	if dest == filepath.VolumeName(dest)+string(filepath.Separator) || rejectSymlink(dest) != nil {
		return fmt.Errorf("unsafe restore destination")
	}
	if err = emptyDestination(dest); err != nil {
		return err
	}
	state := dest
	if stateDir != "" {
		state, err = filepath.Abs(stateDir)
		if err != nil {
			return err
		}
		if state == filepath.VolumeName(state)+string(filepath.Separator) {
			return fmt.Errorf("unsafe restore state directory")
		}
		if err = validateSeparateStateDirectory(dest, "", state); err != nil {
			return err
		}
		if err = emptyDestination(state); err != nil {
			return err
		}
	}
	key, err := unlockRecovery(pkg, passphrase)
	if err != nil {
		return err
	}
	if err = rejectSymlink(archivePath); err != nil {
		return err
	}
	archive, err := zip.OpenReader(archivePath)
	if err != nil {
		return err
	}
	defer archive.Close()
	parts, id, err := recoveryArchiveParts(archive.File)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
		return err
	}
	u, e := uuid.NewV7()
	if e != nil {
		return e
	}
	stage := filepath.Join(filepath.Dir(dest), ".praxisrx-restore-"+u.String())
	if !within(filepath.Dir(dest), stage) || stage == dest || rejectSymlink(stage) != nil {
		return fmt.Errorf("unsafe restore staging")
	}
	if dev {
		err = os.Mkdir(stage, 0700)
	} else if stateDir == "" {
		err = secureRequiredProductionDirectory(stage)
	} else {
		err = secureProductionDirectory(stage)
	}
	if err != nil {
		return err
	}
	done := false
	stateStage := stage
	defer func() {
		if !done { // Delete only the verified, newly created staging directory.
			if within(filepath.Dir(dest), stage) && strings.HasPrefix(filepath.Base(stage), ".praxisrx-restore-") && rejectSymlink(stage) == nil {
				os.RemoveAll(stage)
			}
			if stateStage != stage && within(filepath.Dir(state), stateStage) && strings.HasPrefix(filepath.Base(stateStage), ".praxisrx-restore-") && rejectSymlink(stateStage) == nil {
				os.RemoveAll(stateStage)
			}
		}
	}()
	manifest, err := restoreArchiveData(ctx, parts, id, key, nil, filepath.Join(stage, "snapshot.zip"), stage, dev, nil)
	if err != nil {
		return err
	}
	if stateDir != "" {
		stateStage = filepath.Join(filepath.Dir(state), ".praxisrx-restore-state-"+u.String())
		if !within(filepath.Dir(state), stateStage) || stateStage == state || rejectSymlink(stateStage) != nil {
			return fmt.Errorf("unsafe restore state staging")
		}
		if dev {
			if err = os.MkdirAll(filepath.Dir(stateStage), 0700); err == nil {
				err = os.Mkdir(stateStage, 0700)
			}
		} else {
			err = secureRequiredProductionDirectory(stateStage)
		}
		if err != nil {
			return err
		}
	}
	if err = os.Mkdir(filepath.Join(stateStage, "keys"), 0700); err != nil {
		return err
	}
	for _, entry := range []struct {
		name string
		key  []byte
	}{{"runtime.key", manifest.RuntimeKey}, {"backup.key", key}} {
		wrapped, e := wrapKey(entry.key, dev)
		if e != nil {
			return e
		}
		if e = exclusiveFile(filepath.Join(stateStage, "keys", entry.name), wrapped); e != nil {
			return e
		}
	}
	if err = exclusiveFile(filepath.Join(stateStage, "keys", "recovery.pkg"), pkg); err != nil {
		return err
	}
	if err = exclusiveFile(filepath.Join(stateStage, "keys", "recovery.tag"), recoveryTag(key, pkg)); err != nil {
		return err
	}
	directories := []restoredDirectory{{stage: stage, destination: dest}}
	if stateDir != "" {
		directories = append(directories, restoredDirectory{stage: stateStage, destination: state})
	}
	if err = publishRestoredDirectories(directories); err != nil {
		return err
	}
	done = true
	return nil
}

type restoredDirectory struct {
	stage, destination string
}

// Preserve existing empty directories, including their ACLs, until every
// restored directory has been published. A failed publication rolls back
// earlier renames rather than removing the caller's original destination.
func publishRestoredDirectories(directories []restoredDirectory) (err error) {
	previous := make([]string, len(directories))
	published := make([]bool, len(directories))
	defer func() {
		if err != nil {
			for i := len(directories) - 1; i >= 0; i-- {
				d := directories[i]
				if published[i] {
					if e := publishDirectoryExclusive(d.destination, d.stage); e != nil {
						err = fmt.Errorf("restore publication failed and rollback could not move restored directory: %w", err)
						continue
					}
				}
				if previous[i] != "" {
					if e := publishDirectoryExclusive(previous[i], d.destination); e != nil {
						err = fmt.Errorf("restore publication failed and original empty directory remains at %s: %w", previous[i], err)
					}
				}
			}
			return
		}
		for _, path := range previous {
			if path != "" {
				os.Remove(path) // The original directory was verified empty and only renamed.
			}
		}
	}()
	for i, d := range directories {
		if err = emptyDestination(d.destination); err != nil {
			return err
		}
		if _, e := os.Stat(d.destination); e == nil {
			old := d.stage + ".previous"
			if _, e = os.Lstat(old); !os.IsNotExist(e) {
				return fmt.Errorf("restore rollback path already exists")
			}
			if err = publishDirectoryExclusive(d.destination, old); err != nil {
				return err
			}
			previous[i] = old
		} else if !os.IsNotExist(e) {
			return e
		}
		if err = publishDirectoryExclusive(d.stage, d.destination); err != nil {
			return err
		}
		published[i] = true
	}
	return nil
}
func emptyDestination(dest string) error {
	if err := rejectSymlink(dest); err != nil {
		return err
	}
	info, err := os.Stat(dest)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("restore destination must be an empty directory")
	}
	entries, err := os.ReadDir(dest)
	if err != nil {
		return err
	}
	if len(entries) > 0 {
		return fmt.Errorf("restore destination is not empty; existing data will not be overwritten")
	}
	return nil
}

// recoveryArchiveParts validates the shared portable export container.
func recoveryArchiveParts(files []*zip.File) (map[string]*zip.File, string, error) {
	parts := map[string]*zip.File{}
	var id string
	for _, f := range files {
		if f.FileInfo().IsDir() || parts[f.Name] != nil {
			return nil, "", fmt.Errorf("invalid archive entries")
		}
		switch {
		case f.Name == "recovery.pkg":
			if f.UncompressedSize64 > 4096 {
				return nil, "", ErrIntegrity
			}
		case strings.HasPrefix(f.Name, "snapshot-") && strings.HasSuffix(f.Name, ".enc"):
			candidate := strings.TrimSuffix(strings.TrimPrefix(f.Name, "snapshot-"), ".enc")
			if !validBlobKey(candidate) || id != "" {
				return nil, "", ErrIntegrity
			}
			id = candidate
		case strings.HasPrefix(f.Name, "objects/") && strings.HasSuffix(f.Name, ".blob"):
			hash := strings.TrimSuffix(strings.TrimPrefix(f.Name, "objects/"), ".blob")
			if !validHash(hash) || f.UncompressedSize64 > MaxBlobSize+64 {
				return nil, "", ErrIntegrity
			}
		default:
			return nil, "", fmt.Errorf("unexpected archive entry")
		}
		parts[f.Name] = f
	}
	if id == "" || parts["recovery.pkg"] == nil {
		return nil, "", fmt.Errorf("incomplete recovery archive")
	}
	return parts, id, nil
}

// restoreArchiveData authenticates and validates clinical data without writing keys.
// onCreate records exact ownership immediately after each staging object is created.
func restoreArchiveData(ctx context.Context, parts map[string]*zip.File, id string, key, expectedRuntimeKey []byte, snapshotZip, stage string, dev bool, onCreate func(string) error) (manifest backupManifest, err error) {
	encrypted, err := parts["snapshot-"+id+".enc"].Open()
	if err != nil {
		return manifest, err
	}
	out, err := os.OpenFile(snapshotZip, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		encrypted.Close()
		return manifest, err
	}
	if onCreate != nil {
		if err = onCreate(snapshotZip); err != nil {
			out.Close()
			encrypted.Close()
			return manifest, err
		}
	}
	err = decryptStream(out, contextReader{ctx, io.LimitReader(encrypted, 16<<30)}, key, "PraxisRX snapshot v1/"+id)
	encrypted.Close()
	if closeErr := out.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return manifest, err
	}
	snapshot, err := zip.OpenReader(snapshotZip)
	if err != nil {
		return manifest, err
	}
	var dbPart *zip.File
	manifestFound := false
	for _, f := range snapshot.File {
		switch f.Name {
		case "manifest.json":
			if manifestFound || f.UncompressedSize64 > 16<<20 {
				snapshot.Close()
				return manifest, ErrIntegrity
			}
			manifestFound = true
			r, e := f.Open()
			if e != nil {
				snapshot.Close()
				return manifest, e
			}
			e = json.NewDecoder(io.LimitReader(r, 16<<20)).Decode(&manifest)
			r.Close()
			if e != nil {
				snapshot.Close()
				return manifest, e
			}
		case "clinic.db":
			if dbPart != nil || f.UncompressedSize64 > 8<<30 {
				snapshot.Close()
				return manifest, ErrIntegrity
			}
			dbPart = f
		default:
			snapshot.Close()
			return manifest, ErrIntegrity
		}
	}
	if !manifestFound || manifest.Version != 1 || manifest.ID != id || len(manifest.RuntimeKey) != 32 || !validHash(manifest.DatabaseHash) || dbPart == nil {
		snapshot.Close()
		return manifest, ErrIntegrity
	}
	if expectedRuntimeKey != nil && subtle.ConstantTimeCompare(expectedRuntimeKey, manifest.RuntimeKey) != 1 {
		snapshot.Close()
		return manifest, ErrIntegrity
	}
	dbPath := filepath.Join(stage, "clinic.db")
	r, err := dbPart.Open()
	if err != nil {
		snapshot.Close()
		return manifest, err
	}
	dbOut, err := os.OpenFile(dbPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		r.Close()
		snapshot.Close()
		return manifest, err
	}
	if onCreate != nil {
		if err = onCreate(dbPath); err != nil {
			dbOut.Close()
			r.Close()
			snapshot.Close()
			return manifest, err
		}
	}
	_, err = io.Copy(dbOut, contextReader{ctx, r})
	r.Close()
	if closeErr := dbOut.Close(); err == nil {
		err = closeErr
	}
	snapshot.Close()
	if err != nil {
		return manifest, err
	}
	if hash, e := fileHash(dbPath); e != nil || hash != manifest.DatabaseHash {
		return manifest, ErrIntegrity
	}
	if err = os.Remove(snapshotZip); err != nil {
		return manifest, err
	}
	for _, sub := range []string{"blobs"} {
		if err = os.Mkdir(filepath.Join(stage, sub), 0700); err != nil {
			return manifest, err
		}
		if onCreate != nil {
			if err = onCreate(filepath.Join(stage, sub)); err != nil {
				return manifest, err
			}
		}
	}
	for blob, hash := range manifest.Objects {
		if ctx.Err() != nil {
			return manifest, ctx.Err()
		}
		if !validBlobKey(blob) || !validHash(hash) {
			return manifest, ErrIntegrity
		}
		part := parts["objects/"+hash+".blob"]
		if part == nil {
			return manifest, fmt.Errorf("referenced encrypted object missing")
		}
		in, e := part.Open()
		if e != nil {
			return manifest, e
		}
		target := filepath.Join(stage, "blobs", blob+".blob")
		out, e := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			in.Close()
			return manifest, e
		}
		if onCreate != nil {
			if e = onCreate(target); e != nil {
				out.Close()
				in.Close()
				return manifest, e
			}
		}
		_, e = io.Copy(out, contextReader{ctx, in})
		in.Close()
		if closeErr := out.Close(); e == nil {
			e = closeErr
		}
		if e != nil {
			return manifest, e
		}
		if actual, e := fileHash(target); e != nil || actual != hash {
			return manifest, ErrIntegrity
		}
		v := &Vault{dir: stage, stateDir: stage, key: manifest.RuntimeKey, development: dev}
		if _, e = v.Get(blob); e != nil {
			return manifest, e
		}
	}
	checkDB, err := sql.Open("sqlite", dbPath+"?mode=ro&immutable=1")
	if err != nil {
		return manifest, err
	}
	var integrity string
	err = checkDB.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&integrity)
	checkDB.Close()
	if err != nil || integrity != "ok" {
		return manifest, fmt.Errorf("restored database integrity failed")
	}
	return manifest, nil
}
