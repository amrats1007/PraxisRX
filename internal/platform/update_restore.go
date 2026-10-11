package platform

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/hmac"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// VerifyLocalUpdateArchive validates a checkpoint using the original host's
// protected keys. The caller owns the transaction/instance lock and authenticates
// originalStateDir before calling. No recovery phrase or replacement key is used.
func VerifyLocalUpdateArchive(ctx context.Context, archivePath, originalStateDir string, development bool) error {
	return localUpdateArchive(ctx, archivePath, "", originalStateDir, development, nil)
}

// RestoreLocalUpdateArchive publishes database and encrypted blobs only into an
// empty destination. Original state, recovery authority and TLS bytes are retained.
// Before publishing this directory as live data, the coordinator must verify its
// original data authority and service-account access under the instance lock.
func RestoreLocalUpdateArchive(ctx context.Context, archivePath, destination, originalStateDir string, development bool) error {
	return RestoreLocalUpdateArchiveWithPublisher(ctx, archivePath, destination, originalStateDir, development, nil)
}

// RestoreLocalUpdateArchiveWithPublisher transfers fully authenticated, flushed
// data staging to a transaction coordinator instead of publishing by pathname.
// A nonnil publisher owns the stage as soon as it is invoked: it must persist
// exact stage/destination identities and perform exclusive native publication.
// It must bind its retained read-only handles to VerifyAgainst before metadata
// assembly, receipt persistence or publication; path-only adoption is unsafe.
// It may assemble original legacy state and metadata without rewriting clinical
// bytes. On publisher error or cancellation the data stage is retained for its
// durable resume; the coordinator owns cleanup. Private snapshot scratch is
// still cleaned. A nil publisher preserves RestoreLocalUpdateArchive semantics.
func RestoreLocalUpdateArchiveWithPublisher(ctx context.Context, archivePath, destination, originalStateDir string, development bool, publish func(LocalUpdatePublication) error) error {
	if destination == "" {
		return fmt.Errorf("local restore destination required")
	}
	return localUpdateArchive(ctx, archivePath, destination, originalStateDir, development, publish)
}

func localUpdateArchive(ctx context.Context, archivePath, destination, originalStateDir string, development bool, publish func(LocalUpdatePublication) error) (err error) {
	if err = ctx.Err(); err != nil {
		return err
	}
	if !development && !IsAdministrator() {
		return fmt.Errorf("production local checkpoint requires an OS-elevated administrator before plaintext staging")
	}
	state, err := localUpdatePath(originalStateDir)
	if err != nil {
		return err
	}
	info, err := os.Stat(state)
	if err != nil || !info.IsDir() {
		return fmt.Errorf("original protected state directory unavailable")
	}
	var dest string
	if destination != "" {
		dest, err = localUpdatePath(destination)
		if err != nil {
			return err
		}
		if within(state, dest) || within(dest, state) {
			return fmt.Errorf("restored data must be separate from original state")
		}
		if err = emptyDestination(dest); err != nil {
			return err
		}
	}
	key, err := localUpdateOriginalKey(ctx, state, "backup.key", development)
	if err != nil {
		return err
	}
	defer clearLocalUpdateKey(key)
	runtimeKey, err := localUpdateOriginalKey(ctx, state, "runtime.key", development)
	if err != nil {
		return err
	}
	defer clearLocalUpdateKey(runtimeKey)
	pkg, err := readLocalUpdateOriginal(ctx, filepath.Join(state, "keys", "recovery.pkg"), 4096)
	if err != nil || len(pkg) == 0 {
		return ErrIntegrity
	}
	tag, err := readLocalUpdateOriginal(ctx, filepath.Join(state, "keys", "recovery.tag"), 32)
	if err != nil || !hmac.Equal(tag, recoveryTag(key, pkg)) {
		return ErrIntegrity
	}
	path, err := localUpdatePath(archivePath)
	if err != nil {
		return err
	}
	archiveFile, err := os.Open(path)
	if err != nil {
		return err
	}
	defer archiveFile.Close()
	archiveInfo, err := archiveFile.Stat()
	if err != nil || !archiveInfo.Mode().IsRegular() {
		return fmt.Errorf("checkpoint must be a regular local archive")
	}
	z, err := zip.NewReader(archiveFile, archiveInfo.Size())
	if err != nil {
		return err
	}
	// Keep archive inspection bound to the already-open file.
	parts, id, err := recoveryArchiveParts(z.File)
	if err != nil {
		return err
	}
	packagePart, err := parts["recovery.pkg"].Open()
	if err != nil {
		return err
	}
	archivedPackage, readErr := io.ReadAll(contextReader{ctx, io.LimitReader(packagePart, 4097)})
	closeErr := packagePart.Close()
	if readErr != nil {
		return readErr
	}
	if closeErr != nil {
		return closeErr
	}
	if !bytes.Equal(archivedPackage, pkg) {
		return ErrIntegrity
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	// The decrypted snapshot always stays inside original protected state.
	checkpoint, err := newLocalUpdateStage(state, development, true)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, checkpoint.cleanup()) }()
	data := checkpoint
	transferred := false
	if dest != "" {
		// Same-volume staging is necessary even if state/data volumes differ.
		data, err = newLocalUpdateStage(filepath.Dir(dest), development, false)
		if err != nil {
			return err
		}
		defer func() {
			if !transferred {
				err = errors.Join(err, data.cleanup())
			}
		}()
	}
	record := func(path string) error {
		if within(checkpoint.path, path) {
			return checkpoint.capture(path)
		}
		return data.capture(path)
	}
	manifest, err := restoreArchiveData(ctx, parts, id, key, runtimeKey, filepath.Join(checkpoint.path, "snapshot.zip"), data.path, development, record)
	defer clearLocalUpdateKey(manifest.RuntimeKey)
	if err != nil {
		if canceled := ctx.Err(); canceled != nil {
			return canceled
		}
		return err
	}
	// An export includes exactly the manifest's object set, with shared hashes
	// stored once. Extra unauthenticated objects do not become a valid checkpoint.
	hashes := map[string]bool{}
	for _, hash := range manifest.Objects {
		hashes[hash] = true
	}
	for name := range parts {
		if strings.HasPrefix(name, "objects/") && !hashes[strings.TrimSuffix(strings.TrimPrefix(name, "objects/"), ".blob")] {
			return ErrIntegrity
		}
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	if dest == "" {
		return nil
	}
	// Flush staged data before the exclusive publication boundary.
	if err = data.syncFiles(); err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	if err = data.verify(); err != nil {
		return err
	}
	if publish != nil {
		// A successful native receipt write may precede an error; never revoke
		// the coordinator's durable ownership by deleting its staged objects.
		transferred = true
		return publish(newLocalUpdatePublication(data, manifest))
	}
	return publishRestoredDirectories([]restoredDirectory{{stage: data.path, destination: dest}})
}

