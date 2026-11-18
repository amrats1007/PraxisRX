package auth

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestAccountManagementHintUsesFullSameScopeAuthority(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	editor := f.actor("editor", "staff", []string{"users.manage"})
	f.actor("target", "staff", []string{"patients.read"})
	if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('editor','assistant'),('target','doctor')"); err != nil {
		t.Fatal(err)
	}
	// Each application is granted as a whole, so every resource shares its level.
	grant := func(scopes map[string]map[string]int, scope string, level int) {
		for id := range scopes[scope] {
			scopes[scope][id] = level
		}
	}
	targetScopes := core.SeedApplicationScopes(nil)
	grant(targetScopes, "doctor/clinical", 1)
	editorScopes := core.SeedApplicationScopes(nil)
	grant(editorScopes, "doctor/clinical", 2)
	grant(editorScopes, "doctor/patient-file", 5)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "target-role", core.JSON(map[string]any{"version": 0, "levels": map[string]int{"patients": 1}, "applicationScopes": targetScopes})), 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "editor-role", core.JSON(map[string]any{"version": 0, "levels": map[string]int{"team": 5, "patients": 5}, "applicationScopes": editorScopes})), 200)

	readTarget := func() map[string]any {
		t.Helper()
		response := scopedRequest(f, editor, "GET", "/api/v1/staff/users", "administration/team", "", "")
		wantStatus(t, response, 200)
		var result struct {
			Data []map[string]any `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		for _, row := range result.Data {
			if row["id"] == "target" {
				return row
			}
		}
		t.Fatal("target account missing from its permitted account category")
		return nil
	}
	row := readTarget()
	if row["canManage"] != true {
		t.Fatalf("administration projection hid valid same-scope management authority: canManage=%v", row["canManage"])
	}
	wantStatus(t, scopedRequest(f, editor, "POST", "/api/v1/staff/users/target/access", "administration/team", "update-target", core.JSON(map[string]any{"accessVersion": row["accessVersion"], "name": "Updated target"})), 200)

	// The editor has a higher aggregate patient level from other applications,
	// but cannot manage a target exceeding its authority in this specific scope.
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "raise-target-scope", `{"version":1,"levels":{"patients":1},"applicationScopes":{"doctor/clinical":{"patients":3}}}`), 200)
	row = readTarget()
	if row["canManage"] != false {
		t.Fatalf("sibling grant supplied account-management authority: canManage=%v", row["canManage"])
	}
	wantStatus(t, scopedRequest(f, editor, "POST", "/api/v1/staff/users/target/access", "administration/team", "deny-superior-target", core.JSON(map[string]any{"accessVersion": row["accessVersion"], "name": "Must not save"})), 403)
	var name string
	if err := f.db.QueryRow("SELECT name FROM users WHERE id='target'").Scan(&name); err != nil || name != "Updated target" {
		t.Fatal("denied management changed account identity", name, err)
	}
}
