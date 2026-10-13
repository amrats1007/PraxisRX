package auth

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/config"
)

func TestClinicSetupRetainsMultipleVisitTypesAndPublishesEnabledTypes(t *testing.T) {
	f := fixture(t)
	body := `{
		"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor",
		"clinic":{"nameAr":"عيادة الأطفال","nameEn":"Children's Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"Cairo","addressEn":"Cairo","phone":"01000000000"},
		"schedule":{
			"opens":"09:00","closes":"18:00","days":[2],
			"visitTypes":[
				{"id":"consult","nameAr":"كشف","nameEn":"Consultation","durationMinutes":20,"urgentDurationMinutes":20,"priceMinor":15000,"urgentPriceMinor":20000,"enabled":true},
				{"id":"follow-up","nameAr":"متابعة","nameEn":"Follow-up","durationMinutes":10,"urgentDurationMinutes":10,"priceMinor":5000,"urgentPriceMinor":0,"enabled":true},
				{"id":"vaccination","nameAr":"تطعيم","nameEn":"Vaccination","durationMinutes":15,"urgentDurationMinutes":15,"priceMinor":7500,"enabled":false}
			],
			"dailyLimits":[{"day":2,"normal":12,"urgent":3,"visitTypes":[{"visitType":"consult","normal":8,"urgent":2},{"visitType":"follow-up","normal":4,"urgent":0}]}],
			"portalLimits":{"daily":6,"total":20,"visitTypes":[{"visitType":"consult","daily":4},{"visitType":"follow-up","daily":2}]}
		}
	}`
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-multiple-visit-types", body)
	wantStatus(t, out, 200)
	admin := responseClient(t, out)

	intLimit := func(value int) *int { return &value }
	price := func(value int64) *int64 { return &value }
	wantTypes := []config.VisitType{
		{ID: "consult", NameAr: "كشف", NameEn: "Consultation", DurationMinutes: 20, UrgentDurationMinutes: 20, PriceMinor: 15000, UrgentPriceMinor: price(20000), Enabled: true},
		{ID: "follow-up", NameAr: "متابعة", NameEn: "Follow-up", DurationMinutes: 10, UrgentDurationMinutes: 10, PriceMinor: 5000, UrgentPriceMinor: price(0), Enabled: true},
		{ID: "vaccination", NameAr: "تطعيم", NameEn: "Vaccination", DurationMinutes: 15, UrgentDurationMinutes: 15, PriceMinor: 7500, Enabled: false},
	}
	wantDaily := []config.DayVisitLimits{{
		Day: 2, Normal: intLimit(12), Urgent: intLimit(3),
		VisitTypes: []config.VisitTypeLimits{
			{VisitType: "consult", Normal: intLimit(8), Urgent: intLimit(2)},
			{VisitType: "follow-up", Normal: intLimit(4), Urgent: intLimit(0)},
		},
	}}
	wantPortal := &config.PortalBookingLimits{
		Daily: intLimit(6), Total: intLimit(20),
		VisitTypes: []config.PortalVisitTypeLimits{
			{VisitType: "consult", Daily: intLimit(4)},
			{VisitType: "follow-up", Daily: intLimit(2)},
		},
	}

	var persisted string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&persisted); err != nil {
		t.Fatal(err)
	}
	settingsResponse := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settingsResponse, 200)
	settingsSchedule, err := json.Marshal(data(t, settingsResponse)["schedule"])
	if err != nil {
		t.Fatal(err)
	}
	for source, raw := range map[string][]byte{"database": []byte(persisted), "staff settings": settingsSchedule} {
		var schedule config.Schedule
		if err := json.Unmarshal(raw, &schedule); err != nil {
			t.Fatalf("%s schedule: %v", source, err)
		}
		if !reflect.DeepEqual(schedule.VisitTypes, wantTypes) || !reflect.DeepEqual(schedule.DailyLimits, wantDaily) || !reflect.DeepEqual(schedule.PortalLimits, wantPortal) {
			t.Fatalf("%s lost visit types or their limits: %s", source, raw)
		}
	}

	publicResponse := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, publicResponse, 200)
	var public struct {
		Data struct {
			VisitTypes []config.VisitType `json:"visitTypes"`
		} `json:"data"`
	}
	if err := json.Unmarshal(publicResponse.Body.Bytes(), &public); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(public.Data.VisitTypes, wantTypes[:2]) {
		t.Fatalf("public clinic must publish both enabled types with their configured prices and durations, got %+v", public.Data.VisitTypes)
	}
}
