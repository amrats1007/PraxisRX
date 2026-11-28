package operations

import (
	"fmt"
	"net/url"
	"testing"

	"github.com/misktech/praxisrx/internal/identity"
)

// The UI stores "+20 1022222222"; older records hold the local "01022222222".
func TestDuplicateWarningMatchesLocalAndInternationalPhone(t *testing.T) {
	for _, tc := range []struct{ stored, typed string }{
		{"01022222222", "+20 1022222222"},
		{"+20 1022222222", "01022222222"},
		{"+20 1022222222", "+201022222222"},
	} {
		t.Run(tc.stored+" vs "+tc.typed, func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`UPDATE patients SET phone=? WHERE id='p'`, tc.stored); err != nil {
				t.Fatal(err)
			}
			out := h.post("patients", fmt.Sprintf(`{"name":"Different synthetic name","dob":"2022-05-05","gender":"male","phone":%q}`, tc.typed), "phone-duplicate", 409)
			matches := out["error"].(map[string]any)["details"].(map[string]any)["matches"].([]any)
			if len(matches) != 1 || matches[0].(map[string]any)["id"] != "p" {
				t.Fatal("phone spelling hid the duplicate", matches)
			}
		})
	}
}

func TestPatientSearchFindsInternationalPhoneByLocalNumber(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET phone='+20 1022222222' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	tx, err := h.db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if err := identity.RefreshPatientSearch(t.Context(), tx, "p"); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	for _, search := range []string{"01022222222", "+201022222222", "+20 1022222222", "1022222222"} {
		code, response := h.call("staff", "GET", "patients?search="+url.QueryEscape(search), "", "")
		if code != 200 {
			t.Fatal(search, code, response)
		}
		found := false
		for _, item := range response["data"].([]any) {
			found = found || item.(map[string]any)["id"] == "p"
		}
		if !found {
			t.Errorf("search %q did not find the patient", search)
		}
	}
}
