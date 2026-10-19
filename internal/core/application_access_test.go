package core_test

import (
	"database/sql"
	"errors"
	"testing"
	"time"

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

func TestApplicationCloseAndOpenRequireIndependentAuthority(t *testing.T) {
	e, db := engine(t)
	editor := applicationActor(t, db, "settings.manage")
	reader := applicationActor(t, db, "settings.read")
	opener := applicationActor(t, db, "applications.vitals.open")
	remover := applicationActor(t, db, "settings.delete")
	both := applicationActor(t, db, "settings.delete", "applications.vitals.open")
	for _, a := range []core.Actor{reader, opener, remover} {
		if _, err := e.SetApplicationClosed(t.Context(), a, core.ID(), "vitals", 0, true); err == nil {
			t.Fatal("non-editor closed application")
		}
	}
	state, err := e.SetApplicationClosed(t.Context(), editor, "close", "vitals", 0, true)
	if err != nil || !state.Closed || state.Version != 1 {
		t.Fatalf("closed %+v %v", state, err)
	}
	for _, a := range []core.Actor{reader, editor, opener, remover} {
		if _, err = e.SetApplicationClosed(t.Context(), a, core.ID(), "vitals", 1, false); err == nil {
			t.Fatal("open requires both opening and delete")
		}
	}
	if _, err = e.SetApplicationClosed(t.Context(), both, "stale", "vitals", 0, false); err == nil {
		t.Fatal("stale version opened application")
	}
	state, err = e.SetApplicationClosed(t.Context(), both, "open", "vitals", 1, false)
	if err != nil || state.Closed || state.Version != 2 {
		t.Fatalf("opened %+v %v", state, err)
	}
}

func TestApplicationClosureBlocksFreshAndCachedMutation(t *testing.T) {
	e, db := engine(t)
	a := applicationActor(t, db, "settings.manage", "settings.create", "settings.delete", "applications.vitals.open")
	ctx := core.WithPermissionResolver(t.Context(), func(*sql.Tx) (core.PermissionRequirements, error) {
		return core.PermissionRequirements{"settings.manage"}, nil
	})
	ctx = core.WithApplicationScopes(ctx, func(*sql.Tx) ([]string, error) { return []string{"vitals"}, nil })
	calls := 0
	mutate := func(*sql.Tx) (any, error) { calls++; return "saved", nil }
	if _, err := e.Command(ctx, a, "save", "settings.update", "vitals", nil, mutate); err != nil {
		t.Fatal(err)
	}
	if _, err := e.SetApplicationClosed(t.Context(), a, "close", "vitals", 0, true); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"save", "new-save"} {
		_, err := e.Command(ctx, a, key, "settings.update", "vitals", nil, mutate)
		var typed *core.Error
		if !errors.As(err, &typed) || typed.Code != "application_closed" {
			t.Fatalf("got %v", err)
		}
	}
	if calls != 1 {
		t.Fatalf("mutation executed %d times", calls)
	}
	// A closed sibling application cannot block an unrelated application's write.
	ctx = core.WithApplicationScopes(ctx, func(*sql.Tx) ([]string, error) { return []string{"medications"}, nil })
	if _, err := e.Command(ctx, a, "other", "settings.update", "clinicalMasterData", nil, mutate); err != nil {
		t.Fatal(err)
	}
	// Reopening never revives a revoked permission, including a cached receipt.
	if _, err := e.SetApplicationClosed(t.Context(), a, "open", "vitals", 1, false); err != nil {
		t.Fatal(err)
	}
	db.Exec(`UPDATE users SET permissions='["settings.manage"]' WHERE id=?`, a.ID)
	if _, err := e.SetApplicationClosed(t.Context(), a, "open", "vitals", 1, false); err == nil {
		t.Fatal("revoked opening permission replayed")
	}
}

