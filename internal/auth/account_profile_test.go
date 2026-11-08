package auth

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestOwnProfileSaveInvalidatesStaleAdministratorIdentityVersion(t *testing.T) {
	for _, managed := range []bool{false, true} {
		name := "legacy"
		if managed {
			name = "managed"
		}
		t.Run(name, func(t *testing.T) {
			f := fixture(t)
			admin := f.actor("owner", "staff", []string{"*"})
			worker := f.actor("worker", "staff", []string{"queue.read"})
			version := 0
			if managed {
				tx, err := f.db.BeginTx(t.Context(), nil)
				if err != nil {
					t.Fatal(err)
				}
				if err = core.SaveAccountApplicationAccess(t.Context(), tx, "worker", "", map[string]int{"clinical": 2}, 0); err != nil {
					tx.Rollback()
					t.Fatal(err)
				}
				if err = tx.Commit(); err != nil {
					t.Fatal(err)
				}
				version = 1
			}
			wantStatus(t, f.request(worker, "PUT", "/api/v1/staff/auth/profile", "personal", `{"name":"Self updated","phone":"01012345678"}`), 200)
			body := core.JSON(map[string]any{"name": "Stale administrator form", "phone": "01000000000", "active": true, "accessVersion": version})
			wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "stale-admin", body), 409)
			state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, "worker")
			if err != nil || state.Managed != managed || state.Version != int64(version+1) {
				t.Fatalf("bad state %+v %v", state, err)
			}
			var saved, permissions string
			f.db.QueryRow("SELECT name,permissions FROM users WHERE id='worker'").Scan(&saved, &permissions)
			if saved != "Self updated" || permissions != `["queue.read"]` {
				t.Fatalf("stale overwrite %s %s", saved, permissions)
			}
		})
	}
}

func TestStaffAccountProfileUpdatesOnlyOwnNameAndPhone(t *testing.T) {
	f := fixture(t)
	client := f.actor("profile-worker", "staff", []string{"queue.read"})
	f.actor("other-worker", "staff", []string{"*"})
	if _, err := f.db.Exec("UPDATE users SET phone='01000000001',address='Retained address' WHERE id='profile-worker'"); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/staff/auth/profile"
	read := f.request(client, "GET", path, "", "")
	wantStatus(t, read, 200)
	got := data(t, read)
	if got["username"] != "profile-worker" || got["name"] != "profile-worker" || got["phone"] != "01000000001" {
		t.Fatalf("profile %v", got)
	}
	if strings.Contains(read.Body.String(), "password") || strings.Contains(read.Body.String(), "permissions") || strings.Contains(read.Body.String(), "Retained address") {
		t.Fatal("profile exposes unrelated account fields")
	}
	body := `{"name":"  Updated worker  ","phone":"01000000002"}`
	first := f.request(client, "PUT", path, "own-save", body)
	wantStatus(t, first, 200)
	wantStatus(t, f.request(client, "PUT", path, "own-save", body), 200)
	wantStatus(t, f.request(client, "PUT", path, "own-save", `{"name":"Changed again","phone":"01000000003"}`), 409)
	var name, phone, address, permissions string
	if err := f.db.QueryRow("SELECT name,phone,address,permissions FROM users WHERE id='profile-worker'").Scan(&name, &phone, &address, &permissions); err != nil {
		t.Fatal(err)
	}
	if name != "Updated worker" || phone != "01000000002" || address != "Retained address" || permissions != `["queue.read"]` {
		t.Fatalf("unexpected update %q %q %q %s", name, phone, address, permissions)
	}
	if err := f.db.QueryRow("SELECT name FROM users WHERE id='other-worker'").Scan(&name); err != nil || name != "other-worker" {
		t.Fatalf("other account changed %q %v", name, err)
	}
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM audit WHERE action='account.profile.update'").Scan(&count); err != nil || count != 1 {
		t.Fatalf("audit count %d %v", count, err)
	}
}

