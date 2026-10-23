package app

import (
	"io"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func managedLockActor(t *testing.T, a *App, id string, levels map[string]int) fileClient {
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

func TestDataAccessHTTPClosesOneRecordAndRechecksCachedWrites(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	editor := managedLockActor(t, a, "data-editor", map[string]int{"clinical": 3})
	reader := managedLockActor(t, a, "data-reader", map[string]int{"clinical": 1})
	opener := managedLockActor(t, a, "data-opener", map[string]int{"clinical": 4})
	ids := []string{}
	for _, key := range []string{"record-one", "record-two"} {
		out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/records", key, `{"patientId":"child","kind":"treatment_plan","body":{"instructions":"Original"}}`)
		fileStatus(t, out, 200)
		ids = append(ids, fileData(t, out)["id"].(string))
	}
	update := `{"version":1,"body":{"instructions":"Corrected"}}`
	fileStatus(t, fileJSON(t, a, doctor, "PUT", "/api/v1/staff/records/"+ids[0], "cached-update", update), 200)
	lock := core.JSON(map[string]any{"applicationId": "clinical", "resourceType": "record", "resourceId": ids[0], "version": 0, "closed": true})
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/data-access", "reader-close", lock), 403)
	fileStatus(t, fileJSON(t, a, editor, "POST", "/api/v1/staff/data-access", "editor-close", lock), 200)
	fileStatus(t, fileJSON(t, a, doctor, "PUT", "/api/v1/staff/records/"+ids[0], "cached-update", update), 423)
	fileStatus(t, fileJSON(t, a, doctor, "PUT", "/api/v1/staff/records/"+ids[1], "neighbor-update", update), 200)
	get := "/api/v1/staff/data-access?applicationId=clinical&resourceType=record&resourceId=" + ids[0]
	out := fileJSON(t, a, reader, "GET", get, "", "")
	fileStatus(t, out, 200)
	if state := fileData(t, out); state["closed"] != true || state["canOpen"] != false || state["canClose"] != false {
		t.Fatal("reader acquired lock action", state)
	}
	unlock := core.JSON(map[string]any{"applicationId": "clinical", "resourceType": "record", "resourceId": ids[0], "version": 1, "closed": false})
	fileStatus(t, fileJSON(t, a, editor, "POST", "/api/v1/staff/data-access", "editor-open", unlock), 403)
	fileStatus(t, fileJSON(t, a, opener, "POST", "/api/v1/staff/data-access", "opener-open", unlock), 200)
	fileStatus(t, fileJSON(t, a, doctor, "PUT", "/api/v1/staff/records/"+ids[0], "cached-update", update), 200)
}

func TestDataAccessRejectsDifferentApplicationBeforeExposingResource(t *testing.T) {
	a, _, _ := fileFixture(t)
	reader := managedLockActor(t, a, "data-reader", map[string]int{"clinical": 1})
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/data-access?applicationId=team&resourceType=user&resourceId=doctor", "", ""), 403)
}

func TestBackupScopedAccessIsCheckedBeforeCreatingArchives(t *testing.T) {
	a, _, _ := fileFixture(t)
	cloud := managedLockActor(t, a, "cloud-only", map[string]int{"backups-cloud": 3})
	fileStatus(t, fileJSON(t, a, cloud, "POST", "/api/v1/staff/backups", "wrong-backup-scope", `{}`), 403)
	fileStatus(t, fileJSON(t, a, cloud, "POST", "/api/v1/staff/backups/export", "wrong-export-scope", `{}`), 403)
}

func TestManagedDedicatedBackupExporterCanDownloadWithoutOtherBackupApps(t *testing.T) {
	a, _, _ := fileFixture(t)
	if _, err := a.Backup.InitializeRecovery("synthetic managed export recovery phrase"); err != nil {
		t.Fatal(err)
	}
	exporter := managedLockActor(t, a, "dedicated-exporter", map[string]int{"backup-export": 1})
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
