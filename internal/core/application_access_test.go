package core_test

import (
	"database/sql"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func applicationActor(t *testing.T, db *sql.DB, permissions ...string) core.Actor {
	t.Helper()
	a := core.Actor{ID: core.ID(), Portal: "staff", Permissions: permissions}
	_, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES(?,'staff',?,'Staff','hash',?,'now')`, a.ID, a.ID, core.JSON(permissions))
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func TestApplicationUpgradeNeverInfersDeleteOrOpenFromEditAlone(t *testing.T) {
	for _, edit := range []string{"patients.register", "results.capture", "payments.record", "printing.manage", "growth.manage", "backup.manage", "attachments.upload", "records.print"} {
		got := core.UpgradeApplicationPermissions([]string{edit})
		if len(got) != 1 || got[0] != edit {
			t.Fatalf("edit-only %s acquired extra rights %v", edit, got)
		}
	}
	got := core.UpgradeApplicationPermissions([]string{"settings.delete"})
	a := core.Actor{Permissions: got}
	if a.Can("applications.vitals.open") || a.Can("settings.manage") || a.Can("settings.create") {
		t.Fatalf("delete migration changed independent rights %v", got)
	}
}
