package auth

import (
	"fmt"
	"testing"
)

func TestVisitTypesPersistDoctorFollowupEligibilityWithoutRestrictingOrdinaryBooking(t *testing.T) {
	f := fixture(t)
	admin := f.actor("followup-admin", "staff", []string{"*"})
	value := `{"opens":"09:00","closes":"18:00","days":[0],"visitTypes":[{"id":"exam","nameAr":"كشف","nameEn":"Examination","durationMinutes":20,"priceMinor":20000,"enabled":true},{"id":"review","nameAr":"متابعة","nameEn":"Review","durationMinutes":15,"priceMinor":10000,"enabled":true,"doctorFollowup":true},{"id":"retired","nameAr":"متوقف","nameEn":"Retired","durationMinutes":15,"priceMinor":10000,"enabled":false,"doctorFollowup":true}]}`
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "followup-types-create", `{"version":0,"value":`+value+`}`), 200)

	settings := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settings, 200)
	types := data(t, settings)["schedule"].(map[string]any)["visitTypes"].([]any)
	if len(types) != 3 || types[1].(map[string]any)["doctorFollowup"] != true || types[2].(map[string]any)["enabled"] != false {
		t.Fatalf("followup settings did not roundtrip: %v", types)
	}
	public := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, public, 200)
	available := data(t, public)["visitTypes"].([]any)
	if len(available) != 2 || available[0].(map[string]any)["id"] != "exam" || available[1].(map[string]any)["doctorFollowup"] != true {
		t.Fatalf("public catalog lost ordinary types or followup eligibility: %v", available)
	}

	for i, flag := range []string{`"true"`, `1`, `{}`} {
		invalid := fmt.Sprintf(`{"opens":"09:00","closes":"18:00","days":[0],"visitTypes":[{"id":"review","nameAr":"متابعة","nameEn":"Review","durationMinutes":15,"priceMinor":10000,"enabled":true,"doctorFollowup":%s}]}`, flag)
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", fmt.Sprintf("invalid-followup-flag-%d", i), `{"version":1,"value":`+invalid+`}`), 400)
	}
	updated := `{"opens":"09:00","closes":"18:00","days":[0],"visitTypes":[{"id":"exam","nameAr":"كشف","nameEn":"Examination","durationMinutes":20,"priceMinor":20000,"enabled":true},{"id":"review","nameAr":"متابعة","nameEn":"Review","durationMinutes":15,"priceMinor":10000,"enabled":true,"doctorFollowup":false}]}`
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "followup-types-unlink", `{"version":1,"value":`+updated+`}`), 200)
	public = f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, public, 200)
	available = data(t, public)["visitTypes"].([]any)
	if len(available) != 2 || available[1].(map[string]any)["doctorFollowup"] == true {
		t.Fatalf("unlinking followup removed an ordinary booking type or kept eligibility: %v", available)
	}
}