func TestApplicationClosureWaitsForOwnExternalWorkOnly(t *testing.T) {
	e, db := engine(t)
	a := applicationActor(t, db, "settings.manage", "backup.manage")
	ctx, release, err := e.BeginApplicationWork(t.Context(), "backups-local")
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if release != nil {
			release()
		}
	}()
	// Closing an unrelated application must remain independent.
	if _, err = e.SetApplicationClosed(t.Context(), a, "vitals-close", "vitals", 0, true); err != nil {
		t.Fatal(err)
	}
	started := make(chan struct{})
	closed := make(chan error, 1)
	go func() {
		close(started)
		_, err := e.SetApplicationClosed(t.Context(), a, "backup-close", "backups-local", 0, true)
		closed <- err
	}()
	<-started
	select {
	case err := <-closed:
		t.Fatalf("closure passed active effect: %v", err)
	case <-time.After(30 * time.Millisecond):
	}
	// Work already in flight can finish and write its receipt while close waits.
	if _, err = e.Command(ctx, core.Actor{ID: "system:backup", Portal: "system"}, "snapshot", "backup.snapshot", "clinic", nil, func(*sql.Tx) (any, error) { return true, nil }); err != nil {
		t.Fatal(err)
	}
	release()
	release = nil
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("closure did not finish")
	}
	if _, done, err := e.BeginApplicationWork(t.Context(), "backups-local"); err == nil {
		done()
		t.Fatal("new external work started after closure")
	}
}

func TestApplicationUpgradeNeverInfersDeleteOrOpenFromEditAlone(t *testing.T) {
	for _, edit := range []string{"patients.register", "results.capture", "stock.manage", "payments.record", "printing.manage", "growth.manage", "backup.manage", "attachments.upload", "records.print"} {
		got := core.UpgradeApplicationPermissions([]string{edit})
		if len(got) != 1 || got[0] != edit {
			t.Fatalf("edit-only %s acquired extra rights %v", edit, got)
		}
	}
	got := core.UpgradeApplicationPermissions([]string{"settings.delete"})
	a := core.Actor{Permissions: got}
	if !a.Can("applications.vitals.open") || a.Can("settings.manage") || a.Can("settings.create") {
		t.Fatalf("delete migration changed independent rights %v", got)
	}
}

func TestLegacyReceiptRetainsPotentialCompoundEffectsAfterStateChanged(t *testing.T) {
	e, db := engine(t)
	a := applicationActor(t, db, "appointments.delete", "payments.record")
	callback := func(*sql.Tx) (any, error) { return true, nil }
	if _, err := e.Command(t.Context(), a, "old-cancel", "appointment.cancel", "old-appointment", nil, callback); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM command_applications WHERE actor_id=? AND command_key='old-cancel'`, a.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.SetApplicationClosed(t.Context(), a, "close-payments", "payments", 0, true); err != nil {
		t.Fatal(err)
	}
	_, err := e.Command(t.Context(), a, "old-cancel", "appointment.cancel", "old-appointment", nil, func(*sql.Tx) (any, error) { t.Fatal("replayed callback"); return nil, nil })
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != "application_closed" {
		t.Fatalf("legacy compound receipt bypassed closure: %v", err)
	}
}

func TestLegacySharedSettingsReceiptIncludesOmittedSiblingDeletion(t *testing.T) {
	e, db := engine(t)
	a := applicationActor(t, db, "settings.manage", "settings.create", "settings.delete")
	ctx := core.WithPermissionResolver(t.Context(), func(*sql.Tx) (core.PermissionRequirements, error) {
		return core.PermissionRequirements{"settings.delete"}, nil
	})
	ctx = core.WithApplicationScopes(ctx, func(*sql.Tx) ([]string, error) { return []string{"diagnoses"}, nil })
	payload := map[string]any{"value": map[string]any{"medications": []any{}}}
	if _, err := e.Command(ctx, a, "legacy-remove", "settings.update", "clinicalMasterData", payload, func(*sql.Tx) (any, error) { return true, nil }); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM command_applications WHERE actor_id=? AND command_key='legacy-remove'`, a.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.SetApplicationClosed(t.Context(), a, "close-diagnoses", "diagnoses", 0, true); err != nil {
		t.Fatal(err)
	}
	_, err := e.Command(ctx, a, "legacy-remove", "settings.update", "clinicalMasterData", payload, func(*sql.Tx) (any, error) { t.Fatal("replayed callback"); return nil, nil })
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != "application_closed" {
		t.Fatalf("omitted sibling replay bypassed closure: %v", err)
	}
}
