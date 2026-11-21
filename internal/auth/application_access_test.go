package auth

import "testing"

func TestManualApplicationCloseAndOpenRoutesAreRetired(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	for _, operation := range []string{"close", "open"} {
		wantStatus(t, f.request(admin, "POST", "/api/v1/staff/application-access/vitals/"+operation, operation, `{"version":0}`), 404)
	}
}
