package app

import (
	"context"
	"io"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func bookingHTTPFixture(t *testing.T) (*App, fileClient, fileClient, string) {
	t.Helper()
	app, doctor, guardian := fileFixture(t)
	now := app.Engine.Now()
	app.Engine.Now = func() time.Time { return now }
	location, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		t.Fatal(err)
	}
	tomorrow := now.In(location).AddDate(0, 0, 1)
	start := time.Date(tomorrow.Year(), tomorrow.Month(), tomorrow.Day(), 13, 0, 0, 0, location)
	execFixture(t, app, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}',?)`, core.Time(now))
	response := fileJSON(t, app, guardian, "POST", "/api/v1/guardian/booking-requests", "request", core.JSON(map[string]string{"patientId": "child", "day": start.Format("2006-01-02"), "visitType": "consult", "priority": "normal", "chiefComplaint": "Parent complaint"}))
	fileStatus(t, response, 200)
	id := fileData(t, response)["id"].(string)
	// Pinned to an exact time, as stored timed requests are, so approval
	// authority is exercised without a staff-chosen time.
	execFixture(t, app, `UPDATE booking_requests SET start_at=?,day_only=0 WHERE id=?`, core.Time(start), id)
	return app, doctor, guardian, id
}

type bookingPausedBody struct {
	reader         io.Reader
	once           sync.Once
	paused, resume chan struct{}
}

func (body *bookingPausedBody) Read(data []byte) (int, error) {
	body.once.Do(func() { close(body.paused); <-body.resume })
	return body.reader.Read(data)
}

func TestBookingRequestHTTPRechecksOriginBeforeMutationAndReplay(t *testing.T) {
	for _, replay := range []bool{false, true} {
		for _, change := range []string{"binding", "policy", "guardian disabled", "guardian portal", "reviewer session"} {
			t.Run(map[bool]string{false: "fresh", true: "replay"}[replay]+"/"+change, func(t *testing.T) {
				app, admin, _, id := bookingHTTPFixture(t)
				reviewer := fileActor(t, app, "reviewer", "staff", []string{"appointments.review", "appointments.create"})
				path := "/api/v1/staff/booking-requests/" + id + "/approve"
				if replay {
					fileStatus(t, fileJSON(t, app, reviewer, "POST", path, "approve", `{"version":1}`), 200)
				}
				body := &bookingPausedBody{reader: strings.NewReader(`{"version":1}`), paused: make(chan struct{}), resume: make(chan struct{})}
				request := httptest.NewRequest("POST", path, body)
				request.AddCookie(reviewer.cookie)
				request.Header.Set("X-CSRF-Token", reviewer.csrf)
				request.Header.Set("Idempotency-Key", "approve")
				complete := make(chan *httptest.ResponseRecorder, 1)
				go func() {
					response := httptest.NewRecorder()
					app.Handler("development").ServeHTTP(response, request)
					complete <- response
				}()
				select {
				case <-body.paused:
				case <-time.After(15 * time.Second):
					t.Fatal("request did not reach authenticated decode boundary")
				}
				switch change {
				case "binding":
					execFixture(t, app, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Time(app.Engine.Now()))
				case "policy":
					execFixture(t, app, "INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES('new-terms','terms','en','New terms','New current content',3,1,?)", core.Time(app.Engine.Now()))
				case "guardian disabled":
					execFixture(t, app, "UPDATE users SET active=0 WHERE id='guardian'")
				case "guardian portal":
					execFixture(t, app, "UPDATE users SET portal='staff' WHERE id='guardian'")
				case "reviewer session":
					fileStatus(t, fileJSON(t, app, admin, "POST", "/api/v1/staff/users/reviewer/access", "revoke", `{"permissions":["appointments.review"],"active":true}`), 200)
				}
				close(body.resume)
				var response *httptest.ResponseRecorder
				select {
				case response = <-complete:
				case <-time.After(15 * time.Second):
					t.Fatal("blocked request did not finish")
				}
				// Staff learn why the guardian's request can no longer be booked.
				want := 409
				if change == "policy" {
					want = 403
				}
				if change == "reviewer session" {
					want = 401
				}
				fileStatus(t, response, want)
				if strings.Contains(response.Body.String(), `"appointment"`) {
					t.Fatalf("lost authority returned cached appointment: %s", response.Body.String())
				}
				var count int
				app.Engine.DB.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count)
				expected := 0
				if replay {
					expected = 1
				}
				if count != expected {
					t.Fatalf("lost authority wrote appointment: count=%d expected=%d", count, expected)
				}
			})
		}
	}
}