func TestStaffAccountProfileRejectsUnauthorizedRestrictedAndTamperedWrites(t *testing.T) {
	f := fixture(t)
	client := f.actor("profile-worker", "staff", []string{})
	guardian := f.actor("profile-guardian", "guardian", []string{})
	path := "/api/v1/staff/auth/profile"
	body := `{"name":"Own account","phone":"01012345678"}`
	wantStatus(t, f.request(authClient{}, "GET", path, "", ""), 401)
	wantStatus(t, f.request(guardian, "GET", path, "", ""), 401)
	wrongCSRF := client
	wrongCSRF.csrf = "wrong"
	wantStatus(t, f.request(wrongCSRF, "PUT", path, "csrf", body), 403)
	for _, body := range []string{
		`{"name":" ","phone":"01012345678"}`,
		`{"name":"Own account","phone":"bad"}`,
		`{"name":"Own account","phone":"01012345678","id":"other-worker"}`,
		`{"name":"Own account","phone":"01012345678","permissions":["*"]}`,
		`{"name":"Own account","phone":"01012345678","workspaceRole":"admin"}`,
		`{"name":"Own account","phone":"01012345678","username":"admin"}`,
		`{"name":"Own account","phone":"01012345678","address":"Overwrite"}`,
	} {
		wantStatus(t, f.request(client, "PUT", path, core.ID(), body), 400)
	}
	wantStatus(t, f.request(client, "PUT", path, "allowed", body), 200)
	if _, err := f.db.Exec("UPDATE users SET must_change=1 WHERE id='profile-worker'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "GET", path, "", ""), 403)
	wantStatus(t, f.request(client, "PUT", path, "restricted", body), 403)
	if _, err := f.db.Exec("UPDATE users SET must_change=0,active=0 WHERE id='profile-worker'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "PUT", path, "allowed", body), 401)
}

func TestStaffAccountProfileRespectsClosedAccountApplication(t *testing.T) {
	f := fixture(t)
	f.actor("profile-admin", "staff", []string{"*"})
	client := f.actor("profile-worker", "staff", []string{"queue.read"})
	if _, err := f.svc.e.SetApplicationClosed(t.Context(), core.Actor{ID: "profile-admin", Portal: "staff", Permissions: []string{"*"}}, "close-team-profile", "team", 0, true); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/staff/auth/profile"
	wantStatus(t, f.request(client, "GET", path, "", ""), 200)
	wantStatus(t, f.request(client, "PUT", path, "closed", `{"name":"Own account","phone":"01012345678"}`), 423)
}

func TestGuardianProfilePartialUpdatePreservesUnshownAddress(t *testing.T) {
	f := fixture(t)
	client := f.actor("own-guardian", "guardian", []string{})
	if _, err := f.db.Exec("UPDATE users SET address='Latest saved address' WHERE id='own-guardian'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(client, "PUT", "/api/v1/guardian/profile", "personal-only", `{"name":"Updated guardian","phone":"01012345678"}`), 200)
	var address string
	if err := f.db.QueryRow("SELECT address FROM users WHERE id='own-guardian'").Scan(&address); err != nil || address != "Latest saved address" {
		t.Fatalf("unshown address overwritten %q %v", address, err)
	}
}

func TestOwnProfileBilingualIdentityRoundTrip(t *testing.T) {
	for _, portal := range []string{"staff", "guardian"} {
		t.Run(portal, func(t *testing.T) {
			f := fixture(t)
			client := f.actor("own-profile", portal, []string{})
			if _, err := f.db.Exec("UPDATE users SET name='اسم محفوظ',name_en='Saved name',email='saved@example.test',phone='01012345678',address='Retained address' WHERE id='own-profile'"); err != nil {
				t.Fatal(err)
			}
			path := "/api/v1/guardian/profile"
			if portal == "staff" {
				path = "/api/v1/staff/auth/profile"
			}
			check := func(response map[string]any, ar, en, email string) {
				t.Helper()
				if response["name"] != ar || response["nameAr"] != ar || response["nameEn"] != en || response["email"] != email || response["username"] != "own-profile" {
					t.Fatalf("profile identity did not round trip: %v", response)
				}
				if portal == "staff" && response["address"] != nil {
					t.Fatalf("staff profile exposed address: %v", response)
				}
			}
			read := f.request(client, "GET", path, "", "")
			wantStatus(t, read, 200)
			check(data(t, read), "اسم محفوظ", "Saved name", "saved@example.test")
			body := `{"nameAr":"  اسم محدث  ","nameEn":"  Updated name  ","email":"  updated@example.test  ","phone":"01012345678"}`
			saved := f.request(client, "PUT", path, "bilingual", body)
			wantStatus(t, saved, 200)
			check(data(t, saved), "اسم محدث", "Updated name", "updated@example.test")
			wantStatus(t, f.request(client, "PUT", path, "bilingual", body), 200)
			wantStatus(t, f.request(client, "PUT", path, "bilingual", strings.Replace(body, "Updated name", "Different name", 1)), 409)
			read = f.request(client, "GET", path, "", "")
			wantStatus(t, read, 200)
			check(data(t, read), "اسم محدث", "Updated name", "updated@example.test")
			wantStatus(t, f.request(client, "PUT", path, "legacy", `{"name":"Legacy edit","phone":"01012345678"}`), 200)
			read = f.request(client, "GET", path, "", "")
			check(data(t, read), "Legacy edit", "Updated name", "updated@example.test")
			for _, invalid := range []string{
				`{"nameAr":" ","phone":"01012345678"}`,
				`{"nameAr":"Name","name":"Conflicting name","phone":"01012345678"}`,
				`{"nameAr":"Name","email":"invalid","phone":"01012345678"}`,
			} {
				wantStatus(t, f.request(client, "PUT", path, core.ID(), invalid), 400)
			}
			read = f.request(client, "GET", path, "", "")
			check(data(t, read), "Legacy edit", "Updated name", "updated@example.test")
			var address string
			if err := f.db.QueryRow("SELECT address FROM users WHERE id='own-profile'").Scan(&address); err != nil || address != "Retained address" {
				t.Fatalf("unshown address changed: %q %v", address, err)
			}
			wantStatus(t, f.request(client, "PUT", path, "clear-optional", `{"nameAr":"Legacy edit","nameEn":"  ","email":"  ","phone":"01012345678"}`), 200)
			read = f.request(client, "GET", path, "", "")
			check(data(t, read), "Legacy edit", "", "")
		})
	}
}
