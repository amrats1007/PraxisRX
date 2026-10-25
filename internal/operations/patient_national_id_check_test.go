package operations

import (
	"fmt"
	"strings"
	"testing"
)

func TestNationalIDCheckRejectsRegisteredNumberBeforeSaving(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET national_id='32305010112347' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	for i, body := range []string{
		`{"nationalId":"٣٢٣٠٥٠١٠١١٢٣٤٧"}`,
		`{"nationalId":"32305010112347","patientId":"q"}`,
	} {
		code, out := h.call("staff", "POST", "patients/national-id-check", body, fmt.Sprint("check-", i))
		if code != 409 || out["error"].(map[string]any)["code"] != "duplicate_national_id" {
			t.Fatal("registered national ID was not rejected", code, out)
		}
		if strings.Contains(fmt.Sprint(out), "Child") || out["error"].(map[string]any)["details"] != nil {
			t.Fatal("identity check disclosed another patient's details", out)
		}
	}
	for i, body := range []string{
		`{"nationalId":"32305010112347","patientId":"p"}`,
		`{"nationalId":"32305010112357"}`,
		`{"nationalId":""}`,
	} {
		code, out := h.call("staff", "POST", "patients/national-id-check", body, fmt.Sprint("available-", i))
		if code != 200 || out["data"].(map[string]any)["available"] != true {
			t.Fatal("unused or own ID was rejected", code, out)
		}
	}
	var count, commands int
	h.db.QueryRow(`SELECT COUNT(*) FROM patients`).Scan(&count)
	h.db.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&commands)
	if count != 2 || commands != 0 {
		t.Fatal("identity check wrote patient or command data", count, commands)
	}
}

func TestNationalIDCheckHonorsMergedIdentityAndIndependentOwners(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET national_id='32305010112347',canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "POST", "patients/national-id-check", `{"nationalId":"32305010112347","patientId":"q"}`, "merged-own")
	if code != 200 {
		t.Fatal("merged alias no longer belongs to surviving identity", code, out)
	}
	h.post("patients", `{"name":"Different child","nationalId":"32305010112347","phone":"01099999999","duplicateConfirmed":true}`, "merged-other", 409)
	if _, err := h.db.Exec(`INSERT INTO patients(id,name,dob,national_id,created_at) VALUES('legacy-other','Legacy other','2023-05-01','32305010112347','now')`); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "POST", "patients/national-id-check", `{"nationalId":"32305010112347","patientId":"q"}`, "legacy-other-owner")
	if code != 409 {
		t.Fatal("legacy duplicate in another file was ignored", code, out)
	}
}
