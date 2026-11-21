package auth

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// Staff accounts need a name in Arabic or in English; the primary name is
// filled from the English one so no screen ever shows a blank name.
func TestStaffAccountAcceptsAnEnglishNameOnly(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	create := map[string]any{
		"portal": "staff", "workspaceRole": "assistant", "username": "english.only",
		"name": "", "nameEn": "  English Only  ", "temporary": true,
	}
	created := f.request(admin, "POST", "/api/v1/staff/users", "english-only", core.JSON(create))
	wantStatus(t, created, 200)
	result := data(t, created)
	id := result["user"].(map[string]any)["id"].(string)
	if password, _ := result["temporaryPassword"].(string); len(password) != TemporaryPasswordLength {
		t.Fatalf("temporary password %q, want %d characters", password, TemporaryPasswordLength)
	}
	account := listedAccountIdentity(t, f, admin, id)
	if account["name"] != "English Only" || account["nameEn"] != "English Only" {
		t.Fatalf("English-only account names = %v / %v", account["name"], account["nameEn"])
	}

	none := map[string]any{
		"portal": "staff", "workspaceRole": "assistant", "username": "no.name",
		"name": " ", "nameEn": " ", "temporary": true,
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "no-name", core.JSON(none)), 400)

	update := core.JSON(map[string]any{"name": "", "nameEn": "Renamed Worker", "accessVersion": account["accessVersion"]})
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/"+id+"/access", "english-rename", update), 200)
	if account := listedAccountIdentity(t, f, admin, id); account["name"] != "Renamed Worker" {
		t.Fatalf("English-only rename kept name %v", account["name"])
	}
}
