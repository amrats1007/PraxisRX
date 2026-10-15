package operations

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
	"time"
)

func agePatientBody(t *testing.T, extra map[string]any) string {
	t.Helper()
	body := map[string]any{"name": "Age child", "gender": "female", "phone": "01012345678"}
	for key, value := range extra {
		body[key] = value
	}
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestPatientAgeCreatesCalendarClampedEstimatedDOB(t *testing.T) {
	for _, tc := range []struct {
		name, asOf, want    string
		years, months, days int
	}{
		{"newborn", "2026-10-06", "2026-10-06", 0, 0, 0},
		{"infant days", "2026-10-06", "2026-09-22", 0, 0, 14},
		{"combined", "2026-10-06", "2024-07-02", 2, 3, 4},
		{"month end leap", "2024-03-31", "2024-02-29", 0, 1, 0},
		{"year leap", "2024-02-29", "2023-02-28", 1, 0, 0},
		{"clamp then days", "2024-03-31", "2024-02-28", 0, 1, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			age := map[string]any{"years": tc.years, "months": tc.months, "days": tc.days, "asOf": tc.asOf}
			body := agePatientBody(t, map[string]any{"age": age})
			out := h.post("patients", body, "age-create", 200)["data"].(map[string]any)
			if out["dob"] != tc.want || out["dobEstimated"] != true {
				t.Fatalf("expected estimated DOB %s, got %v", tc.want, out)
			}
			id := out["id"].(string)
			code, read := h.call("staff", "GET", "patients/"+id, "", "")
			if code != 200 || read["data"].(map[string]any)["dobEstimated"] != true {
				t.Fatalf("estimated provenance missing on read: %d %v", code, read)
			}
			var raw string
			if err := h.db.QueryRow("SELECT body FROM registry_history WHERE patient_id=?", id).Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var history map[string]any
			if err := json.Unmarshal([]byte(raw), &history); err != nil {
				t.Fatal(err)
			}
			snapshot := history["snapshot"].(map[string]any)
			if snapshot["age"].(map[string]any)["asOf"] != tc.asOf {
				t.Fatalf("reported age origin missing: %v", history)
			}
		})
	}
}

func TestPatientAgeValidatesInputAndCairoReferenceDay(t *testing.T) {
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 5, 21, 30, 0, 0, time.UTC) }
	valid := map[string]any{"years": 0, "months": 0, "days": 0, "asOf": "2026-10-06"}
	h.post("patients", agePatientBody(t, map[string]any{"age": valid}), "cairo-age", 200)
	for i, age := range []map[string]any{
		{"years": -1, "asOf": "2026-10-06"},
		{"years": 151, "asOf": "2026-10-06"},
		{"months": 12, "asOf": "2026-10-06"},
		{"days": 32, "asOf": "2026-10-06"},
		{"months": 1.5, "asOf": "2026-10-06"},
		{"years": 1},
		{"years": 0, "asOf": "2026-10-07"},
		{"years": 0, "asOf": "1899-12-31"},
		{"years": 1, "asOf": "1900-01-01"},
		{"years": 0, "asOf": "2026-02-30"},
	} {
		body := agePatientBody(t, map[string]any{"age": age})
		code, out := h.call("staff", "POST", "patients", body, fmt.Sprintf("invalid-age-%d", i))
		if code != 400 {
			t.Fatalf("invalid age %v accepted: %d %v", age, code, out)
		}
	}
	code, out := h.call("staff", "POST", "patients", agePatientBody(t, map[string]any{"dob": "2026-01-01", "age": valid}), "both-age-dob")
	if code != 400 {
		t.Fatalf("conflicting age and DOB accepted: %d %v", code, out)
	}
}

func TestPatientAgeReplayRetainsOriginalDOBAcrossCairoMidnight(t *testing.T) {
	h := setup(t)
	body := agePatientBody(t, map[string]any{"age": map[string]any{"days": 1, "asOf": "2026-10-06"}})
	first := h.post("patients", body, "age-replay", 200)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	replay := h.post("patients", body, "age-replay", 200)
	if !reflect.DeepEqual(first, replay) || first["data"].(map[string]any)["dob"] != "2026-10-05" {
		t.Fatalf("age replay moved DOB: %v %v", first, replay)
	}
	var patients, history int
	h.db.QueryRow("SELECT COUNT(*) FROM patients WHERE name='Age child'").Scan(&patients)
	h.db.QueryRow("SELECT COUNT(*) FROM registry_history WHERE patient_id=?", first["data"].(map[string]any)["id"]).Scan(&history)
	if patients != 1 || history != 1 {
		t.Fatalf("replay created extra patient/history: %d %d", patients, history)
	}
}

func TestPatientAgeAmendmentPreservesLegacyProvenanceAndExactCorrection(t *testing.T) {
	h := setup(t)
	created := h.post("patients", agePatientBody(t, map[string]any{"age": map[string]any{"years": 2, "asOf": "2026-10-06"}}), "age-amend-create", 200)["data"].(map[string]any)
	id := created["id"].(string)
	for i, tc := range []struct {
		dob  string
		flag *bool
		want bool
	}{
		{"2024-10-06", nil, true},
		{"2024-10-06", new(bool), false},
		{"2024-10-05", nil, false},
	} {
		extra := map[string]any{"version": i + 1, "dob": tc.dob, "reason": "Reviewed demographics"}
		if tc.flag != nil {
			extra["dobEstimated"] = *tc.flag
		}
		code, out := h.call("staff", "PUT", "patients/"+id, agePatientBody(t, extra), fmt.Sprintf("age-amend-%d", i))
		if code != 200 || out["data"].(map[string]any)["dobEstimated"] != tc.want {
			t.Fatalf("amend %d lost provenance: %d %v", i, code, out)
		}
	}
	code, out := h.call("staff", "PUT", "patients/"+id, agePatientBody(t, map[string]any{"version": 4, "age": map[string]any{"months": 6, "asOf": "2026-10-06"}, "reason": "Family provided age"}), "age-amend-input")
	if code != 200 || out["data"].(map[string]any)["dob"] != "2026-04-06" || out["data"].(map[string]any)["dobEstimated"] != true {
		t.Fatalf("age amendment not stored: %d %v", code, out)
	}
	var raw string
	if err := h.db.QueryRow("SELECT body FROM registry_history WHERE patient_id=? AND json_extract(body,'$.snapshot.age.asOf')='2026-10-06' AND json_extract(body,'$.action')='amend'", id).Scan(&raw); err != nil {
		t.Fatal("amendment did not retain reported age input:", err)
	}
	code, out = h.call("staff", "PUT", "patients/"+id, agePatientBody(t, map[string]any{"version": 5, "dob": "2026-04-05", "reason": "Family confirmed a different birth date"}), "age-amend-legacy-date-change")
	if code != 200 || out["data"].(map[string]any)["dobEstimated"] != false {
		t.Fatalf("legacy date correction retained unrelated estimated provenance: %d %v", code, out)
	}
}
