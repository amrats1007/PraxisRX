package operations

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestPatientDuplicateWarningReturnsMatchesAndAllowsExplicitConfirmation(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET national_id='32301010112347',address='Synthetic address',contacts='[{"name":"Synthetic contact","relationship":"Mother","phone":"01033333333"}]' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	body := `{"name":"Child","dob":"2023-01-01","gender":"female","phone":"01022222222"}`
	out := h.post("patients", body, "duplicate-first", 409)
	err := out["error"].(map[string]any)
	if err["message"] != "يوجد سجل محتمل التكرار." {
		t.Fatal(err)
	}
	matches := err["details"].(map[string]any)["matches"].([]any)
	if len(matches) != 1 || matches[0].(map[string]any)["id"] != "p" {
		t.Fatal("missing actual duplicate", matches)
	}
	match := matches[0].(map[string]any)
	if match["gender"] != "female" || match["address"] != "Synthetic address" || !strings.Contains(fmt.Sprint(match["contacts"]), "Synthetic contact") {
		t.Fatal("duplicate summary is missing patient-search details", match)
	}
	if matches[0].(map[string]any)["nationalId"] != "32301010112347" {
		t.Fatal("authorized duplicate summary omits the registered national ID")
	}
	confirmed := body[:len(body)-1] + `,"duplicateConfirmed":true}`
	first := h.post("patients", confirmed, "duplicate-confirmed", 200)
	replay := h.post("patients", confirmed, "duplicate-confirmed", 200)
	if first["data"].(map[string]any)["id"] != replay["data"].(map[string]any)["id"] {
		t.Fatal("confirmation replay created a second patient")
	}
	var count int
	h.db.QueryRow("SELECT COUNT(*) FROM patients WHERE name='Child'").Scan(&count)
	if count != 2 {
		t.Fatal("unexpected duplicate creation count", count)
	}
}

func TestDuplicateWarningRespectsReadPermission(t *testing.T) {
	h := setup(t)
	r := httptest.NewRequest("POST", "/api/v1/staff/patients", strings.NewReader(`{"name":"Child","dob":"2023-01-01","gender":"female","phone":"01022222222"}`))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"patients.create"}}))
	r.Header.Set("Idempotency-Key", "limited-duplicate-review")
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if w.Code != 409 {
		t.Fatal(w.Code, out)
	}
	matches := out["error"].(map[string]any)["details"].(map[string]any)["matches"].([]any)
	if len(matches) != 0 {
		t.Fatal("existing records disclosed without patient-read permission", matches)
	}
}

func TestNationalIDFindsDuplicateWithDifferentNameAndPhone(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec("UPDATE patients SET national_id='32305010112347' WHERE id='p'"); err != nil {
		t.Fatal(err)
	}
	out := h.post("patients", `{"name":"Different synthetic name","nationalId":"32305010112347","phone":"01099999999"}`, "national-duplicate", 409)
	if out["error"].(map[string]any)["code"] != "duplicate_national_id" {
		t.Fatal(out)
	}
}

func TestNationalIDCannotBeReusedByConfirmationOrUpdate(t *testing.T) {
	for _, extra := range []string{``, `,"duplicateConfirmed":true`, `,"duplicateReason":"different patient"`} {
		t.Run("create"+extra, func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`UPDATE patients SET national_id='32305010112347' WHERE id='p'`); err != nil {
				t.Fatal(err)
			}
			out := h.post("patients", `{"name":"Another child","nationalId":"٣٢٣٠٥٠١٠١١٢٣٤٧","phone":"01099999999"`+extra+`}`, "national-hard-duplicate", 409)
			if out["error"].(map[string]any)["code"] != "duplicate_national_id" {
				t.Fatal(out)
			}
			var count int
			h.db.QueryRow(`SELECT COUNT(*) FROM patients WHERE national_id='32305010112347'`).Scan(&count)
			if count != 1 {
				t.Fatal("duplicate national ID persisted", count)
			}
		})
	}
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET national_id='32305010112347' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "PUT", "patients/q", `{"version":1,"name":"Other child","dob":"2023-01-01","gender":"female","phone":"01099999999","nationalId":"32305010112347","duplicateConfirmed":true}`, "national-update-conflict")
	if code != 409 || out["error"].(map[string]any)["code"] != "duplicate_national_id" {
		t.Fatal("update reused another patient's national ID", code, out)
	}
	var nationalID string
	var version int
	if err := h.db.QueryRow(`SELECT national_id,version FROM patients WHERE id='q'`).Scan(&nationalID, &version); err != nil {
		t.Fatal(err)
	}
	if nationalID != "" || version != 1 {
		t.Fatal("rejected update changed the patient", nationalID, version)
	}
	code, out = h.call("staff", "PUT", "patients/p", `{"version":1,"name":"Child","dob":"2023-01-01","gender":"female","phone":"01022222222","nationalId":"32305010112347"}`, "national-own-update")
	if code != 200 {
		t.Fatal("own national ID could not be retained", code, out)
	}
}

