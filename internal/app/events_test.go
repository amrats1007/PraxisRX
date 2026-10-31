package app

import (
	"context"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"path/filepath"
	"testing"
)

func testApp(t *testing.T) *App {
	t.Helper()
	root := t.TempDir()
	a, err := New(context.Background(), platform.Runtime{Development: true, DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backup"), Listen: "127.0.0.1:8080"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	// These fixtures deliberately exercise granular legacy authorization. Real
	// startup inheritance is verified without this reset in bootstrap tests.
	if _, err := a.Engine.DB.Exec("DELETE FROM system_role_grants; DELETE FROM system_roles"); err != nil {
		t.Fatal(err)
	}
	return a
}
func execFixture(t *testing.T, a *App, q string, args ...any) {
	t.Helper()
	if _, err := a.Engine.DB.Exec(q, args...); err != nil {
		t.Fatal(err)
	}
}
func TestGuardianNotificationsRespectRestrictionAncestryAndResultReview(t *testing.T) {
	a := testApp(t)
	ctx := context.Background()
	g := core.Actor{ID: "guardian", Portal: "guardian"}
	for _, u := range []string{"guardian", "doctor"} {
		execFixture(t, a, "INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES(?,?,?,?,?,?)", u, map[bool]string{true: "guardian", false: "staff"}[u == "guardian"], u, u, "unused", core.Now())
	}
	execFixture(t, a, "INSERT INTO patients(id,name,created_at) VALUES('child','child',?)", core.Now())
	execFixture(t, a, "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('binding','guardian','child','parent','doctor',?,'in person')", core.Now())
	for _, r := range []struct {
		id, kind, body, source string
		restricted             int
	}{{"source", "note", "{}", "", 1}, {"amendment", "note", "{}", "source", 0}, {"result", "test_result", `{"testOrderId":"order"}`, "", 0}, {"visible", "note", "{}", "", 0}} {
		execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,restricted,source_id,created_by,created_at) VALUES(?,'child',?,?,'saved',?,?, 'doctor',?)", r.id, r.kind, r.body, r.restricted, nullable(r.source), core.Now())
	}
	execFixture(t, a, "INSERT INTO test_orders(id,patient_id,name,category,created_at) VALUES('order','child','CBC','lab',?)", core.Now())
	if a.visibleEvent(ctx, g, "doctor", "record.update", "amendment") {
		t.Fatal("restricted source exposed through notification")
	}
	if a.visibleEvent(ctx, g, "doctor", "record.update", "result") {
		t.Fatal("unreviewed result exposed through notification")
	}
	if err := a.fileScope(ctx, a.Engine.DB, g, "child", "result", "", "", "doctor", false); err == nil {
		t.Fatal("unreviewed result attachment authorized")
	}
	execFixture(t, a, "UPDATE test_orders SET status='resulted',created_at=? WHERE id='order'", core.Now())
	if !a.visibleEvent(ctx, g, "doctor", "record.update", "result") {
		t.Fatal("reviewed result missing")
	}
	if !a.visibleEvent(ctx, g, "doctor", "record.update", "visible") {
		t.Fatal("signed record missing")
	}
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
	if !a.visibleEvent(ctx, g, "doctor", "binding.revoke", "binding") {
		t.Fatal("guardian did not receive access revocation metadata")
	}
	if a.visibleEvent(ctx, g, "doctor", "record.update", "visible") {
		t.Fatal("revocation failed")
	}
}
func TestNotificationScanDoesNotLoseBatchesOrHoldConnection(t *testing.T) {
	a := testApp(t)
	a.Engine.DB.SetMaxOpenConns(1)
	ctx := context.Background()
	for i := 0; i < 401; i++ {
		execFixture(t, a, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,'other','room.enter','visit',?)", fmt.Sprint(i), core.Now())
	}
	user := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"patients.read"}}
	total := 0
	var cursor int64
	for batch := 0; batch < 3; batch++ {
		events, last, err := a.eventList(ctx, user, cursor)
		if err != nil {
			t.Fatal(err)
		}
		if last <= cursor {
			t.Fatal("cursor did not advance")
		}
		cursor = last
		total += len(events)
	}
	if total != 401 || cursor != 401 {
		t.Fatalf("lost notifications: %d cursor=%d", total, cursor)
	}
}
