package app

import (
	"io"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func managedBackupActor(t *testing.T, a *App, id string, levels map[string]int) fileClient {
	t.Helper()
	c := fileActor(t, a, id, "staff", []string{"clinical.read", "clinical.create", "clinical.write"})
	tx, err := a.Engine.DB.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if err = core.SaveAccountApplicationAccess(t.Context(), tx, id, "", levels, 0); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return c
}

func TestBackupScopedAccessIsCheckedBeforeCreatingArchives(t *testing.T) {
	a, _, _ := fileFixture(t)
	cloud := managedBackupActor(t, a, "cloud-only", map[string]int{"backups-cloud": 3})
	fileStatus(t, fileJSON(t, a, cloud, "POST", "/api/v1/staff/backups", "wrong-backup-scope", `{}`), 403)
	fileStatus(t, fileJSON(t, a, cloud, "POST", "/api/v1/staff/backups/export", "wrong-export-scope", `{}`), 403)
}

func TestManagedDedicatedBackupExporterCanDownloadWithoutOtherBackupApps(t *testing.T) {
	a, _, _ := fileFixture(t)
	if _, err := a.Backup.InitializeRecovery("synthetic managed export recovery phrase"); err != nil {
		t.Fatal(err)
	}
	exporter := managedBackupActor(t, a, "dedicated-exporter", map[string]int{"backup-export": 1})
	actor := core.Actor{ID: "dedicated-exporter", Portal: "staff"}
	if err := core.ApplyApplicationAccess(t.Context(), a.Engine.DB, &actor); err != nil {
		t.Fatal(err)
	}
	if err := a.Backup.Export(core.WithActor(t.Context(), actor), io.Discard); err != nil {
		t.Fatal("underlying dedicated export", err)
	}
	out := fileJSON(t, a, exporter, "POST", "/api/v1/staff/backups/export", "managed-export", `{}`)
	fileStatus(t, out, 200)
	if out.Header().Get("Content-Type") != "application/zip" {
		t.Fatal("exporter did not receive an archive")
	}
}
