package operations

import (
	"context"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
)

func taskBookingFixture(t *testing.T) (*harness, string) {
	t.Helper()
	h := setup(t)
	for _, q := range []string{
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,status,created_at) VALUES('fv','p','consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'{}','post_consultation','2026-10-06T08:00:00Z')`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('fr','fv','2026-10-06T08:00:00Z','s','2026-10-06T08:20:00Z','s')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('follow','p','fv','followup','{"type":"review","instructions":"Return to review progress","targetDate":"2026-10-07","postTask":{"kind":"followup","title":"Coordinate review","instructions":"Return to review progress","targetDate":"2026-10-07"}}','signed','s','2026-10-06T08:20:00Z','s','2026-10-06T08:10:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	ctx := core.WithActor(context.Background(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}})
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = clinic.EmitPostTasks(ctx, tx, h.e, core.ActorFrom(ctx), "fv", false); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	var task string
	if err = h.db.QueryRow("SELECT id FROM tasks WHERE record_id='follow' AND kind='followup'").Scan(&task); err != nil {
		t.Fatal(err)
	}
	return h, task
}

const taskBookingBody = `{"version":1,"startAt":"2026-10-07T13:00:00+03:00","visitType":"consult","priority":"normal"}`

func taskBookingAppointment(t *testing.T, out map[string]any) string {
	t.Helper()
	return out["data"].(map[string]any)["appointment"].(map[string]any)["id"].(string)
}
func TestTaskBookingAtomicFailureLeavesTaskPending(t *testing.T) {
	h, task := taskBookingFixture(t)
	h.post("appointments", `{"patientId":"q","startAt":"2026-10-07T13:00:00+03:00","visitType":"consult","priority":"normal","source":"staff"}`, "occupied", 200)
	h.post("tasks/"+task+"/book", strings.Replace(taskBookingBody, `"visitType":"consult"`, `"visitType":"missing"`, 1), "failed", 400)
	var status string
	var version, links, commands int
	h.db.QueryRow("SELECT status,version FROM tasks WHERE id=?", task).Scan(&status, &version)
	h.db.QueryRow("SELECT COUNT(*) FROM task_appointments").Scan(&links)
	h.db.QueryRow("SELECT COUNT(*) FROM commands WHERE command_key='failed'").Scan(&commands)
	if status != "pending" || version != 1 || links != 0 || commands != 0 {
		t.Fatal(status, version, links, commands)
	}
}
func TestTaskBookingReplayReturnsSameAppointment(t *testing.T) {
	h, task := taskBookingFixture(t)
	path := "tasks/" + task + "/book"
	first := h.post(path, taskBookingBody, "book", 200)
	again := h.post(path, taskBookingBody, "book", 200)
	if !reflect.DeepEqual(first["data"], again["data"]) {
		t.Fatal("replay changed receipt", first, again)
	}
	var count int
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count)
	if count != 1 {
		t.Fatal(count)
	}
	h.post(path, taskBookingBody, "different", 409)
}
func TestTaskBookingConcurrentKeysOneAppointment(t *testing.T) {
	h, task := taskBookingFixture(t)
	var wg sync.WaitGroup
	codes := make(chan int, 2)
	for _, key := range []string{"a", "b"} {
		wg.Add(1)
		go func(key string) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "tasks/"+task+"/book", taskBookingBody, key)
			codes <- code
		}(key)
	}
	wg.Wait()
	close(codes)
	wins := 0
	for code := range codes {
		if code == 200 {
			wins++
		} else if code != 409 {
			t.Fatal(code)
		}
	}
	var links int
	h.db.QueryRow("SELECT COUNT(*) FROM task_appointments WHERE active=1").Scan(&links)
	if wins != 1 || links != 1 {
		t.Fatal(wins, links)
	}
}
func TestTaskBookingRequiresClaimedAndStoredBothBeforeReplay(t *testing.T) {
	for _, replay := range []bool{false, true} {
		for _, permission := range []string{"tasks.manage", "appointments.manage"} {
			for _, stored := range []bool{false, true} {
				t.Run(core.JSON([]any{replay, permission, stored}), func(t *testing.T) {
					h, task := taskBookingFixture(t)
					path := "tasks/" + task + "/book"
					if replay {
						h.post(path, taskBookingBody, "book", 200)
					}
					claimed := []string{"tasks.manage", "appointments.manage"}
					if stored {
						h.db.Exec("UPDATE users SET permissions=? WHERE id='s'", core.JSON([]string{permission}))
					} else {
						claimed = []string{permission}
					}
					r := httptest.NewRequest("POST", "/api/v1/staff/"+path, strings.NewReader(taskBookingBody))
					r.Header.Set("Idempotency-Key", "book")
					r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: claimed}))
					w := httptest.NewRecorder()
					h.mux.ServeHTTP(w, r)
					if w.Code != 403 {
						t.Fatalf("%d %s", w.Code, w.Body.String())
					}
				})
			}
		}
	}
}
func TestTaskBookingCancellationReplayNeedsReviewAndFreshRebookingWorks(t *testing.T) {
	h, task := taskBookingFixture(t)
	path := "tasks/" + task + "/book"
	first := h.post(path, taskBookingBody, "book", 200)
	id := taskBookingAppointment(t, first)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Family requested another date"}`, "cancel", 200)
	old := h.post(path, taskBookingBody, "book", 409)
	if old["error"].(map[string]any)["code"] != "task_booking_review_required" {
		t.Fatal(old)
	}
	var status string
	var version int
	h.db.QueryRow("SELECT status,version FROM tasks WHERE id=?", task).Scan(&status, &version)
	if status != "pending" || version != 3 {
		t.Fatal(status, version)
	}
	body := strings.Replace(taskBookingBody, `"version":1`, `"version":3`, 1)
	next := h.post(path, body, "rebook", 200)
	if taskBookingAppointment(t, next) == id {
		t.Fatal("resurrected cancelled appointment")
	}
	h.post(path, taskBookingBody, "book", 409)
}
func TestTaskBookingPreservesOriginalClinicalAndCanonicalAppointmentAnchors(t *testing.T) {
	h, task := taskBookingFixture(t)
	if _, err := h.db.Exec("UPDATE patients SET canonical_id='q' WHERE id='p'"); err != nil {
		t.Fatal(err)
	}
	id := taskBookingAppointment(t, h.post("tasks/"+task+"/book", taskBookingBody, "book", 200))
	var tp, rp, vp, ap, lp, la string
	h.db.QueryRow("SELECT patient_id FROM tasks WHERE id=?", task).Scan(&tp)
	h.db.QueryRow("SELECT patient_id FROM records WHERE id='follow'").Scan(&rp)
	h.db.QueryRow("SELECT patient_id FROM visits WHERE id='fv'").Scan(&vp)
	h.db.QueryRow("SELECT patient_id FROM appointments WHERE id=?", id).Scan(&ap)
	if err := h.db.QueryRow("SELECT source_patient_id,appointment_patient_id FROM task_appointments WHERE task_id=?", task).Scan(&lp, &la); err != nil {
		t.Fatal(err)
	}
	if tp != "p" || rp != "p" || vp != "p" || lp != "p" || ap != "q" || la != "q" {
		t.Fatal(tp, rp, vp, lp, ap, la)
	}
}
func TestTaskBookingCurrentSourceAuthorityBeforeReplay(t *testing.T) {
	for _, change := range []string{"unsigned", "replacement", "task anchor", "source body", "no exit", "nonstaff signer"} {
		t.Run(change, func(t *testing.T) {
			h, task := taskBookingFixture(t)
			path := "tasks/" + task + "/book"
			h.post(path, taskBookingBody, "book", 200)
			switch change {
			case "unsigned":
				h.db.Exec("UPDATE records SET status='draft' WHERE id='follow'")
			case "replacement":
				h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,source_id,created_by,created_at) SELECT 'replacement',patient_id,visit_id,kind,body,'signed','s',signed_at,id,'s',created_at FROM records WHERE id='follow'`)
			case "task anchor":
				h.db.Exec("UPDATE tasks SET patient_id='q' WHERE id=?", task)
			case "source body":
				h.db.Exec(`UPDATE records SET body='{"type":"review","instructions":"Changed","timeframe":"later"}' WHERE id='follow'`)
			case "no exit":
				h.db.Exec("UPDATE room_sessions SET exited_at=NULL WHERE id='fr'")
			case "nonstaff signer":
				h.db.Exec("UPDATE records SET signed_by='g' WHERE id='follow'")
			}
			out := h.post(path, taskBookingBody, "book", 409)
			if strings.Contains(core.JSON(out), `"appointment"`) {
				t.Fatal("cached body leaked", out)
			}
		})
	}
}

func TestTaskBookingRollbackAfterLinkHistoryOrEventFailure(t *testing.T) {
	triggers := map[string]string{
		"link":              `CREATE TRIGGER reject_task_link BEFORE INSERT ON task_appointments BEGIN SELECT RAISE(ABORT,'synthetic link failure'); END`,
		"history":           `CREATE TRIGGER reject_task_history BEFORE INSERT ON task_booking_history WHEN NEW.event='booked' BEGIN SELECT RAISE(ABORT,'synthetic history failure'); END`,
		"appointment event": `CREATE TRIGGER reject_booking_event BEFORE INSERT ON outbox WHEN NEW.action='appointment.book' BEGIN SELECT RAISE(ABORT,'synthetic appointment event failure'); END`,
		"task event":        `CREATE TRIGGER reject_booking_event BEFORE INSERT ON outbox WHEN NEW.action='task.book' BEGIN SELECT RAISE(ABORT,'synthetic task event failure'); END`,
	}
	for name, trigger := range triggers {
		t.Run(name, func(t *testing.T) {
			h, task := taskBookingFixture(t)
			var before int
			h.db.QueryRow("SELECT COUNT(*) FROM outbox").Scan(&before)
			if _, err := h.db.Exec(trigger); err != nil {
				t.Fatal(err)
			}
			h.post("tasks/"+task+"/book", taskBookingBody, "failed", 500)
			var appointments, links, history, commands, audit, events, version int
			var status string
			h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments)
			h.db.QueryRow("SELECT COUNT(*) FROM task_appointments").Scan(&links)
			h.db.QueryRow("SELECT COUNT(*) FROM task_booking_history WHERE event='booked'").Scan(&history)
			h.db.QueryRow("SELECT COUNT(*) FROM commands WHERE command_key='failed'").Scan(&commands)
			h.db.QueryRow("SELECT COUNT(*) FROM audit WHERE action='task.book'").Scan(&audit)
			h.db.QueryRow("SELECT COUNT(*) FROM outbox").Scan(&events)
			h.db.QueryRow("SELECT status,version FROM tasks WHERE id=?", task).Scan(&status, &version)
			if appointments != 0 || links != 0 || history != 0 || commands != 0 || audit != 0 || events != before || status != "pending" || version != 1 {
				t.Fatal(appointments, links, history, commands, audit, events, before, status, version)
			}
		})
	}
}

func TestTaskBookingHistoricalLinkAndSignatureCannotBeReanchored(t *testing.T) {
	for _, change := range []string{"link patient", "link record", "link appointment", "signature"} {
		t.Run(change, func(t *testing.T) {
			h, task := taskBookingFixture(t)
			path := "tasks/" + task + "/book"
			id := taskBookingAppointment(t, h.post(path, taskBookingBody, "book", 200))
			switch change {
			case "link patient":
				if _, err := h.db.Exec("UPDATE task_appointments SET source_patient_id='q' WHERE task_id=?", task); err != nil {
					t.Fatal(err)
				}
			case "link record":
				if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) SELECT 'forged',patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at FROM records WHERE id='follow'`); err != nil {
					t.Fatal(err)
				}
				h.db.Exec("UPDATE task_appointments SET record_id='forged' WHERE task_id=?", task)
			case "link appointment":
				replacement := h.post("appointments", `{"patientId":"p","startAt":"2026-10-07T14:00:00+03:00","visitType":"consult","priority":"normal","source":"staff"}`, "other", 200)["data"].(map[string]any)["id"].(string)
				h.db.Exec("UPDATE task_appointments SET appointment_id=? WHERE task_id=?", replacement, task)
			case "signature":
				h.db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('other-staff','staff','other-staff','Other staff','x','["*"]','2026-10-06T08:00:00Z')`)
				h.db.Exec("UPDATE records SET signed_by='other-staff' WHERE id='follow'")
			}
			h.post(path, taskBookingBody, "book", 409)
			if change != "signature" {
				h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Cancellation must not accept a reanchored link"}`, "cancel-corrupt", 409)
				var status string
				h.db.QueryRow("SELECT status FROM appointments WHERE id=?", id).Scan(&status)
				if status != "scheduled" {
					t.Fatal("corrupted link cancellation changed appointment", status)
				}
			}
		})
	}
}

