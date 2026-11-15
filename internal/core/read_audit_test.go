package core_test

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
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
