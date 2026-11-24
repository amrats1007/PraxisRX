package auth

import "testing"

func TestDeactivatedGuardianCannotRecoverAccessUntilReactivated(t *testing.T) {
	f := fixture(t)
	worker := guardianPortalWorker(t, f, 3)
	f.actor("portal-parent", "guardian", []string{})
	if _, err := f.db.Exec(`UPDATE users SET active=0 WHERE id='portal-parent'`); err != nil {
		t.Fatal(err)
	}
	var before string
	if err := f.db.QueryRow("SELECT password_hash FROM users WHERE id='portal-parent'").Scan(&before); err != nil {
		t.Fatal(err)
	}
	refused := scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/temporary-password", "reception/guardian-portal", "inactive-recover", `{"reason":"Verified identity in clinic"}`)
	wantStatus(t, refused, 409)
	var after string
	if err := f.db.QueryRow("SELECT password_hash FROM users WHERE id='portal-parent'").Scan(&after); err != nil || after != before {
		t.Fatal("a deactivated guardian received new credentials", err)
	}
	if _, err := f.db.Exec(`UPDATE users SET active=1 WHERE id='portal-parent'`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/temporary-password", "reception/guardian-portal", "active-recover", `{"reason":"Verified identity in clinic"}`), 200)
}
