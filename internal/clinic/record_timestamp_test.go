package clinic

import (
	"testing"
	"time"
)

func TestClinicalRecordTimestampsFollowServerSaveTimeAndRetainRevisions(t *testing.T) {
	h := setup(t)
	now := time.Date(2026, 10, 6, 9, 4, 0, 0, time.UTC)
	h.e.Now = func() time.Time { return now }
	planBody := `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"First plan"}}`
	plan := h.create("records", planBody, "timed-plan")
	wantPlan := now.Format(time.RFC3339)
	now = now.Add(13 * time.Minute)
	followup := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","targetDate":"2026-10-07"}}`, "timed-followup")
	wantFollowup := now.Format(time.RFC3339)
	now = now.Add(5 * time.Minute)
	revision := h.update("records/"+plan, `{"version":1,"body":{"instructions":"Corrected plan"}}`, "timed-plan-revision")
	wantRevision := now.Format(time.RFC3339)
	for id, want := range map[string]string{plan: wantPlan, followup: wantFollowup, revision: wantRevision} {
		var stored string
		if err := h.db.QueryRow("SELECT created_at FROM records WHERE id=?", id).Scan(&stored); err != nil || stored != want {
			t.Fatalf("stored timestamp: got %q, want %q, err=%v", stored, want, err)
		}
		code, out := h.call("staff", "GET", "records/"+id, "", "")
		if code != 200 || out["data"].(map[string]any)["createdAt"] != want {
			t.Fatalf("read timestamp: code=%d, body=%v, want=%q", code, out, want)
		}
	}
	// A retried save retains the original timestamp instead of using retry time.
	now = now.Add(5 * time.Minute)
	code, out := h.call("staff", "POST", "records", planBody, "timed-plan")
	if code != 200 || out["data"].(map[string]any)["createdAt"] != wantPlan {
		t.Fatalf("retry changed original recording time: code=%d, body=%v", code, out)
	}
}

func TestTestResultTimestampsRetainRequestAndEachResultSave(t *testing.T) {
	h := setup(t)
	now := time.Date(2026, 10, 6, 9, 4, 0, 0, time.UTC)
	h.e.Now = func() time.Time { return now }
	order := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"Blood count","category":"laboratory"}`, "timed-order")
	requested := now.Format(time.RFC3339)
	for i, body := range []string{`{"version":1,"result":{"text":"First result"}}`, `{"version":2,"result":{"text":"Corrected result"},"reason":"Correction"}`} {
		now = now.Add(5 * time.Minute)
		code, out := h.call("staff", "POST", "test-orders/"+order+"/result", body, "timed-result-"+string(rune('a'+i)))
		if code != 200 {
			t.Fatal(code, out)
		}
		var resultTime string
		if err := h.db.QueryRow(`SELECT created_at FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? AND status='saved'`, order).Scan(&resultTime); err != nil || resultTime != now.Format(time.RFC3339) {
			t.Fatal("incorrect result save time", resultTime, err)
		}
	}
	var orderTime string
	var count int
	if err := h.db.QueryRow("SELECT created_at FROM test_orders WHERE id=?", order).Scan(&orderTime); err != nil || orderTime != requested {
		t.Fatal("result save changed request time", orderTime, err)
	}
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=?`, order).Scan(&count); err != nil || count != 2 {
		t.Fatal("result revision time history lost", count, err)
	}
}
