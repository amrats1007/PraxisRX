package clinic

import (
	"context"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"testing"
)

func taskReader(h *harness, path string) (int, map[string]any, string) {
	r := httptest.NewRequest("GET", "/api/v1/staff/"+path, nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"tasks.manage"}}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out, w.Header().Get("X-Has-More")
}
func taskReadSource(t *testing.T, h *harness) string {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:00:00Z','s','2026-10-06T08:20:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","instructions":"Review breathing","targetDate":"2026-10-07"}}`, "read-source")
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "read-sign", 200)
	var task string
	h.db.QueryRow("SELECT id FROM tasks WHERE record_id=? AND kind='followup'", id).Scan(&task)
	if task == "" {
		t.Fatal("no source task")
	}
	return task
}
func TestAssistantTaskReadProjectsOnlyOwnedSourceAndCurrentLinkedAppointment(t *testing.T) {
	h := setup(t)
	id := taskReadSource(t, h)
	code, out, _ := taskReader(h, "tasks/"+id)
	if code != 200 {
		t.Fatal(code, out)
	}
	task := out["data"].(map[string]any)
	source := task["source"].(map[string]any)
	if task["patientName"] != "Child" || source["targetDate"] != "2026-10-07" || source["doctorName"] != "Staff" || source["signedBy"] != "s" || task["bookingEligible"] != true {
		t.Fatal(task)
	}
	if _, ok := task["records"]; ok {
		t.Fatal("unrelated clinical records", task)
	}
	for _, q := range []string{`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('linked','p','2026-10-07T08:00:00Z','2026-10-07T08:20:00Z','exam','normal','staff',1000,'s','2026-10-06T08:30:00Z')`, `INSERT INTO task_appointments(id,task_id,task_version,source_patient_id,source_visit_id,record_id,appointment_id,appointment_patient_id,booking_actor_id,active,created_at) SELECT 'link',id,version,patient_id,visit_id,record_id,'linked','p','s',1,'2026-10-06T08:30:00Z' FROM tasks WHERE id='` + id + `'`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	code, out, _ = taskReader(h, "tasks/"+id)
	if code != 200 || out["data"].(map[string]any)["activeAppointment"].(map[string]any)["status"] != "scheduled" {
		t.Fatal(code, out)
	}
	h.db.Exec("UPDATE appointments SET status='cancelled',version=version+1 WHERE id='linked'")
	_, out, _ = taskReader(h, "tasks/"+id)
	if out["data"].(map[string]any)["activeAppointment"].(map[string]any)["status"] != "cancelled" {
		t.Fatal("stale receipt used as current", out)
	}
	code, _, _ = taskReader(h, "tasks/missing/history")
	if code != 404 {
		t.Fatal("missing task history", code)
	}
}
func TestAssistantTaskFiltersBeforePaginationAndKeepsVagueTimeframeUndated(t *testing.T) {
	h := setup(t)
	id := taskReadSource(t, h)
	if _, err := h.db.Exec(`INSERT INTO tasks(id,patient_id,title,kind,body,created_at) VALUES('generic','p','Call','call','{}','2026-10-06T10:00:00Z'),('vague','p','Vague','followup','{"instructions":"Review","timeframe":"after recovery"}','2026-10-06T11:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, out, more := taskReader(h, "tasks?kind=followup&due=upcoming&limit=1")
	if code != 200 || more != "false" || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != id {
		t.Fatal(code, out, more)
	}
	_, out, _ = taskReader(h, "tasks?kind=call&limit=1")
	if len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != "generic" {
		t.Fatal(out)
	}
	for _, query := range []string{"due=invalid", "status=unknown", "limit=0"} {
		code, _, _ = taskReader(h, "tasks?"+query)
		if code != 400 {
			t.Fatal(query, code)
		}
	}
	code, out, _ = taskReader(h, "tasks/"+id+"/history?limit=1")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["event"] != "created" {
		t.Fatal(code, out)
	}
}

func TestAssistantTaskReviewReadsTrustedPredecessorHistoryAndSource(t *testing.T) {
	h := setup(t)
	id := taskReadSource(t, h)
	var record string
	h.db.QueryRow("SELECT record_id FROM tasks WHERE id=?", id).Scan(&record)
	if _, err := h.db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('linked','p','2026-10-07T08:00:00Z','2026-10-07T08:20:00Z','exam','normal','staff',1000,'s','2026-10-06T08:30:00Z')`); err != nil {
		t.Fatal(err)
	}
	ctx := core.WithActor(context.Background(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}})
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = New(h.e).CompleteTaskBookingTx(ctx, tx, id, "linked"); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	revision := h.create("records/"+record+"/amend", `{"version":2,"reason":"Changed recommendation","body":{"type":"review","instructions":"New recommendation","targetDate":"2026-10-08"}}`, "read-revision")
	h.expect("staff", "records/"+revision+"/sign", `{"version":1}`, "read-revision-sign", 200)
	var review string
	h.db.QueryRow("SELECT id FROM tasks WHERE kind='followup_review' AND status='pending'").Scan(&review)
	if review == "" {
		t.Fatal("missing review task")
	}
	code, out, _ := taskReader(h, "tasks/"+review)
	if code != 200 {
		t.Fatal(code, out)
	}
	task := out["data"].(map[string]any)
	if task["historyTaskId"] != id || task["activeAppointment"].(map[string]any)["id"] != "linked" || task["source"].(map[string]any)["instructions"] != "New recommendation" {
		t.Fatal(task)
	}
	code, out, _ = taskReader(h, "tasks/"+review+"/history?limit=25")
	if code != 200 {
		t.Fatal(code, out)
	}
	seen := false
	for _, row := range out["data"].([]any) {
		r := row.(map[string]any)
		if r["event"] == "source_review" {
			seen = true
			if r["appointmentStatus"] != "scheduled" || r["reviewRecordId"] != revision {
				t.Fatal(r)
			}
		}
	}
	if !seen {
		t.Fatal("missing predecessor review history", out)
	}
	h.db.Exec("UPDATE appointments SET status='cancelled',version=version+1 WHERE id='linked'")
	_, out, _ = taskReader(h, "tasks/"+review+"/history")
	for _, row := range out["data"].([]any) {
		r := row.(map[string]any)
		if r["appointmentId"] == "linked" && r["appointmentStatus"] != "cancelled" {
			t.Fatal("historical receipt presented as current", r)
		}
	}
}
