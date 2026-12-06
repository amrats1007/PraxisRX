package store

import (
	"context"
	"path/filepath"
	"testing"
)

func TestExistingUnlinkedPublicGuardianClaimsBecomePending(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	for _, query := range []string{
		`DELETE FROM data_migrations WHERE key='guardian-registration-claims-v1'`,
		`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES
			('staff','staff','staff','Staff','fixture','2026-10-01'),
			('linked','guardian','linked','Linked','fixture','2026-10-01'),
			('unlinked','guardian','unlinked','Unlinked','fixture','2026-10-01'),
			('staff-created','guardian','staff-created','Staff-created','fixture','2026-10-01')`,
		`INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES
			('a1','linked','guardian.register','linked','2026-10-01','request-1'),
			('a2','unlinked','guardian.register','unlinked','2026-10-01','request-2')`,
		`INSERT INTO patients(id,name,dob,created_at) VALUES('child','Child','2020-01-01','2026-10-01')`,
		`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note)
			VALUES('binding','linked','child','parent','staff','2026-10-01','verified in person')`,
	} {
		if _, err := db.ExecContext(ctx, query); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	upgraded, err := openAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer upgraded.Close()
	var count int
	var pending string
	if err := upgraded.QueryRowContext(ctx, `SELECT COUNT(*),COALESCE(MIN(guardian_id),'') FROM guardian_pending_registrations`).Scan(&count, &pending); err != nil || count != 1 || pending != "unlinked" {
		t.Fatalf("expected only the unlinked public claim to become pending, got %d %q (%v)", count, pending, err)
	}
}
