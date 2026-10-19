package auth

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/config"
)

func TestProductionClinicSetupRetainsBilingualServices(t *testing.T) {
	f := productionSetupFixture(t)
	services := []config.Service{
		{NameAr: "متابعة نمو الطفل", NameEn: "Child growth follow-up", Enabled: true},
		{NameAr: "التطعيمات", NameEn: "Vaccinations", Enabled: true},
		{NameAr: "رعاية حديثي الولادة", NameEn: "Newborn care", Enabled: false},
	}
	encodedServices, err := json.Marshal(services)
	if err != nil {
		t.Fatal(err)
	}
	clinic := strings.TrimSuffix(deferredSetupClinic, "}") + `,"services":` + string(encodedServices) + `}`
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-clinic-services", deferredSetupBody(clinic, deferredSetupHours, ""))
	wantStatus(t, out, 200)
	admin := responseClient(t, out)

	var stored string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	var saved config.Clinic
	if err := json.Unmarshal([]byte(stored), &saved); err != nil {
		t.Fatal(err)
	}
	if len(saved.Services) != len(services) {
		t.Fatal(saved.Services)
	}
	seenIDs := map[string]bool{}
	for i, service := range saved.Services {
		if service.ID == "" || seenIDs[service.ID] {
			t.Fatalf("missing or repeated service identity: %+v", saved.Services)
		}
		seenIDs[service.ID] = true
		services[i].ID = service.ID
	}
	if !reflect.DeepEqual(saved.Services, services) {
		t.Fatalf("setup lost stored bilingual services or enabled flags: %+v", saved.Services)
	}

	for _, endpoint := range []struct {
		name, path string
		client     authClient
	}{
		{name: "staff settings", path: "/api/v1/staff/settings", client: admin},
		{name: "public clinic", path: "/api/v1/public/clinic"},
	} {
		response := f.request(endpoint.client, "GET", endpoint.path, "", "")
		wantStatus(t, response, 200)
		raw, err := json.Marshal(data(t, response)["clinic"])
		if err != nil {
			t.Fatal(err)
		}
		var clinic config.Clinic
		if err := json.Unmarshal(raw, &clinic); err != nil {
			t.Fatal(err)
		}
		// Public clinic configuration retains enabled flags; the landing page
		// uses these flags to decide which service names to display.
		if !reflect.DeepEqual(clinic.Services, services) {
			t.Fatalf("%s lost bilingual services or enabled flags: %+v", endpoint.name, clinic.Services)
		}
	}
}

func TestProductionClinicSetupAllowsOmittedOrEmptyServices(t *testing.T) {
	for _, tc := range []struct {
		name, clinic string
	}{
		{name: "omitted", clinic: deferredSetupClinic},
		{name: "empty", clinic: strings.TrimSuffix(deferredSetupClinic, "}") + `,"services":[]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := productionSetupFixture(t)
			out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-without-services", deferredSetupBody(tc.clinic, deferredSetupHours, ""))
			wantStatus(t, out, 200)
			var stored string
			if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&stored); err != nil {
				t.Fatal(err)
			}
			var saved config.Clinic
			if err := json.Unmarshal([]byte(stored), &saved); err != nil {
				t.Fatal(err)
			}
			if len(saved.Services) != 0 {
				t.Fatalf("setup invented optional clinic services: %+v", saved.Services)
			}
		})
	}
}
