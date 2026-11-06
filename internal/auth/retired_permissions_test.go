package auth

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestLegacyRetiredGrantsCanBePreservedWhenManagingAccounts(t *testing.T) {
	for _, wildcard := range []bool{false, true} {
		t.Run(map[bool]string{false: "finite manager", true: "wildcard manager"}[wildcard], func(t *testing.T) {
			f := fixture(t)
			permissions := []string{"users.manage", "users.delete", "patients.read"}
			if wildcard {
				permissions = []string{"*"}
			}
			manager := f.actor("manager", "staff", permissions)
			f.actor("legacy", "staff", []string{"patients.read", "growth.manage", "growth.read", "clinical.restrict"})
			body := `{"permissions":["patients.read","growth.manage","growth.read","clinical.restrict"],"active":true,"workspaceRole":"assistant"}`
			wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/legacy/access", "legacy-role", body), 200)
			wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/legacy/access", "legacy-disable", `{"permissions":["patients.read","growth.manage","growth.read","clinical.restrict"],"active":false}`), 200)
			var stored string
			var active int
			if err := f.db.QueryRow("SELECT permissions,active FROM users WHERE id='legacy'").Scan(&stored, &active); err != nil {
				t.Fatal(err)
			}
			if stored != `["patients.read","growth.manage","growth.read","clinical.restrict"]` || active != 0 {
				t.Fatalf("legacy account was not preserved and disabled: %s active=%d", stored, active)
			}
		})
	}
}

func TestRetiredGrantsCannotBeAddedToExistingOrNewAccounts(t *testing.T) {
	f := fixture(t)
	manager := f.actor("manager", "staff", []string{"*"})
	f.actor("worker", "staff", []string{"patients.read", "growth.read"})
	for _, retired := range []string{"growth.manage", "growth.create", "growth.delete", "clinical.sign", "clinical.restrict", "chat.use", "chat.create", "chat.delete", "applications.chat.open"} {
		wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/worker/access", core.ID(), core.JSON(map[string]any{"permissions": []string{"patients.read", retired}, "active": true})), 403)
		wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users", core.ID(), core.JSON(map[string]any{"portal": "staff", "username": "newworker", "name": "New Worker", "password": "OriginalPassword123!", "permissions": []string{retired}})), 400)
	}
	// Removing retired data remains allowed.
	wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/worker/access", "remove-retired", `{"permissions":["patients.read"],"active":true}`), 200)
}

func TestRetiredVisibilityPermissionIsNotAdvertised(t *testing.T) {
	for _, permission := range activePermissions() {
		if permission == "clinical.restrict" {
			t.Fatal("retired clinical visibility permission is configurable")
		}
	}
}

func TestRetiredGrantsDoNotBypassLiveOrUnknownGrantDominance(t *testing.T) {
	f := fixture(t)
	manager := f.actor("manager", "staff", []string{"users.manage", "patients.read"})
	for _, grant := range []string{"clinical.write", "unknown.manage", "growth.unknown", "*"} {
		f.actor("target"+grant, "staff", []string{grant, "growth.manage"})
		wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/target"+grant+"/access", core.ID(), `{"permissions":[],"active":false}`), 403)
	}
}
