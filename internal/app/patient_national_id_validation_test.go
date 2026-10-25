package app

import (
	"fmt"
	"strings"
	"testing"
)

func TestAuthenticatedPatientNationalIDCannotBeConfirmedIntoAnotherFile(t *testing.T) {
	a := testApp(t)
	actor := fileActor(t, a, "national-id-registrar", "staff", []string{"patients.create", "patients.register"})
	first := fileJSON(t, a, actor, "POST", "/api/v1/staff/patients", "national-first", `{"name":"First synthetic child","nationalId":"32305010112347","phone":"01011111111"}`)
	fileStatus(t, first, 200)
	owner := fileData(t, first)["id"].(string)
	for i, body := range []string{
		`{"name":"Other synthetic child","nationalId":"32305010112347","phone":"01099999999"}`,
		`{"name":"Other synthetic child","nationalId":"٣٢٣٠٥٠١٠١١٢٣٤٧","phone":"01099999999","duplicateConfirmed":true}`,
		`{"name":"Other synthetic child","nationalId":"32305010112347","phone":"01099999999","duplicateReason":"Different patient"}`,
	} {
		out := fileJSON(t, a, actor, "POST", "/api/v1/staff/patients", fmt.Sprint("another-", i), body)
		fileStatus(t, out, 409)
		if !strings.Contains(out.Body.String(), `"code":"duplicate_national_id"`) {
			t.Fatal("wrong rejection", out.Body.String())
		}
	}
	second := fileJSON(t, a, actor, "POST", "/api/v1/staff/patients", "national-second", `{"name":"Second synthetic child","nationalId":"32305010112357","phone":"01022222222"}`)
	fileStatus(t, second, 200)
	other := fileData(t, second)["id"].(string)
	fileStatus(t, fileJSON(t, a, actor, "PUT", "/api/v1/staff/patients/"+other, "national-edit", `{"version":1,"name":"Second synthetic child","nationalId":"32305010112347","phone":"01022222222","duplicateConfirmed":true}`), 409)
	var count int
	a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM patients WHERE national_id='32305010112347'`).Scan(&count)
	if count != 1 {
		t.Fatal("duplicate national ID persisted", count)
	}
	fileStatus(t, fileJSON(t, a, actor, "POST", "/api/v1/staff/patients/national-id-check", "national-own-check", `{"nationalId":"32305010112347","patientId":"`+owner+`"}`), 200)
}

func TestNationalIDCheckAllowsCreationWithoutReadingPatientDetails(t *testing.T) {
	a := testApp(t)
	execFixture(t, a, `INSERT INTO patients(id,name,dob,national_id,created_at) VALUES('private-owner','Private synthetic name','2023-05-01','32305010112347','now')`)
	creator := fileActor(t, a, "id-create-only", "staff", []string{"patients.create"})
	out := fileJSON(t, a, creator, "POST", "/api/v1/staff/patients/national-id-check", "check-used", `{"nationalId":"32305010112347"}`)
	fileStatus(t, out, 409)
	if strings.Contains(out.Body.String(), "Private synthetic name") || strings.Contains(out.Body.String(), "private-owner") {
		t.Fatal("another patient's identity leaked", out.Body.String())
	}
	fileStatus(t, fileJSON(t, a, creator, "POST", "/api/v1/staff/patients/national-id-check", "check-unused", `{"nationalId":"32305010112357"}`), 200)
	fileStatus(t, fileJSON(t, a, creator, "POST", "/api/v1/staff/patients/national-id-check", "check-owner-no-edit", `{"nationalId":"32305010112347","patientId":"private-owner"}`), 403)
	reader := fileActor(t, a, "id-read-only", "staff", []string{"patients.read"})
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/patients/national-id-check", "reader-check", `{"nationalId":"32305010112347"}`), 403)
	fileStatus(t, fileJSON(t, a, fileClient{}, "POST", "/api/v1/staff/patients/national-id-check", "no-session", `{"nationalId":"32305010112347"}`), 401)
}
