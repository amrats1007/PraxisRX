package store

import (
	"path/filepath"
	"testing"
)

// Requests left pending by a guardian whose link was removed before removal
// closed them are withdrawn once; requests from linked guardians stay.
func TestUnlinkedGuardianPendingRequestsAreClosed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('unlink-guardian','guardian','unlink-guardian','Guardian','x','2026-01-01'),('unlink-staff','staff','unlink-staff','Staff','x','2026-01-01')`,
		`INSERT INTO patients(id,name,created_at) VALUES('unlink-child','Child','2026-01-01'),('linked-child','Child Two','2026-01-01')`,
		`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note,revoked_at,reason) VALUES('unlink-binding','unlink-guardian','unlink-child','parent','unlink-staff','2026-01-02','In person','2026-01-05','Custody changed')`,
		`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('linked-binding','unlink-guardian','linked-child','parent','unlink-staff','2026-01-02','In person')`,
		`INSERT INTO booking_requests(id,patient_id,guardian_id,start_at,visit_type,priority,created_at,updated_at) VALUES('stale','unlink-child','unlink-guardian','2026-02-01T08:00:00Z','consult','normal','2026-01-03','2026-01-03'),('kept','linked-child','unlink-guardian','2026-02-01T08:00:00Z','consult','normal','2026-01-03','2026-01-03')`,
		`INSERT INTO booking_request_history(id,request_id,version,patient_id,guardian_id,status,reason,actor_id,created_at) VALUES('h-stale','stale',1,'unlink-child','unlink-guardian','pending','','unlink-guardian','2026-01-03'),('h-kept','kept',1,'linked-child','unlink-guardian','pending','','unlink-guardian','2026-01-03')`,
		`DELETE FROM data_migrations WHERE key='booking-requests-unlinked-guardian-v1'`,
	} {
		if _, err := db.Exec(statement); err != nil {
			db.Close()
			t.Fatal(statement, err)
		}
	}
	db.Close()
	for range 2 { // Opening again changes nothing more.
		db, err = openAsPreLedger(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var stale, reason, kept string
		var version, history int
		if err := db.QueryRow(`SELECT status,reason,version,(SELECT COUNT(*) FROM booking_request_history WHERE request_id='stale'),(SELECT status FROM booking_requests WHERE id='kept') FROM booking_requests WHERE id='stale'`).Scan(&stale, &reason, &version, &history, &kept); err != nil {
			t.Fatal(err)
		}
		if stale != "cancelled" || reason != "Custody changed" || version != 2 || history != 2 || kept != "pending" {
			t.Fatalf("stale=%s reason=%q v%d history=%d kept=%s", stale, reason, version, history, kept)
		}
		db.Close()
	}
}