func TestFollowupBookingCancellationReopensSameValidTask(t *testing.T) {
	h, task := taskBookingFixture(t)
	first := h.post("tasks/"+task+"/book", taskBookingBody, "book", 200)
	id := taskBookingAppointment(t, first)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Family changed plans"}`, "cancel", 200)
	var active, created, booked, cancelled, reopened int
	for kind, destination := range map[string]*int{"created": &created, "booked": &booked, "cancelled": &cancelled, "reopened": &reopened} {
		if err := h.db.QueryRow("SELECT COUNT(*) FROM task_booking_history WHERE task_id=? AND event=?", task, kind).Scan(destination); err != nil {
			t.Fatal(err)
		}
	}
	h.db.QueryRow("SELECT active FROM task_appointments WHERE task_id=?", task).Scan(&active)
	if active != 0 || created != 1 || booked != 1 || cancelled != 1 || reopened != 1 {
		t.Fatal(active, created, booked, cancelled, reopened)
	}
}
func TestFollowupSourceRevisionCreatesReviewNotDuplicateBooking(t *testing.T) {
	h, task := taskBookingFixture(t)
	clinic.New(h.e).Register(h.mux, func(_ string, handler http.HandlerFunc) http.Handler { return handler })
	id := taskBookingAppointment(t, h.post("tasks/"+task+"/book", taskBookingBody, "book", 200))
	child := h.post("records/follow/amend", `{"version":1,"reason":"Doctor revised followup","body":{"type":"review","instructions":"Revised review instructions","targetDate":"2026-10-08"}}`, "amend", 200)["data"].(map[string]any)["id"].(string)
	h.post("tasks/"+task+"/book", taskBookingBody, "book", 200) // unsigned amendment is not authoritative
	h.post("records/"+child+"/sign", `{"version":1}`, "sign", 200)
	h.post("records/"+child+"/sign", `{"version":1}`, "sign", 200)
	var followups, reviews, appointments, history int
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup'").Scan(&followups)
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup_review' AND status='pending' AND record_id=?", child).Scan(&reviews)
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments)
	h.db.QueryRow("SELECT COUNT(*) FROM task_booking_history WHERE task_id=? AND event='source_review' AND review_record_id=?", task, child).Scan(&history)
	if followups != 1 || reviews != 1 || appointments != 1 || history != 1 {
		t.Fatal(followups, reviews, appointments, history)
	}
	h.post("tasks/"+task+"/book", taskBookingBody, "book", 409)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Cancel old booking after replacement"}`, "cancel", 200)
	var status string
	h.db.QueryRow("SELECT status FROM tasks WHERE id=?", task).Scan(&status)
	if status != "completed" {
		t.Fatal("invalid recommendation reopened", status)
	}
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup_review' AND status='pending'").Scan(&reviews)
	if reviews != 1 {
		t.Fatal("source review duplicated", reviews)
	}
}
func TestFollowupCancelledSourceCannotReopen(t *testing.T) {
	h, task := taskBookingFixture(t)
	id := taskBookingAppointment(t, h.post("tasks/"+task+"/book", taskBookingBody, "book", 200))
	if _, err := h.db.Exec("UPDATE records SET status='superseded' WHERE id='follow'"); err != nil {
		t.Fatal(err)
	}
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Source recommendation withdrawn"}`, "cancel", 200)
	var status string
	var reviews int
	h.db.QueryRow("SELECT status FROM tasks WHERE id=?", task).Scan(&status)
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup_review' AND status='pending'").Scan(&reviews)
	if status != "completed" || reviews != 1 {
		t.Fatal(status, reviews)
	}
	h.post("tasks/"+task+"/book", taskBookingBody, "book", 409)
}