// LocalUpdatePublication is sealed evidence for the helper-created authenticated
// data stage. Expected hashes come from the authenticated snapshot manifest,
// never from pathname bytes observed after the handoff.
type LocalUpdatePublication struct {
	path   string
	owned  map[string]os.FileInfo
	hashes map[string]string
}

// LocalUpdatePublicationEntry is a coordinator snapshot gathered while all
// stage objects remain in native read-only custody. Info must come from Stat on
// the pinned open handle; SHA256 must be calculated through that same handle.
type LocalUpdatePublicationEntry struct {
	Path   string
	Info   os.FileInfo
	SHA256 string
}

func (p LocalUpdatePublication) Path() string { return p.path }

func newLocalUpdatePublication(stage *localUpdateStage, manifest backupManifest) LocalUpdatePublication {
	proof := LocalUpdatePublication{path: stage.path, owned: make(map[string]os.FileInfo, len(stage.owned)), hashes: map[string]string{filepath.Join(stage.path, "clinic.db"): manifest.DatabaseHash}}
	for path, info := range stage.owned {
		proof.owned[path] = info
	}
	for blob, hash := range manifest.Objects {
		proof.hashes[filepath.Join(stage.path, "blobs", blob+".blob")] = hash
	}
	return proof
}

// VerifyAgainst binds an exact coordinator-pinned inventory to the original
// helper-created identities and authenticated hashes. The coordinator must keep
// custody after this check and bridge it through its own metadata assembly.
func (p LocalUpdatePublication) VerifyAgainst(entries []LocalUpdatePublicationEntry) error {
	if p.path == "" || p.owned[p.path] == nil || len(entries) != len(p.owned) {
		return fmt.Errorf("authenticated publication inventory differs")
	}
	seen := make(map[string]bool, len(entries))
	for _, entry := range entries {
		original := p.owned[entry.Path]
		if original == nil || entry.Info == nil || seen[entry.Path] || !os.SameFile(original, entry.Info) || original.IsDir() != entry.Info.IsDir() || !entry.Info.IsDir() && !entry.Info.Mode().IsRegular() {
			return fmt.Errorf("authenticated publication object identity differs")
		}
		seen[entry.Path] = true
		if !entry.Info.IsDir() {
			hash, ok := p.hashes[entry.Path]
			if !ok || !validHash(hash) || entry.SHA256 != hash {
				return fmt.Errorf("authenticated publication bytes differ")
			}
		}
	}
	return nil
}

func clearLocalUpdateKey(key []byte) { clear(key) }

