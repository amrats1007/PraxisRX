package operations

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/identity"
	"net/url"
	"regexp"
	"strings"
	"testing"
)

func numericPatientNumber(t *testing.T, patient map[string]any) string {
	t.Helper()
	number, ok := patient["patientNumber"].(string)
	if !ok || !regexp.MustCompile(`^[0-9]+$`).MatchString(number) {
		t.Fatalf("patientNumber must be a decimal identifier string: %v", patient)
	}
	return number
}

func TestPatientNumbersExactReferenceRanksBeforeMoreThanOnePageOfPhoneMatches(t *testing.T) {
	h := setup(t)
	tx, err := h.db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if err = identity.RefreshPatientSearch(t.Context(), tx, "p"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 55; i++ {
		id := fmt.Sprintf("newer-phone-%02d", i)
		if _, err = tx.Exec(`INSERT INTO patients(id,name,phone,created_at) VALUES(?,?,'01011111111','2026-10-07T09:00:00Z')`, id, id); err != nil {
			t.Fatal(err)
		}
		if err = identity.RefreshPatientSearch(t.Context(), tx, id); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	var number string
	if err = h.db.QueryRow(`SELECT CAST(number AS TEXT) FROM patient_numbers WHERE patient_id='p'`).Scan(&number); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "patients?limit=50&search="+url.QueryEscape(number), "", "")
	if code != 200 || len(out["data"].([]any)) != 50 || out["data"].([]any)[0].(map[string]any)["id"] != "p" {
		t.Fatal("exact numeric reference buried by phone matches", code, out)
	}
	code, out = h.call("staff", "GET", "patients?limit=50&search=01011111111", "", "")
	if code != 200 || len(out["data"].([]any)) != 50 || out["data"].([]any)[0].(map[string]any)["id"] != "newer-phone-54" {
		t.Fatal("phone search fallback changed", code, out)
	}
	if _, err = h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	tx, err = h.db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if err = identity.RefreshPatientSearch(t.Context(), tx, "p"); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "GET", "patients?limit=50&search="+url.QueryEscape(number), "", "")
	if code != 200 || out["data"].([]any)[0].(map[string]any)["id"] != "q" {
		t.Fatal("exact merged numeric alias not prioritized", code, out)
	}
}

