package operations

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

const mergePToQ = `{"targetId":"q","version":1,"reason":"Verified same child","bindingResolutions":[{"bindingId":"b","action":"retain-source","reason":"Original proof stays at source"}]}`

func mergeRequest(h *harness, method, path, body, key, token string, permissions []string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
	r.Header.Set("Idempotency-Key", key)
	if token != "" {
		r.Header.Set("X-Merge-Review", token)
	}
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	return w
}
func mergePreview(t *testing.T, h *harness) map[string]any {
	t.Helper()
	w := mergeRequest(h, "GET", "patients/p/merge-preview?targetId=q", "", "", "", []string{"patients.read", "patients.merge"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var v struct {
		Data map[string]any `json:"data"`
	}
	json.Unmarshal(w.Body.Bytes(), &v)
	return v.Data
}
func TestMergePreviewDoesNotExposeFinancialOrGuardianIdentityFields(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE users SET identity='SECRET-ID',phone='01011111111',username='SECRET-LOGIN' WHERE id='g'`)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "preview-book")
	_ = id
	w := mergeRequest(h, "GET", "patients/p/merge-preview?targetId=q", "", "", "", []string{"patients.read", "patients.merge"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, hidden := range []string{"SECRET-ID", "SECRET-LOGIN", "guardianId", "priceMinor", "password", "permissions"} {
		if strings.Contains(w.Body.String(), hidden) {
			t.Fatal("private preview field", hidden, w.Body.String())
		}
	}
	data := mergePreview(t, h)
	if len(data["bindingDecisions"].([]any)) != 1 || len(data["activeAppointments"].([]any)) != 1 || data["reviewToken"] == "" {
		t.Fatal(data)
	}
	for _, p := range [][]string{{"patients.read"}, {"patients.merge"}} {
		w = mergeRequest(h, "GET", "patients/p/merge-preview?targetId=q", "", "", "", p)
		if w.Code != 403 {
			t.Fatal("AND preview", p, w.Code)
		}
	}
}
func TestMergeRejectsTwoOpenVisitsTransactionally(t *testing.T) {
	h := setup(t)
	mergeWalkin(t, h, "p", "source-arrival")
	mergeWalkin(t, h, "q", "target-arrival")
	preview := mergePreview(t, h)
	if len(preview["conflicts"].([]any)) == 0 {
		t.Fatal("preview missed open visits")
	}
	h.post("patients/p/merge", mergePToQ, "two-open", 409)
	var n int
	for _, q := range []string{`SELECT count(*) FROM merges`, `SELECT count(*) FROM registry_history WHERE body LIKE '%merge%'`, `SELECT count(*) FROM patients WHERE id='p' AND canonical_id IS NOT NULL`, `SELECT count(*) FROM bindings WHERE id='b' AND revoked_at IS NOT NULL`, `SELECT count(*) FROM outbox WHERE action='patient.merge'`} {
		h.db.QueryRow(q).Scan(&n)
		if n != 0 {
			t.Fatal("partial mutation", q, n)
		}
	}
}
func TestMergePreviewReviewChangesAndReceiptReplay(t *testing.T) {
	h := setup(t)
	token := mergePreview(t, h)["reviewToken"].(string)
	h.db.Exec(`UPDATE patients SET version=version+1,address='Updated address' WHERE id='q'`)
	w := mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "review-old", token, []string{"patients.read", "patients.merge"})
	if w.Code != 409 || !strings.Contains(w.Body.String(), "merge_review_changed") {
		t.Fatal(w.Code, w.Body.String())
	}
	token = mergePreview(t, h)["reviewToken"].(string)
	w = mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "review-current", token, []string{"patients.read", "patients.merge"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	w = mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "review-current", token, []string{"patients.read", "patients.merge"})
	if w.Code != 200 {
		t.Fatal("exact replay", w.Code, w.Body.String())
	}
	h.db.Exec(`UPDATE users SET permissions='["patients.merge"]' WHERE id='s'`)
	w = mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "review-current", token, []string{"patients.read", "patients.merge"})
	if w.Code != 403 {
		t.Fatal("stored authority replay", w.Code, w.Body.String())
	}
}
func TestMergeSourceAppointmentRemainsAttendable(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "source-book")
	h.post("patients/p/merge", mergePToQ, "merge", 200)
	v := arrival(t, h, "q", id, "source-attendance")
	if v["patientId"] != "p" {
		t.Fatal(v)
	}
	var original string
	for _, q := range []string{`SELECT patient_id FROM appointments WHERE id=?`, `SELECT patient_id FROM visits WHERE appointment_id=?`, `SELECT patient_id FROM charges WHERE appointment_id=?`} {
		if err := h.db.QueryRow(q, id).Scan(&original); err != nil || original != "p" {
			t.Fatal(q, original, err)
		}
	}
}
func TestMergeMultipleStageAliasesPreserveOriginalVisitAndPayment(t *testing.T) {
	h := setup(t)
	v := mergeWalkin(t, h, "p", "source-arrival")
	visit := v["id"].(string)
	h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('z','Reference','2026-10-06T08:00:00Z')`)
	h.db.Exec(`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,reference,actor_id,created_at) VALUES('source-payment','p',?,'cash',10000,'MERGE-SYNTHETIC','s','2026-10-06T09:00:00Z')`, visit)
	h.post("patients/p/merge", mergePToQ, "first", 200)
	h.post("patients/q/merge", `{"targetId":"z","version":1,"reason":"Second verified alias","bindingResolutions":[]}`, "second", 200)
	for _, table := range []string{"visits", "payments"} {
		var p string
		if err := h.db.QueryRow("SELECT patient_id FROM " + table + " LIMIT 1").Scan(&p); err != nil || p != "p" {
			t.Fatal(table, p, err)
		}
	}
	code, out := h.call("staff", "GET", "visits?patientId=z", "", "")
	if code != 200 || out["data"].([]any)[0].(map[string]any)["patientId"] != "p" {
		t.Fatal(code, out)
	}
}
func TestMergeConcurrentAliasArrivalsHaveOneWinner(t *testing.T) {
	h := setup(t)
	h.post("patients/p/merge", mergePToQ, "merge", 200)
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i, p := range []string{"p", "q"} {
		wg.Add(1)
		go func(i int, p string) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "visits", fmt.Sprintf(`{"patientId":%q,"visitType":"consult","priority":"normal","slotAt":"2026-10-06T12:00:00+03:00"}`, p), fmt.Sprintf("merge-arrive-%d", i))
			statuses <- code
		}(i, p)
	}
	wg.Wait()
	close(statuses)
	wins := 0
	for code := range statuses {
		if code == 200 {
			wins++
		} else if code != 409 {
			t.Fatal(code)
		}
	}
	if wins != 1 {
		t.Fatal("arrivals", wins)
	}
	var n int
	h.db.QueryRow(`SELECT count(*) FROM visits`).Scan(&n)
	if n != 1 {
		t.Fatal(n)
	}
}

func mergeWalkin(t *testing.T, h *harness, p, key string) map[string]any {
	t.Helper()
	slot := "2026-10-06T12:00:00+03:00"
	if p == "q" {
		slot = "2026-10-06T13:00:00+03:00"
	}
	return h.post("visits", fmt.Sprintf(`{"patientId":%q,"visitType":"consult","priority":"normal","slotAt":%q}`, p, slot), key, 200)["data"].(map[string]any)
}