func bookingOutboxEvent(t *testing.T, app *App, action string) Event {
	t.Helper()
	var event Event
	if err := app.Engine.DB.QueryRow("SELECT seq,id,action,resource,created_at FROM outbox WHERE action=? ORDER BY seq DESC LIMIT 1", action).Scan(&event.Seq, &event.ID, &event.Action, &event.Resource, &event.CreatedAt); err != nil {
		t.Fatal(err)
	}
	return event
}

func TestBookingRequestHTTPGuardianEditRequiresOriginalAccount(t *testing.T) {
	app, doctor, guardian, id := bookingHTTPFixture(t)
	other := fileActor(t, app, "other", "guardian", nil)
	execFixture(t, app, "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('other-binding','other','child','parent','doctor',?,'same child, another account')", core.Time(app.Engine.Now()))
	execFixture(t, app, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) SELECT 'other',id,? FROM policies WHERE published=1", core.Time(app.Engine.Now()))
	path := "/api/v1/guardian/booking-requests/" + id
	var start string
	if err := app.Engine.DB.QueryRow("SELECT start_at FROM booking_requests WHERE id=?", id).Scan(&start); err != nil {
		t.Fatal(err)
	}
	body := core.JSON(map[string]any{"version": 1, "day": start[:10], "visitType": "consult", "priority": "normal", "notes": "Updated note"})
	fileStatus(t, fileJSON(t, app, other, "PATCH", path, "edit", body), 404)
	fileStatus(t, fileJSON(t, app, guardian, "PATCH", path, "edit", body), 200)
	staff := fileJSON(t, app, doctor, "GET", "/api/v1/staff/booking-requests/"+id, "", "")
	fileStatus(t, staff, 200)
	if fileData(t, staff)["notes"] != "Updated note" {
		t.Fatal("updated request was not visible to reception")
	}
	execFixture(t, app, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Time(app.Engine.Now()))
	fileStatus(t, fileJSON(t, app, guardian, "PATCH", path, "edit", body), 404)
}

func TestBookingRequestEventsAreScopedAndApprovalRefreshesDesk(t *testing.T) {
	app, doctor, _, id := bookingHTTPFixture(t)
	ctx := context.Background()
	owner := core.Actor{ID: "guardian", Portal: "guardian"}
	other := core.Actor{ID: "other", Portal: "guardian"}
	fileActor(t, app, "other", "guardian", nil)
	execFixture(t, app, "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('other-binding','other','child','parent','doctor',?,'same child, another account')", core.Time(app.Engine.Now()))
	reviewer := core.Actor{ID: "second", Portal: "staff", Permissions: []string{"appointments.review"}}
	booker := core.Actor{ID: "booker", Portal: "staff", Permissions: []string{"appointments.manage"}}
	queue := core.Actor{ID: "queue", Portal: "staff", Permissions: []string{"queue.read"}}
	created := bookingOutboxEvent(t, app, "booking_request.create")
	for _, actor := range []core.Actor{owner, reviewer} {
		projected, visible, err := app.projectEvent(ctx, actor, "guardian", created)
		if err != nil || !visible || projected.Action != "booking_request.changed" {
			t.Fatalf("request reader did not receive safe refresh: %v %v %v", projected, visible, err)
		}
	}
	for _, actor := range []core.Actor{other, booker, queue} {
		_, visible, err := app.projectEvent(ctx, actor, "guardian", created)
		if err != nil || visible {
			t.Fatalf("pending request leaked to %s: visible=%t err=%v", actor.ID, visible, err)
		}
	}
	response := fileJSON(t, app, doctor, "POST", "/api/v1/staff/booking-requests/"+id+"/approve", "approve", `{"version":1}`)
	fileStatus(t, response, 200)
	appointment := fileData(t, response)["appointment"].(map[string]any)
	approved := bookingOutboxEvent(t, app, "booking_request.approve")
	projected, visible, err := app.projectEvent(ctx, queue, "doctor", approved)
	if err != nil || !visible || projected.Action != "reception.queue.changed" || projected.Resource != "queue" {
		t.Fatalf("queue refresh missing/leaked: %v %t %v", projected, visible, err)
	}
	projected, visible, err = app.projectEvent(ctx, booker, "doctor", approved)
	if err != nil || !visible || projected.Action != "appointment.book" || projected.Resource != appointment["id"] {
		t.Fatalf("booking-only refresh missing: %v %t %v", projected, visible, err)
	}
	_, visible, err = app.projectEvent(ctx, other, "doctor", approved)
	if err != nil || visible {
		t.Fatalf("other guardian received original request: %t %v", visible, err)
	}
	execFixture(t, app, "UPDATE bindings SET verified_at='' WHERE id='binding'")
	_, visible, err = app.projectEvent(ctx, owner, "doctor", approved)
	if err != nil || visible {
		t.Fatalf("unverified original owner received request: %t %v", visible, err)
	}
}