func localUpdatePath(path string) (string, error) {
	if path == "" {
		return "", fmt.Errorf("local update path required")
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	if abs == filepath.VolumeName(abs)+string(filepath.Separator) || strings.HasPrefix(abs, `\\`) {
		return "", fmt.Errorf("local update requires a safe local path")
	}
	if err = rejectLocalUpdateRedirect(abs); err != nil {
		return "", err
	}
	return abs, nil
}

func localUpdateOriginalKey(ctx context.Context, state, name string, development bool) ([]byte, error) {
	raw, err := readLocalUpdateOriginal(ctx, filepath.Join(state, "keys", name), 64<<10)
	if err != nil {
		return nil, err
	}
	key, err := unwrapKey(raw, development)
	if err != nil || len(key) != 32 {
		clearLocalUpdateKey(key)
		return nil, fmt.Errorf("original %s unavailable", name)
	}
	return key, nil
}

func readLocalUpdateOriginal(ctx context.Context, path string, limit int64) ([]byte, error) {
	if err := rejectLocalUpdateRedirect(path); err != nil {
		return nil, err
	}
	before, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !before.Mode().IsRegular() || before.Size() > limit {
		return nil, ErrIntegrity
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil || !os.SameFile(before, opened) {
		return nil, ErrIntegrity
	}
	raw, err := io.ReadAll(contextReader{ctx, io.LimitReader(file, limit+1)})
	if err != nil {
		return nil, err
	}
	after, err := os.Lstat(path)
	if err != nil || !os.SameFile(opened, after) || int64(len(raw)) > limit {
		return nil, ErrIntegrity
	}
	return raw, nil
}

// localUpdateStage records only objects this operation created. Cleanup checks
// the entire inventory first, then removes exact identities without recursion.
// A replaced root or unknown child leaves all surviving objects for inspection.
type localUpdateStage struct {
	path  string
	owned map[string]os.FileInfo
}

func newLocalUpdateStage(parent string, development, required bool) (_ *localUpdateStage, err error) {
	if err = rejectLocalUpdateRedirect(parent); err != nil {
		return nil, err
	}
	path, err := os.MkdirTemp(parent, ".praxisrx-update-")
	if err != nil {
		return nil, err
	}
	stage := &localUpdateStage{path: path, owned: map[string]os.FileInfo{}}
	if err = stage.capture(path); err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, stage.cleanup())
		}
	}()
	if !development {
		if required {
			err = secureRequiredProductionDirectory(path)
		} else {
			err = secureProductionDirectory(path)
		}
		if err != nil {
			return nil, err
		}
	}
	return stage, nil
}

func (s *localUpdateStage) capture(path string) error {
	if !within(s.path, path) {
		return fmt.Errorf("checkpoint object outside owned stage")
	}
	if err := rejectLocalUpdateRedirect(path); err != nil {
		return err
	}
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.IsDir() && !info.Mode().IsRegular() {
		return fmt.Errorf("invalid checkpoint staging object")
	}
	// Windows Lstat IDs are lazy. Stat through the open handle captures the
	// identity now, before an attacker can replace the name used by SameFile.
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	opened, statErr := file.Stat()
	closeErr := file.Close()
	if statErr != nil {
		return statErr
	}
	if closeErr != nil {
		return closeErr
	}
	if !os.SameFile(info, opened) {
		return fmt.Errorf("checkpoint creation identity changed")
	}
	s.owned[path] = opened
	return nil
}

func (s *localUpdateStage) verify() error {
	if err := rejectLocalUpdateRedirect(s.path); err != nil {
		return err
	}
	root, err := os.Lstat(s.path)
	if err != nil {
		return err
	}
	if !os.SameFile(root, s.owned[s.path]) {
		return fmt.Errorf("checkpoint staging identity changed")
	}
	return filepath.WalkDir(s.path, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		expected := s.owned[path]
		if expected == nil {
			return fmt.Errorf("unknown checkpoint staging object retained")
		}
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if !os.SameFile(info, expected) || info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
			return fmt.Errorf("checkpoint staging object identity changed")
		}
		return nil
	})
}

func (s *localUpdateStage) syncFiles() error {
	if err := s.verify(); err != nil {
		return err
	}
	for path, info := range s.owned {
		if info.IsDir() {
			continue
		}
		if _, err := os.Lstat(path); os.IsNotExist(err) {
			continue
		}
		file, err := os.OpenFile(path, os.O_RDWR, 0)
		if err != nil {
			return err
		}
		err = file.Sync()
		closeErr := file.Close()
		if err != nil {
			return err
		}
		if closeErr != nil {
			return closeErr
		}
	}
	return nil
}

func (s *localUpdateStage) cleanup() error {
	if _, err := os.Lstat(s.path); os.IsNotExist(err) {
		return nil
	}
	if err := s.verify(); err != nil {
		return err
	}
	paths := make([]string, 0, len(s.owned))
	for path := range s.owned {
		paths = append(paths, path)
	}
	sort.Slice(paths, func(i, j int) bool { return len(paths[i]) > len(paths[j]) })
	for _, path := range paths {
		info, err := os.Lstat(path)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		if err = rejectLocalUpdateRedirect(path); err != nil {
			return err
		}
		if !os.SameFile(info, s.owned[path]) {
			return fmt.Errorf("checkpoint cleanup object identity changed")
		}
		if err = os.Remove(path); err != nil {
			return err
		}
	}
	return nil
}

// Go 1.23+ reports Windows junctions as ModeIrregular, not ModeSymlink.
// Check every existing ancestor so opening a normal leaf cannot follow a redirect.
func rejectLocalUpdateRedirect(path string) error {
	abs, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	for current := abs; ; current = filepath.Dir(current) {
		info, err := os.Lstat(current)
		if err != nil && !os.IsNotExist(err) {
			return err
		}
		if err == nil && info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
			return fmt.Errorf("local checkpoint redirect path is not permitted")
		}
		if filepath.Dir(current) == current {
			return nil
		}
	}
}
