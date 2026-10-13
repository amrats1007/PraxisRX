package auth

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func sloganClinic(fields map[string]any) map[string]any {
	clinic := map[string]any{"nameAr": "عيادة", "nameEn": "Clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics", "address": "Cairo", "phones": []any{map[string]any{"number": "01000000000", "kind": "mobile"}}, "physicianNameAr": "د. كريم", "physicianNameEn": "Dr. Karim"}
	for key, value := range fields {
		clinic[key] = value
	}
	return clinic
}

func sloganJSON(t *testing.T, value any) string {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func sloganSetupBody(t *testing.T, clinic map[string]any) string {
	t.Helper()
	return `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":` + sloganJSON(t, clinic) + `,"schedule":{"opens":"09:00","closes":"18:00","days":[0],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}}`
}

// This catches setup dropping slogans, typed phone normalization losing them on update,
// and either authenticated or public reads omitting saved changes.
func TestClinicSlogansRoundTripSetupSettingsAndPublicReads(t *testing.T) {
	f := fixture(t)
	clinic := sloganClinic(map[string]any{"addressEn": "Cairo", "sloganAr": "رعاية صغيرة، أحلام كبيرة", "sloganEn": "Small patients, big dreams"})
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-slogans", sloganSetupBody(t, clinic))
	wantStatus(t, out, 200)
	admin := responseClient(t, out)
	assertSloganRoundtrip(t, f, admin, "رعاية صغيرة، أحلام كبيرة", "Small patients, big dreams")

	for i, tc := range []struct {
		ar, en string
		omit   bool
	}{
		{"نرافق نمو طفلك", "Care through every milestone", false},
		{"رعاية لكل طفل", "", false},
		{"", "", false},
		{"", "", true},
	} {
		if tc.omit {
			delete(clinic, "sloganAr")
			delete(clinic, "sloganEn")
		} else {
			clinic["sloganAr"], clinic["sloganEn"] = tc.ar, tc.en
		}
		out = f.request(admin, "PUT", "/api/v1/staff/settings/clinic", fmt.Sprintf("slogan-update-%d", i), fmt.Sprintf(`{"version":%d,"value":%s}`, i+1, sloganJSON(t, clinic)))
		wantStatus(t, out, 200)
		assertSloganRoundtrip(t, f, admin, tc.ar, tc.en)
	}
}

func TestClinicSetupWithoutSlogansKeepsPhysicianFields(t *testing.T) {
	for _, tc := range []struct {
		name   string
		fields map[string]any
	}{
		{"omitted", nil},
		{"empty", map[string]any{"sloganAr": "", "sloganEn": ""}},
		{"English only", map[string]any{"sloganEn": "Growing together"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			clinic := sloganClinic(tc.fields)
			clinic["addressEn"] = "Cairo"
			out := f.request(authClient{}, "POST", "/api/v1/setup", "optional-slogans", sloganSetupBody(t, clinic))
			wantStatus(t, out, 200)
			wantEn, _ := tc.fields["sloganEn"].(string)
			assertSloganRoundtrip(t, f, responseClient(t, out), "", wantEn)
		})
	}
}

func TestClinicSlogansRejectOversizedSetupAndSettingsWithoutPersisting(t *testing.T) {
	for _, field := range []string{"sloganAr", "sloganEn"} {
		t.Run(field, func(t *testing.T) {
			f := fixture(t)
			clinic := sloganClinic(map[string]any{"addressEn": "Cairo", field: strings.Repeat("ط", 201)})
			out := f.request(authClient{}, "POST", "/api/v1/setup", "invalid-setup-slogan", sloganSetupBody(t, clinic))
			wantStatus(t, out, 400)
			var users int
			if err := f.db.QueryRow("SELECT COUNT(*) FROM users").Scan(&users); err != nil || users != 0 {
				t.Fatalf("invalid setup created users: %d, %v", users, err)
			}
			admin := f.actor("admin", "staff", []string{"*"})
			out = f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "invalid-setting-slogan", `{"version":0,"value":`+sloganJSON(t, clinic)+`}`)
			wantStatus(t, out, 400)
			var settings int
			if err := f.db.QueryRow("SELECT COUNT(*) FROM settings WHERE key='clinic'").Scan(&settings); err != nil || settings != 0 {
				t.Fatalf("invalid clinic persisted: %d, %v", settings, err)
			}
		})
	}
}

func assertSloganRoundtrip(t *testing.T, f *authFixture, admin authClient, wantAr, wantEn string) {
	t.Helper()
	var raw string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var saved map[string]any
	if err := json.Unmarshal([]byte(raw), &saved); err != nil {
		t.Fatal(err)
	}
	settings := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settings, 200)
	public := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, public, 200)
	for source, clinic := range map[string]map[string]any{"saved": saved, "staff": data(t, settings)["clinic"].(map[string]any), "public": data(t, public)["clinic"].(map[string]any)} {
		gotAr, _ := clinic["sloganAr"].(string)
		gotEn, _ := clinic["sloganEn"].(string)
		if gotAr != wantAr || gotEn != wantEn {
			t.Fatalf("%s slogans=(%q,%q), want=(%q,%q)", source, gotAr, gotEn, wantAr, wantEn)
		}
		if clinic["physicianNameAr"] != "د. كريم" || clinic["physicianNameEn"] != "Dr. Karim" {
			t.Fatalf("%s lost physician identity: %v", source, clinic)
		}
	}
}
