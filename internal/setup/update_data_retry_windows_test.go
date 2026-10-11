//go:build windows

package setup

import (
	"context"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
	"os"
	"path/filepath"
	"testing"
)

func TestUpdateNativeDataRetryRejectsMissingRecordedBlobBeforePublication(t *testing.T) {
	ctx := context.Background()
	base := t.TempDir()
	data := filepath.Join(base, "data")
	restore := filepath.Join(base, "restored")
	os.Mkdir(data, 0700)
	os.Mkdir(restore, 0700)
	os.Mkdir(filepath.Join(restore, "blobs"), 0700)
	db, e := store.Open(ctx, filepath.Join(restore, "clinic.db"))
	if e != nil {
		t.Fatal(e)
	}
	db.Close()
	os.WriteFile(filepath.Join(restore, ".instance.lock"), nil, 0600)
	blob := filepath.Join(restore, "blobs", "12345678-1234-4234-8234-123456789abc.blob")
	os.WriteFile(blob, []byte("authenticated encrypted blob"), 0600)
	archive := filepath.Join(base, "pre-update.zip")
	os.WriteFile(archive, []byte("previously verified archive"), 0600)
	m := updateManifest{Plan: Plan{Runtime: Runtime{DataDir: data, StateDir: data}}, RestoreDir: restore, FailedDataDir: data + ".failed", BackupArchive: archive, ArchiveSHA256: updateHash([]byte("previously verified archive")), Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{"export-checkpoint": true, "data:restored": true}}
	n := &nativeUpdate{saveFixture: func(context.Context, *updateManifest) error { return nil }}
	defer n.Close()
	n.capture(ctx, &m, data, true)
	n.capture(ctx, &m, archive, false)
	setNewUpdateDirectoryCreation(restore, m.Objects[data])
	tree, e := pinUpdateTree(restore)
	if e != nil {
		t.Fatal(e)
	}
	for _, o := range tree.nodes {
		m.Objects[o.entry.Path] = o.entry
		m.Hashes[o.entry.Path] = tree.hashes[o.entry.Path]
	}
	tree.Close()
	if e = os.Remove(blob); e != nil {
		t.Fatal(e)
	}
	if e = n.rollbackData(ctx, &m); e == nil {
		t.Fatal("missing recorded blob was published as a complete restored checkpoint")
	}
	if _, e = os.Stat(data); e != nil {
		t.Fatal("live data moved before exact restored inventory check", e)
	}
	if _, e = os.Stat(m.FailedDataDir); !os.IsNotExist(e) {
		t.Fatal("failed-data rename occurred before restored inventory check")
	}
}
