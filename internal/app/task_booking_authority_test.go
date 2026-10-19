package app

import (
	"context"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func taskBookingHTTPFixture(t *testing.T) (*App, fileClient, string, string) {
	t.Helper()
	app, doctor, _ := fileFixture(t)
	now := app.Engine.Now()
	app.Engine.Now = func() time.Time { return now }
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		t.Fatal(err)
	}
	next := now.In(loc).AddDate(0, 0, 1)
	start := core.Time(time.Date(next.Year(), next.Month(), next.Day(), 13, 0, 0, 0, loc))
	execFixture(t, app, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}',?)`, core.Time(now))
	execFixture(t, app, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,status,created_at) VALUES('fv','child','consult','normal',?,?,1,'{}','post_consultation',?)`, core.Time(now), core.Time(now), core.Time(now))
	execFixture(t, app, `INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('fr','fv',?,'doctor',?,'doctor')`, core.Time(now.Add(-time.Hour)), core.Time(now))
	execFixture(t, app, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('follow','child','fv','followup','{"type":"review","instructions":"Return","timeframe":"next week","postTask":{"kind":"followup","title":"Coordinate","instructions":"Return","timeframe":"next week"}}','signed','doctor',?,'doctor',?)`, core.Time(now), core.Time(now))
	ctx := core.WithActor(context.Background(), core.Actor{ID: "doctor", Portal: "staff", Permissions: []string{"*"}})
	tx, err := app.Engine.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = clinic.EmitPostTasks(ctx, tx, app.Engine, core.ActorFrom(ctx), "fv", false); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	var id string
	if err = app.Engine.DB.QueryRow("SELECT id FROM tasks WHERE kind='followup'").Scan(&id); err != nil {
		t.Fatal(err)
	}
	return app, doctor, id, core.JSON(map[string]any{"version": 1, "startAt": start, "visitType": "consult", "priority": "normal"})
}
func TestTaskBookingRequiresBothPermissionsBeforeReplay(t *testing.T) {
	for _, replay := range []bool{false, true} {
		for _, lost := range []string{"tasks.manage", "appointments.create"} {
			t.Run(core.JSON([]any{replay, lost}), func(t *testing.T) {
				app, admin, id, input := taskBookingHTTPFixture(t)
				booker := fileActor(t, app, "booker", "staff", []string{"tasks.manage", "appointments.create"})
				path := "/api/v1/staff/tasks/" + id + "/book"
				if replay {
					fileStatus(t, fileJSON(t, app, booker, "POST", path, "book", input), 200)
				}
				body := &bookingPausedBody{reader: strings.NewReader(input), paused: make(chan struct{}), resume: make(chan struct{})}
				r := httptest.NewRequest("POST", path, body)
				r.AddCookie(booker.cookie)
				r.Header.Set("X-CSRF-Token", booker.csrf)
				r.Header.Set("Idempotency-Key", "book")
				done := make(chan *httptest.ResponseRecorder, 1)
				go func() { w := httptest.NewRecorder(); app.Handler("development").ServeHTTP(w, r); done <- w }()
				select {
				case <-body.paused:
				case <-time.After(15 * time.Second):
					t.Fatal("not authenticated decode boundary")
				}
				remaining := "appointments.create"
				if lost == remaining {
					remaining = "tasks.manage"
				}
				fileStatus(t, fileJSON(t, app, admin, "POST", "/api/v1/staff/users/booker/access", "revoke", core.JSON(map[string]any{"permissions": []string{remaining}, "active": true})), 200)
				close(body.resume)
				select {
				case w := <-done:
					fileStatus(t, w, 401)
					if strings.Contains(w.Body.String(), `"appointment"`) {
						t.Fatal("cached body leaked")
					}
				case <-time.After(15 * time.Second):
					t.Fatal("request unfinished")
				}
				var count int
				app.Engine.DB.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count)
				want := 0
				if replay {
					want = 1
				}
				if count != want {
					t.Fatal(count, want)
				}
			})
		}
	}
}

func TestTaskBookingEventsRefreshAuthorizedTaskAppointmentAndQueueReaders(t *testing.T) {
	app, doctor, id, input := taskBookingHTTPFixture(t)
	result := fileJSON(t, app, doctor, "POST", "/api/v1/staff/tasks/"+id+"/book", "book", input)
	fileStatus(t, result, 200)
	appointment := fileData(t, result)["appointment"].(map[string]any)["id"].(string)
	taskEvent := bookingOutboxEvent(t, app, "task.book")
	appointmentEvent := bookingOutboxEvent(t, app, "appointment.book")
	for _, test := range []struct {
		id, portal       string
		permissions      []string
		task, booking    bool
		action, resource string
	}{
		{"second-tasks", "staff", []string{"tasks.manage"}, true, false, "", ""},
		{"second-booker", "staff", []string{"appointments.manage"}, false, true, "appointment.book", appointment},
		{"queue-reader", "staff", []string{"queue.read"}, false, true, "reception.queue.changed", "queue"},
		{"unrelated-guardian", "guardian", nil, false, false, "", ""},
	} {
		t.Run(test.id, func(t *testing.T) {
			fileActor(t, app, test.id, test.portal, test.permissions)
			actor := core.Actor{ID: test.id, Portal: test.portal, Permissions: test.permissions}
			projected, visible, err := app.projectEvent(context.Background(), actor, "doctor", taskEvent)
			if err != nil || visible != test.task || (visible && projected.Resource != id) {
				t.Fatal(projected, visible, err)
			}
			projected, visible, err = app.projectEvent(context.Background(), actor, "doctor", appointmentEvent)
			if err != nil || visible != test.booking || (visible && (projected.Action != test.action || projected.Resource != test.resource)) {
				t.Fatal(projected, visible, err)
			}
		})
	}
}
