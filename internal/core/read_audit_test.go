package core_test

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
	"time"
)

func TestDisclosureAuditRechecksAuthorityAndFailsClosed(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('reader','staff','reader','Reader','hash','["reports.read"]','now')`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "reader", Portal: "staff", Permissions: []string{"reports.read"}}
	if err := e.AuditAccess(t.Context(), a, core.PermissionRequirements{"reports.read"}, nil, "data.export", "report:queue"); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := db.QueryRow("SELECT COUNT(*) FROM audit WHERE action='data.export'").Scan(&count); err != nil || count != 1 {
		t.Fatalf("disclosure missing: count=%d err=%v", count, err)
	}
	if _, err := db.Exec(`UPDATE users SET permissions='[]' WHERE id='reader'`); err != nil {
		t.Fatal(err)
	}
	if err := e.AuditAccess(t.Context(), a, core.PermissionRequirements{"reports.read"}, nil, "data.export", "report:queue"); err == nil {
		t.Fatal("revoked reader disclosed export")
	}
	if _, err := db.Exec(`UPDATE users SET permissions='["reports.read"]' WHERE id='reader'; CREATE TRIGGER fail_read_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT,'audit unavailable'); END`); err != nil {
		t.Fatal(err)
	}
	if err := e.AuditAccess(t.Context(), a, core.PermissionRequirements{"reports.read"}, nil, "data.export", "report:queue"); err == nil {
		t.Fatal("disclosure allowed without durable audit")
	}
	for _, table := range []string{"commands", "outbox"} {
		if err := db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 0 {
			t.Fatalf("read audit polluted %s: %d %v", table, count, err)
		}
	}
}

func TestRepeatedReadsAreRecordedOncePerWindow(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('reader','staff','reader','Reader','hash','["patients.read"]','now'),('other','staff','other','Other','hash','["patients.read"]','now')`); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 12, 10, 0, 0, 0, time.UTC)
	e.Now = func() time.Time { return now }
	reader := core.Actor{ID: "reader", Portal: "staff", Permissions: []string{"patients.read"}}
	other := core.Actor{ID: "other", Portal: "staff", Permissions: []string{"patients.read"}}
	read := func(a core.Actor, action, resource string) {
		t.Helper()
		if err := e.AuditAccess(t.Context(), a, core.PermissionRequirements{"patients.read"}, nil, action, resource); err != nil {
			t.Fatal(err)
		}
	}
	count := func(where string) int {
		t.Helper()
		var n int
		if err := db.QueryRow("SELECT COUNT(*) FROM audit WHERE " + where).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	read(reader, "data.read", "staff:patients:p1")
	now = now.Add(core.ReadAuditWindow - time.Second)
	read(reader, "data.read", "staff:patients:p1")
	if n := count("actor_id='reader' AND resource='staff:patients:p1'"); n != 1 {
		t.Fatalf("repeat within window recorded %d rows", n)
	}
	read(reader, "data.read", "staff:patients:p2")
	read(other, "data.read", "staff:patients:p1")
	read(reader, "data.download", "staff:patients:p1")
	read(reader, "data.download", "staff:patients:p1")
	if count("resource='staff:patients:p2'") != 1 || count("actor_id='other'") != 1 || count("action='data.download'") != 2 {
		t.Fatal("window suppressed another resource, another actor or a download")
	}
	now = now.Add(2 * time.Second)
	read(reader, "data.read", "staff:patients:p1")
	if n := count("actor_id='reader' AND action='data.read' AND resource='staff:patients:p1'"); n != 2 {
		t.Fatalf("read after window not recorded: %d rows", n)
	}
	if _, err := db.Exec(`UPDATE users SET permissions='[]' WHERE id='reader'`); err != nil {
		t.Fatal(err)
	}
	if err := e.AuditAccess(t.Context(), reader, core.PermissionRequirements{"patients.read"}, nil, "data.read", "staff:patients:p1"); err == nil {
		t.Fatal("repeat read within window skipped the authority recheck")
	}
}