func TestFollowupSignedSiblingReplacementReviewsExistingBooking(t *testing.T) {
	h, _ := taskBookingFixture(t)
	clinic.New(h.e).Register(h.mux, func(_ string, handler http.HandlerFunc) http.Handler { return handler })
	first := h.post("records/follow/amend", `{"version":1,"reason":"First unsigned amendment","body":{"type":"review","instructions":"First amendment","timeframe":"next week"}}`, "first-draft", 200)["data"].(map[string]any)["id"].(string)
	second := h.post("records/follow/amend", `{"version":1,"reason":"Second unsigned amendment","body":{"type":"review","instructions":"Second amendment","timeframe":"next month"}}`, "second-draft", 200)["data"].(map[string]any)["id"].(string)
	h.post("records/"+first+"/sign", `{"version":1}`, "first-sign", 200)
	var firstTask string
	if err := h.db.QueryRow("SELECT id FROM tasks WHERE record_id=? AND kind='followup'", first).Scan(&firstTask); err != nil {
		t.Fatal(err)
	}
	h.post("tasks/"+firstTask+"/book", taskBookingBody, "book-first", 200)
	h.post("records/"+second+"/sign", `{"version":1}`, "second-sign", 200)
	var pending, review, appointments int
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup' AND status='pending'").Scan(&pending)
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup_review' AND status='pending' AND record_id=?", second).Scan(&review)
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments)
	if pending != 0 || review != 1 || appointments != 1 {
		t.Fatal("sibling replacement created independent coordination", pending, review, appointments)
	}
	h.post("tasks/"+firstTask+"/book", taskBookingBody, "book-first", 409)
}