func TestPatientNationalIdAutofillPersistenceAndOptionalUpdates(t *testing.T) {
	h := setup(t)
	out := h.post("patients", `{"name":"National identity synthetic","nationalId":"٣٢٣٠٥٠١٠١١٢٣٤٧","phone":"01033333333"}`, "national-create", 200)
	p := out["data"].(map[string]any)
	if p["nationalId"] != "32305010112347" || p["dob"] != "2023-05-01" || p["gender"] != "female" || p["dobEstimated"] == true {
		t.Fatal("national identity did not populate patient fields", p)
	}
	body := map[string]any{"name": p["name"], "dob": p["dob"], "gender": p["gender"], "phone": p["phone"], "version": 1, "reason": "update address", "address": "Synthetic address"}
	encoded, _ := json.Marshal(body)
	code, updated := h.call("staff", "PUT", "patients/"+p["id"].(string), string(encoded), "national-legacy-update")
	if code != 200 || updated["data"].(map[string]any)["nationalId"] != p["nationalId"] {
		t.Fatal("legacy update cleared national ID", code, updated)
	}
	body["version"], body["nationalId"] = 2, ""
	encoded, _ = json.Marshal(body)
	code, cleared := h.call("staff", "PUT", "patients/"+p["id"].(string), string(encoded), "national-clear")
	if code != 200 || cleared["data"].(map[string]any)["nationalId"] != "" {
		t.Fatal("optional national ID could not be cleared", code, cleared)
	}
}

func TestNationalIDSurvivesMergedPatientIdentity(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET national_id='32305010112347',canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "PUT", "patients/q", `{"version":1,"name":"Canonical child","dob":"2023-01-01","gender":"female","phone":"01099999999","nationalId":"32305010112347"}`, "national-canonical-update")
	if code != 200 {
		t.Fatal("same merged patient cannot retain its national ID", code, out)
	}
	h.post("patients", `{"name":"Different child","phone":"01088888888","nationalId":"32305010112347","duplicateConfirmed":true}`, "national-other-after-merge", 409)
}

func TestPatientNationalIdRejectsIncompleteImpossibleAndFutureDates(t *testing.T) {
	for i, id := range []string{"32305", "32302300112347", "30102290112347", "33005010112347", "x2305010112347"} {
		t.Run(id, func(t *testing.T) {
			h := setup(t)
			body := fmt.Sprintf(`{"name":"Invalid identity synthetic","nationalId":%q,"dob":"2023-01-01","gender":"female","phone":"01044444444"}`, id)
			out := h.post("patients", body, fmt.Sprintf("invalid-national-%d", i), 400)
			if out["error"].(map[string]any)["code"] != "invalid_national_id" {
				t.Fatal(out)
			}
		})
	}
}

func TestNationalIDDecodesPreviousCenturyAndLeapDay(t *testing.T) {
	for _, sample := range []struct{ id, dob, gender string }{
		{"28506150112357", "1985-06-15", "male"},
		{"30002290112347", "2000-02-29", "female"},
	} {
		t.Run(sample.id, func(t *testing.T) {
			h := setup(t)
			out := h.post("patients", fmt.Sprintf(`{"name":"Synthetic ID decoding","nationalId":%q,"phone":"01033333333"}`, sample.id), "national-decode", 200)
			patient := out["data"].(map[string]any)
			if patient["dob"] != sample.dob || patient["gender"] != sample.gender {
				t.Fatal(patient)
			}
		})
	}
}

func TestPatientUpdateWithoutReasonRetainsHistory(t *testing.T) {
	h := setup(t)
	body := `{"version":1,"name":"Child","dob":"2023-01-01","gender":"female","phone":"01022222222","address":"Updated address"}`
	code, out := h.call("staff", "PUT", "patients/p", body, "patient-update-without-reason")
	if code != 200 {
		t.Fatal("patient update without a reason was rejected", code, out)
	}
	patient := out["data"].(map[string]any)
	if patient["address"] != "Updated address" || patient["version"] != float64(2) {
		t.Fatal("patient update was not persisted", patient)
	}
	var actor, before, after, reason string
	if err := h.db.QueryRow(`SELECT actor_id,json_extract(body,'$.original.address'),json_extract(body,'$.snapshot.address'),json_extract(body,'$.reason') FROM registry_history WHERE patient_id='p' AND json_extract(body,'$.action')='amend'`).Scan(&actor, &before, &after, &reason); err != nil {
		t.Fatal(err)
	}
	if actor != "s" || before != "" || after != "Updated address" || reason != "" {
		t.Fatalf("patient amendment history was not retained: %q %q %q %q", actor, before, after, reason)
	}
}