func TestPatientNumbersCreateReadSearchAndMergedAlias(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE sqlite_sequence SET seq=900000000 WHERE name='patient_numbers'`); err != nil {
		t.Fatal(err)
	}
	created := h.post("patients", `{"name":"Numeric Child","dob":"2024-01-01","gender":"male","phone":"01234567890"}`, "numeric-create", 200)["data"].(map[string]any)
	id := created["id"].(string)
	number := numericPatientNumber(t, created)
	if created["canonicalPatientNumber"] != number {
		t.Fatal("unmerged canonical number differs", created)
	}
	replayed := h.post("patients", `{"name":"Numeric Child","dob":"2024-01-01","gender":"male","phone":"01234567890"}`, "numeric-create", 200)["data"].(map[string]any)
	if replayed["id"] != id || numericPatientNumber(t, replayed) != number {
		t.Fatal("replay changed patient identity", replayed)
	}
	if !strings.Contains(id, "-") {
		t.Fatal("internal identity was replaced", id)
	}
	code, out := h.call("staff", "GET", "patients/"+id, "", "")
	if code != 200 || numericPatientNumber(t, out["data"].(map[string]any)) != number {
		t.Fatal(code, out)
	}
	var arabic strings.Builder
	for _, digit := range number {
		arabic.WriteRune('٠' + digit - '0')
	}
	for _, term := range []string{number, arabic.String()} {
		code, out = h.call("staff", "GET", "patients?search="+url.QueryEscape(term), "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		found := false
		for _, item := range out["data"].([]any) {
			if item.(map[string]any)["id"] == id {
				found = true
				if numericPatientNumber(t, item.(map[string]any)) != number {
					t.Fatal(item)
				}
			}
		}
		if !found {
			t.Fatal("numeric search failed", term, out)
		}
	}
	source := h.post("patients", `{"name":"Numeric Alias","dob":"2024-02-01","gender":"male","phone":"01222222222"}`, "numeric-alias", 200)["data"].(map[string]any)
	aliasNumber := numericPatientNumber(t, source)
	h.post("patients/"+source["id"].(string)+"/merge", fmt.Sprintf(`{"targetId":%q,"version":1,"reason":"verified","bindingResolutions":[]}`, id), "numeric-merge", 200)
	code, out = h.call("staff", "GET", "patients?search="+url.QueryEscape(aliasNumber), "", "")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != id {
		t.Fatal("merged numeric alias not searchable", code, out)
	}
	code, out = h.call("staff", "GET", "patients/"+source["id"].(string), "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	merged := out["data"].(map[string]any)
	if numericPatientNumber(t, merged) != aliasNumber || merged["canonicalPatientNumber"] != number {
		t.Fatal("source and canonical reference conflated", merged)
	}
}

func TestPatientNumbersReceptionReferencesUseCanonicalNumber(t *testing.T) {
	h := setup(t)
	code, out := h.call("staff", "GET", "patients/p", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	number := numericPatientNumber(t, out["data"].(map[string]any))
	booking := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "numeric-book", 200)["data"].(map[string]any)
	if numericPatientNumber(t, booking) != number {
		t.Fatal(booking)
	}
	visit := h.post("visits", `{"patientId":"p","slotAt":"2026-10-06T14:00:00+03:00","visitType":"consult","priority":"normal"}`, "numeric-visit", 200)["data"].(map[string]any)
	if numericPatientNumber(t, visit) != number {
		t.Fatal(visit)
	}
	code, out = h.call("staff", "GET", "reception/day", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	for _, item := range out["data"].(map[string]any)["rows"].([]any) {
		row := item.(map[string]any)
		if row["canonicalPatientId"] == "p" && numericPatientNumber(t, row) != number {
			t.Fatal(row)
		}
	}
	code, out = h.call("staff", "GET", "appointments?day=2026-10-06&status=all", "", "")
	if code != 200 || len(out["data"].([]any)) == 0 {
		t.Fatal(code, out)
	}
	if numericPatientNumber(t, out["data"].([]any)[0].(map[string]any)) != number {
		t.Fatal(out)
	}
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "GET", "patients/q", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	canonical := numericPatientNumber(t, out["data"].(map[string]any))
	if canonical == number {
		t.Fatal("merge fixture must have distinct source and canonical numbers")
	}
	code, out = h.call("staff", "GET", "reception/day", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	queueRows := out["data"].(map[string]any)["rows"].([]any)
	if len(queueRows) == 0 {
		t.Fatal("merged patient disappeared from reception", out)
	}
	for _, item := range queueRows {
		row := item.(map[string]any)
		if row["patientId"] != "p" || row["canonicalPatientId"] != "q" || numericPatientNumber(t, row) != number || row["canonicalPatientNumber"] != canonical {
			t.Fatal("queue conflated source and canonical reference", row)
		}
	}
	code, out = h.call("staff", "GET", "appointments?day=2026-10-06&status=all", "", "")
	if code != 200 || len(out["data"].([]any)) == 0 {
		t.Fatal(code, out)
	}
	for _, item := range out["data"].([]any) {
		row := item.(map[string]any)
		if row["patientId"] != "p" || row["canonicalPatientId"] != "q" || numericPatientNumber(t, row) != number || row["canonicalPatientNumber"] != canonical {
			t.Fatal("booking conflated source and canonical reference", row)
		}
	}
	code, out = h.call("guardian", "GET", "children", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	children := out["data"].(map[string]any)["patients"].([]any)
	if len(children) != 1 {
		t.Fatal(out)
	}
	child := children[0].(map[string]any)
	if child["id"] != "p" || numericPatientNumber(t, child) != number || child["canonicalPatientNumber"] != canonical {
		t.Fatal("guardian child lost exact bound source reference", child)
	}
}

func TestPatientNumbersBookingRequestRetainsSourceReferenceAfterMerge(t *testing.T) {
	h := setup(t)
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal"}`, "numeric-request")
	if code != 200 {
		t.Fatal(code, out)
	}
	request := out["data"].(map[string]any)
	number := numericPatientNumber(t, request)
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "GET", "booking-requests/"+request["id"].(string), "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	request = out["data"].(map[string]any)
	if request["patientId"] != "p" || numericPatientNumber(t, request) != number || request["canonicalPatientNumber"] == number {
		t.Fatal("booking request source number changed to canonical", request)
	}
}
