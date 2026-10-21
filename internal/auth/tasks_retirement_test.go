package auth

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestRetiredTaskSettingsAndPermissionsAreUnavailable(t *testing.T) {
	for _, grants := range [][]string{Permissions, SecretaryPermissions} {
		for _, permission := range grants {
			if strings.HasPrefix(permission, "tasks.") || strings.Contains(permission, "applications.tasks.") || strings.Contains(permission, "applications.task-rules.") {
				t.Errorf("retired grant remains: %s", permission)
			}
		}
	}
	if validateSetting("taskRules", json.RawMessage(`[]`)) {
		t.Error("retired task rules accepted")
	}
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/taskRules", "retired-rules", `{"version":0,"value":[]}`), 400)
	for _, id := range []string{"tasks", "task-rules"} {
		wantStatus(t, f.request(admin, "POST", "/api/v1/staff/application-access/"+id+"/close", "retired-"+id, `{"version":0}`), 404)
	}
	var count int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM settings WHERE key='taskRules'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("retired settings persisted: %d %v", count, err)
	}
}
