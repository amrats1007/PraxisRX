package auth

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestClinicMultipleEmailsSetupAndIndependentContactSave(t *testing.T) {
	f := fixture(t)
	body := `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"القاهرة","addressEn":"Cairo","phone":"01000000000","emails":[" reception@example.test ","doctor@example.test"]},"schedule":{"weeklyHours":[{"day":0,"opens":"09:00","closes":"18:00"}]}}`
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-emails", body)
	wantStatus(t, out, 200)
	admin := responseClient(t, out)
	check := func(want []any) {
		t.Helper()
		for _, path := range []string{"/api/v1/staff/settings", "/api/v1/public/clinic"} {
			res := f.request(admin, "GET", path, "", "")
			wantStatus(t, res, 200)
			clinic := data(t, res)["clinic"].(map[string]any)
			if !reflect.DeepEqual(clinic["emails"], want) {
				t.Fatalf("%s emails = %#v; want %#v", path, clinic["emails"], want)
			}
			first := ""
			if len(want) > 0 {
				first = want[0].(string)
			}
			if got, _ := clinic["email"].(string); got != first {
				t.Fatalf("primary email = %q; want %q", got, first)
			}
			if clinic["nameEn"] != "Clinic" {
				t.Fatal("contact update changed identity", clinic)
			}
		}
	}
	check([]any{"reception@example.test", "doctor@example.test"})
	for version, emails := range [][]string{{"new@example.test", "second@example.test"}, {}} {
		patch := map[string]any{"address": "Updated address", "phone": "01000000000", "emails": emails}
		command := clinicSectionCommand(version+1, "contact", patch)
		key := fmt.Sprintf("contact-emails-%d", version)
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", key, command), 200)
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", key, command), 200)
		want := make([]any, len(emails))
		for i, email := range emails {
			want[i] = email
		}
		check(want)
	}
}

func TestClinicEmailsRejectInvalidContactWritesWithoutChangingStoredData(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	for i, emails := range []any{[]string{"invalid"}, []string{"Name <desk@example.test>"}, []string{"desk@example.test\r\nBcc:other@example.test"}, []string{""}, []string{strings.Repeat("a", 245) + "@example.test"}, strings.Repeat("not-an-array", 2), make([]string, 21)} {
		body := clinicSectionCommand(0, "contact", map[string]any{"address": "Cairo", "phone": "01000000000", "emails": emails})
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", fmt.Sprintf("invalid-emails-%d", i), body), 400)
	}
	var count int
	f.db.QueryRow("SELECT COUNT(*) FROM settings WHERE key='clinic'").Scan(&count)
	if count != 0 {
		t.Fatal("rejected email write persisted settings")
	}
	legacy := map[string]any{"nameAr": "عيادة", "nameEn": "Clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics", "address": "Cairo", "phone": "01000000000", "email": "old@example.test"}
	raw, _ := json.Marshal(map[string]any{"version": 0, "value": legacy})
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "legacy-email", string(raw)), 200)
	res := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	if data(t, res)["clinic"].(map[string]any)["email"] != "old@example.test" {
		t.Fatal("legacy email was lost")
	}
}

func TestClinicEmailsSetupRejectsInvalidBeforeCreatingData(t *testing.T) {
	f := fixture(t)
	body := `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"القاهرة","addressEn":"Cairo","phone":"01000000000","emails":["not-an-email"]},"schedule":{"weeklyHours":[{"day":0,"opens":"09:00","closes":"18:00"}]}}`
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "invalid-setup-email", body), 400)
	var users, settings int
	f.db.QueryRow("SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM settings)").Scan(&users, &settings)
	if users != 0 || settings != 0 {
		t.Fatalf("invalid setup persisted users=%d settings=%d", users, settings)
	}
}
