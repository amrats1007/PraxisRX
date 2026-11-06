package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianReceivesSanitizedClinicalVisibilityInvalidations(t *testing.T) {
	for _, tc := range []struct {
		name, action, resource, rootStatus string
		signedChild                        bool
		want                               string
	}{
		{"record restriction", "record.restrict", "private-record", "saved", false, "record.visibility.changed"},
		{"restricted ancestor", "record.restrict", "private-record", "superseded", true, "record.visibility.changed"},
		{"typed result revision", "test.result", "order", "saved", false, "test.visibility.changed"},
		{"document result revision", "test.attachment", "order", "saved", false, "test.visibility.changed"},
		{"result restriction", "test.restrict", "order", "saved", false, "test.visibility.changed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a, _, guardian := fileFixture(t)
			enableFixtureNotifications(t, a)
			kind, body := "note", `{"text":"protected content"}`
			if strings.HasPrefix(tc.action, "test.") {
				kind, body = "test_result", `{"testOrderId":"order","text":"protected result"}`
			}
			execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,restricted,signed_at,created_by,created_at) VALUES('private-record','child',?,?,?,1,?,'doctor',?)", kind, body, tc.rootStatus, core.Now(), core.Now())
			if tc.signedChild {
				execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,source_id,signed_at,created_by,created_at) VALUES('private-descendant','child','note','{}','saved','private-record',?,'doctor',?)", core.Now(), core.Now())
			}
			execFixture(t, a, "UPDATE test_orders SET status='resulted',reviewed_at=NULL WHERE id='order'")
			execFixture(t, a, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('visibility-event','doctor',?,?,?)", tc.action, tc.resource, core.Now())
			g := core.Actor{ID: "guardian", Portal: "guardian"}
			events, _, err := a.eventList(t.Context(), g, 0)
			if err != nil {
				t.Fatal(err)
			}
			if len(events) != 1 || events[0].Action != tc.want || events[0].Resource != "child" {
				t.Fatalf("missing scoped invalidation: %+v", events)
			}
			encoded := core.JSON(events)
			for _, private := range []string{"private-record", "private-descendant", "protected content", "protected result", `"resource":"order"`} {
				if strings.Contains(encoded, private) {
					t.Fatalf("invalidation leaked protected identifier/content: %s", encoded)
				}
			}
			// Projection must preserve the original outbox event and staff's view.
			var action, resource string
			a.Engine.DB.QueryRow("SELECT action,resource FROM outbox WHERE id='visibility-event'").Scan(&action, &resource)
			if action != tc.action || resource != tc.resource {
				t.Fatal("projection changed persisted audit event")
			}
			staff, _, err := a.eventList(t.Context(), core.Actor{ID: "doctor", Portal: "staff", Permissions: []string{"*"}}, 0)
			if err != nil || len(staff) != 1 || staff[0].Action != tc.action || staff[0].Resource != tc.resource {
				t.Fatal("staff event was sanitized unexpectedly")
			}
			fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/notifications/visibility-event/read", "read", `{}`), 200)
			execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
			events, _, err = a.eventList(t.Context(), g, 0)
			if err != nil || len(events) != 0 {
				t.Fatalf("revoked binding received invalidation: %+v %v", events, err)
			}
		})
	}
}

func TestGuardianRestorationInvalidationHidesItemIDAndUnreviewedResultsStayHidden(t *testing.T) {
	a, _, _ := fileFixture(t)
	execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,signed_at,created_by,created_at) VALUES('private-record','child','note','{}','saved',?,'doctor',?)", core.Now(), core.Now())
	execFixture(t, a, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('restore','doctor','record.restrict','private-record',?),('unreviewed','doctor','test.attachment','order',?)", core.Now(), core.Now())
	events, _, err := a.eventList(t.Context(), core.Actor{ID: "guardian", Portal: "guardian"}, 0)
	if err != nil || len(events) != 1 || events[0].Action != "record.visibility.changed" || events[0].Resource != "child" {
		t.Fatalf("bad restoration/unreviewed projection: %+v %v", events, err)
	}
	execFixture(t, a, "INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('other-guardian','guardian','other','Other','x',?)", core.Now())
	events, _, err = a.eventList(t.Context(), core.Actor{ID: "other-guardian", Portal: "guardian"}, 0)
	if err != nil || len(events) != 0 {
		t.Fatal("unbound guardian received invalidations")
	}
}

func TestGuardianPolicyReadReturnsPromptlyAfterTemporaryPasswordReplacement(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	created := fileJSON(t, a, doctor, "POST", "/api/v1/staff/guardian-accounts", "temporary-policy-parent", `{"username":"policy-parent","name":"Parent","phone":"01000000000","identity":"ID-2","address":"Cairo"}`)
	fileStatus(t, created, 200)
	temporary := fileData(t, created)["temporaryPassword"].(string)
	login := fileJSON(t, a, fileClient{}, "POST", "/api/v1/guardian/auth/login", "", core.JSON(map[string]string{"username": "policy-parent", "password": temporary}))
	fileStatus(t, login, 200)
	c := fileClient{login.Result().Cookies()[0], fileData(t, login)["csrf"].(string), "guardian"}
	changed := fileJSON(t, a, c, "POST", "/api/v1/guardian/auth/change-password", "permanent", `{"password":"PolicyParentPermanent123!"}`)
	fileStatus(t, changed, 200)
	c = fileClient{changed.Result().Cookies()[0], fileData(t, changed)["csrf"].(string), "guardian"}
	if fileData(t, changed)["policiesAcknowledged"] != false {
		t.Fatal("new guardian falsely acknowledged policies")
	}
	server := httptest.NewServer(a.Handler("development"))
	defer server.Close()
	client := &http.Client{Timeout: 2 * time.Second}
	request, err := http.NewRequestWithContext(context.Background(), "GET", server.URL+"/api/v1/guardian/policies", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.AddCookie(c.cookie)
	response, err := client.Do(request)
	if err != nil {
		t.Fatalf("policy GET stalled after password replacement: %v", err)
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		t.Fatalf("policy GET got %d", response.StatusCode)
	}
	var result struct {
		Data struct {
			Acknowledged bool
			Policies     []struct {
				Kind, Language string
				Version        int
				Published      bool
			}
		}
	}
	if err = json.NewDecoder(response.Body).Decode(&result); err != nil {
		t.Fatal(err)
	}
	want := map[string]int{"terms/ar": 1, "terms/en": 2, "privacy/ar": 1, "privacy/en": 2, "refund/ar": 1, "refund/en": 2}
	if result.Data.Acknowledged || len(result.Data.Policies) != len(want) {
		t.Fatal("wrong current policy response")
	}
	for _, policy := range result.Data.Policies {
		key := policy.Kind + "/" + policy.Language
		if policy.Version != want[key] || !policy.Published {
			t.Fatalf("wrong current published policy: %+v", policy)
		}
		delete(want, key)
	}
	if len(want) != 0 {
		t.Fatalf("missing current policies: %v", want)
	}
}
func TestReceptionEventScopesFollowPanelPermissions(t *testing.T) {
	a := testApp(t)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('event-child','Child','now')`)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('present','event-child','consult','normal','now','now',1,'[]','now'),('cancelled','event-child','consult','normal','now','now',2,'[]','now')`)
	execFixture(t, a, `UPDATE visits SET status='cancelled' WHERE id='cancelled'`)
	for _, tc := range []struct {
		permission, action, resource, wantAction, wantResource string
		visible                                                bool
	}{
		{"queue.read", "visit.arrive", "event-child", "reception.queue.changed", "queue", true},
		{"visits.intake", "visit.arrive", "event-child", "reception.queue.changed", "queue", true},
		{"visits.intake", "visit.arrive", "unrelated", "", "", false},
		{"queue.manage", "visit.queue", "present", "reception.queue.changed", "queue", true},
		{"visits.manage", "room.enter", "present", "reception.queue.changed", "queue", true},
		{"visits.intake", "visit.observations", "present", "reception.queue.changed", "queue", true},
		{"visits.intake", "visit.cancel", "cancelled", "reception.queue.changed", "queue", true},
		{"visits.intake", "appointment.cancel", "private-appointment", "", "", false},
		{"visits.intake", "payment.cash", "event-child", "reception.queue.changed", "queue", true},
		{"visits.intake", "refund.visit.request", "present", "reception.queue.changed", "queue", true},
		{"visits.intake", "refund.visit.request", "unrelated", "", "", false},
		{"visits.intake", "record.create", "event-child", "reception.queue.changed", "queue", true},
		{"visits.intake", "payment.cash", "unrelated", "", "", false},
		{"visits.intake", "appointment.book", "private-appointment", "", "", false},
		{"queue.read", "appointment.book", "private-appointment", "reception.queue.changed", "queue", true},
		{"queue.manage", "appointment.update", "private-appointment", "reception.queue.changed", "queue", true},
		{"queue.read", "appointment.swap", "private-appointment", "reception.queue.changed", "queue", true},
		{"appointments.manage", "appointment.swap", "private-appointment", "appointment.swap", "private-appointment", true},
		{"visits.intake", "appointment.swap", "private-appointment", "", "", false},
		{"queue.read", "appointment.reorder", "private-appointment", "reception.queue.changed", "queue", true},
		{"appointments.manage", "appointment.reorder", "private-appointment", "appointment.reorder", "private-appointment", true},
		{"visits.intake", "appointment.reorder", "private-appointment", "", "", false},
		{"visits.manage", "appointment.cancel", "private-appointment", "reception.queue.changed", "queue", true},
		{"queue.read", "appointment.no_show", "private-appointment", "reception.queue.changed", "queue", true},
		{"queue.read", "appointment.funding", "private-appointment", "reception.queue.changed", "queue", true},
		{"appointments.manage", "appointment.funding", "private-appointment", "appointment.funding", "private-appointment", true},
		{"visits.intake", "appointment.funding", "private-appointment", "", "", false},
		{"visits.intake", "appointment.update", "private-appointment", "", "", false},
		{"patients.read", "appointment.update", "private-appointment", "appointment.update", "private-appointment", true},
		{"queue.read|appointments.manage", "appointment.update", "private-appointment", "appointment.update", "private-appointment", true},
		{"appointments.manage", "appointment.book", "private-appointment", "appointment.book", "private-appointment", true},
		{"appointments.review", "appointment.book", "private-appointment", "reception.followups.changed", "followups", true},
		{"queue.read", "payment.record", "private-payment", "reception.queue.changed", "queue", true},
		{"queue.read", "record.update", "private-record", "reception.queue.changed", "queue", true},
		{"queue.read", "test.result", "private-order", "reception.queue.changed", "queue", true},
		{"patients.read", "visit.arrive", "event-child", "visit.arrive", "event-child", true},
		{"payments.record", "payment.record", "private-payment", "payment.record", "private-payment", true},
		{"clinical.read", "record.update", "private-record", "record.update", "private-record", true},
		{"visits.intake|payments.record", "payment.cash", "event-child", "payment.cash", "event-child", true},
		{"visits.intake|clinical.read", "record.update", "private-record", "record.update", "private-record", true},
	} {
		user := core.Actor{ID: "worker", Portal: "staff", Permissions: strings.Split(tc.permission, "|")}
		got, visible, err := a.projectEvent(t.Context(), user, "another", Event{ID: "event", Action: tc.action, Resource: tc.resource})
		if err != nil || visible != tc.visible || (visible && (got.Action != tc.wantAction || got.Resource != tc.wantResource)) {
			t.Errorf("%+v: %+v %v %v", tc, got, visible, err)
		}
	}
}

func TestReceptionArrivalProducerRefreshesIntakeOnlySubscriber(t *testing.T) {
	a := testApp(t)
	a.Engine.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	doctor := fileActor(t, a, "arrival-doctor", "staff", []string{"*"})
	execFixture(t, a, `INSERT INTO patients(id,name,dob,phone,created_at) VALUES('arrival-child','Private Name','2024-01-01','01234567890','2026-10-06T08:00:00Z')`)
	execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"urgentDurationMinutes":30,"priceMinor":10000,"urgentPriceMinor":12000,"enabled":true}]}','2026-10-06T08:00:00Z'),('vitals','{"fields":[{"key":"weight","unit":"kg","required":true}]}','2026-10-06T08:00:00Z')`)
	execFixture(t, a, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('arrival-appointment','arrival-child','2026-10-06T09:00:00Z','2026-10-06T09:20:00Z','consult','normal','phone',10000,'arrival-doctor','2026-10-06T08:00:00Z')`)
	response := fileJSON(t, a, doctor, "POST", "/api/v1/staff/visits", "real-arrival", `{"patientId":"arrival-child","appointmentId":"arrival-appointment","chiefComplaint":"Private complaint"}`)
	fileStatus(t, response, 200)
	var event Event
	if err := a.Engine.DB.QueryRow(`SELECT id,action,resource FROM outbox WHERE action='visit.arrive'`).Scan(&event.ID, &event.Action, &event.Resource); err != nil {
		t.Fatal(err)
	}
	if event.Resource != "arrival-child" {
		t.Fatal("arrival producer contract changed", event)
	}
	subscriber := core.Actor{ID: "another-worker", Portal: "staff", Permissions: []string{"visits.intake"}}
	events, _, err := a.eventList(t.Context(), subscriber, 0)
	if err != nil || len(events) != 1 || events[0].ID != event.ID || events[0].Action != "reception.queue.changed" || events[0].Resource != "queue" {
		t.Fatalf("real arrival did not invalidate intake: %+v %v", events, err)
	}
	encoded := core.JSON(events)
	for _, private := range []string{"arrival-child", "arrival-appointment", "Private Name", "Private complaint", fileData(t, response)["id"].(string)} {
		if strings.Contains(encoded, private) {
			t.Fatal("arrival invalidation leaked identifier/content", encoded)
		}
	}
}

func TestReceptionMergedArrivalProducerRefreshesIntakeOnlySubscriber(t *testing.T) {
	for _, walkin := range []bool{false, true} {
		t.Run(map[bool]string{false: "source appointment canonical selection", true: "source walkin canonicalized"}[walkin], func(t *testing.T) {
			a := testApp(t)
			a.Engine.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
			staff := fileActor(t, a, "arrival-staff", "staff", []string{"*"})
			execFixture(t, a, `INSERT INTO patients(id,name,dob,created_at) VALUES('source','Source','2024-01-01','2026-10-06T08:00:00Z'),('target','Target','2024-01-01','2026-10-06T08:00:00Z'),('unrelated','Unrelated','2024-01-01','2026-10-06T08:00:00Z')`)
			execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"urgentDurationMinutes":30,"priceMinor":10000,"urgentPriceMinor":12000,"enabled":true}]}','2026-10-06T08:00:00Z'),('vitals','{"fields":[{"key":"weight","unit":"kg","required":true}]}','2026-10-06T08:00:00Z')`)
			if !walkin {
				execFixture(t, a, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('source-appointment','source','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','phone',10000,'arrival-staff','2026-10-06T08:00:00Z')`)
			}
			execFixture(t, a, `UPDATE patients SET canonical_id='target' WHERE id='source'`)
			body := `{"patientId":"target","appointmentId":"source-appointment"}`
			patient, resource := "source", "target"
			if walkin {
				body = `{"patientId":"source","slotAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal"}`
				patient, resource = "target", "source"
			}
			response := fileJSON(t, a, staff, "POST", "/api/v1/staff/visits", "merged-arrival", body)
			fileStatus(t, response, 200)
			if fileData(t, response)["patientId"] != patient {
				t.Fatal("wrong immutable visit anchor", fileData(t, response))
			}
			var event Event
			if err := a.Engine.DB.QueryRow(`SELECT id,action,resource FROM outbox WHERE action='visit.arrive'`).Scan(&event.ID, &event.Action, &event.Resource); err != nil {
				t.Fatal(err)
			}
			if event.Resource != resource {
				t.Fatal("producer changed submitted resource", event)
			}
			subscriber := core.Actor{ID: "intake-colleague", Portal: "staff", Permissions: []string{"visits.intake"}}
			events, _, err := a.eventList(t.Context(), subscriber, 0)
			if err != nil || len(events) != 1 || events[0].Action != "reception.queue.changed" || events[0].Resource != "queue" {
				t.Fatalf("merged arrival did not refresh intake: %+v %v", events, err)
			}
			if _, visible, err := a.projectEvent(t.Context(), subscriber, "arrival-staff", Event{Action: "visit.arrive", Resource: "unrelated"}); err != nil || visible {
				t.Fatal("unrelated arrival widened", visible, err)
			}
		})
	}
}

func TestReceptionAppointmentProducersRefreshExpectedRows(t *testing.T) {
	a := testApp(t)
	a.Engine.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	staff := fileActor(t, a, "booking-staff", "staff", []string{"*"})
	execFixture(t, a, `INSERT INTO patients(id,name,dob,created_at) VALUES('private-child','Private Name','2024-01-01','2026-10-06T08:00:00Z')`)
	execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"urgentDurationMinutes":30,"priceMinor":10000,"urgentPriceMinor":12000,"enabled":true}]}','2026-10-06T08:00:00Z')`)
	response := fileJSON(t, a, staff, "POST", "/api/v1/staff/appointments", "booking", `{"patientId":"private-child","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","notes":"Private notes"}`)
	fileStatus(t, response, 200)
	id := fileData(t, response)["id"].(string)
	// Moving today to tomorrow requires invalidating the expected row's removal.
	response = fileJSON(t, a, staff, "PUT", "/api/v1/staff/appointments/"+id, "move", `{"version":1,"startAt":"2026-10-07T14:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","reason":"Private reschedule"}`)
	fileStatus(t, response, 200)
	response = fileJSON(t, a, staff, "POST", "/api/v1/staff/appointments/"+id+"/cancel", "cancel", `{"version":2,"reason":"Private cancellation"}`)
	fileStatus(t, response, 200)
	subscriber := core.Actor{ID: "queue-colleague", Portal: "staff", Permissions: []string{"queue.read"}}
	events, _, err := a.eventList(t.Context(), subscriber, 0)
	if err != nil || len(events) != 3 {
		t.Fatalf("expected-row producers did not refresh: %+v %v", events, err)
	}
	for _, event := range events {
		if event.Action != "reception.queue.changed" || event.Resource != "queue" {
			t.Fatal(event)
		}
	}
	encoded := core.JSON(events)
	for _, private := range []string{id, "private-child", "Private", "2026-10-07", "phone"} {
		if strings.Contains(encoded, private) {
			t.Fatal("expected-row invalidation leaked", encoded)
		}
	}
	events, _, err = a.eventList(t.Context(), core.Actor{ID: "intake-colleague", Portal: "staff", Permissions: []string{"visits.intake"}}, 0)
	if err != nil || len(events) != 0 {
		t.Fatal("expected appointments exposed to intake", events, err)
	}
}

func TestReceptionIdentityChangesRefreshColleaguePanels(t *testing.T) {
	a := testApp(t)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('source','Source','now'),('target','Target','now'),('absent','Absent','now'),('not-present','Former','now')`)
	execFixture(t, a, `UPDATE patients SET canonical_id='target' WHERE id='source'`)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES('target-visit','target','consult','normal','now','now',1,'waiting','[]','now'),('old-visit','not-present','consult','normal','now','now',2,'cancelled','[]','now')`)
	for _, action := range []string{"patient.update", "patient.merge", "patient.guardian_demographics"} {
		for _, tc := range []struct {
			permission, resource, mergeAction string
			visible                           bool
		}{
			{"queue.read", "target", "", true}, {"queue.manage", "absent", "", true}, {"visits.manage", "source", "", true},
			{"visits.intake", "target", "", true}, {"visits.intake", "source", "", true}, {"visits.intake", "absent", "", false}, {"visits.intake", "not-present", "", false},
			{"appointments.manage", "target", "patient.family.changed", true}, {"queue.read|appointments.manage", "target", "", true},
			{"appointments.review", "target", "patient.family.changed", true}, {"results.capture", "target", "patient.family.changed", false},
			{"", "target", "patient.family.changed", false},
		} {
			user := core.Actor{ID: "colleague", Portal: "staff"}
			if tc.permission != "" {
				user.Permissions = strings.Split(tc.permission, "|")
			}
			event := Event{ID: "identity-event", Action: action, Resource: tc.resource}
			got, visible, err := a.projectEvent(t.Context(), user, "another-actor", event)
			wantAction, wantVisible := "reception.identity.changed", tc.visible
			if action == "patient.merge" && tc.mergeAction != "" {
				wantAction, wantVisible = tc.mergeAction, tc.permission != ""
			}
			if err != nil || visible != wantVisible || (visible && (got.Action != wantAction || got.Resource != "patients" || got.ID != event.ID)) {
				t.Errorf("%s %+v: %+v %v %v", action, tc, got, visible, err)
			}
			if visible && strings.Contains(core.JSON(got), `"`+tc.resource+`"`) {
				t.Fatal("identity invalidation leaked patient identifier", got)
			}
			if event.Action != action || event.Resource != tc.resource {
				t.Fatal("projection changed immutable identity source", event)
			}
		}
	}
}

func TestReceptionIdentityProducerRefreshesAuthorizedPanels(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	execFixture(t, a, `INSERT INTO patients(id,name,dob,created_at) VALUES('identity-target','Other','2020-01-01','2026-10-06T08:00:00Z')`)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('identity-visit','child','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','2026-10-06T09:00:00Z')`)
	cases := []struct {
		client                                 fileClient
		method, path, key, body, action, actor string
	}{
		{doctor, "PUT", "/api/v1/staff/patients/child", "identity-amend", `{"version":1,"name":"Private changed name","dob":"2020-01-01","gender":"unknown","phone":"01234567890","address":"Private address","reason":"verified"}`, "patient.update", "doctor"},
		{doctor, "POST", "/api/v1/staff/patients/child/merge", "identity-merge", `{"version":2,"targetId":"identity-target","reason":"verified","bindingResolutions":[{"bindingId":"binding","action":"retain-source","reason":"original binding"}]}`, "patient.merge", "doctor"},
		{guardian, "PUT", "/api/v1/guardian/children/child/demographics", "identity-family", `{"version":3,"phone":"01012345678","address":"Private family address"}`, "patient.guardian_demographics", "guardian"},
	}
	for _, tc := range cases {
		fileStatus(t, fileJSON(t, a, tc.client, tc.method, tc.path, tc.key, tc.body), 200)
		var event Event
		var actor string
		if err := a.Engine.DB.QueryRow(`SELECT id,action,resource,actor_id FROM outbox WHERE action=?`, tc.action).Scan(&event.ID, &event.Action, &event.Resource, &actor); err != nil {
			t.Fatal(err)
		}
		if event.Resource != "child" || actor != tc.actor {
			t.Fatal("identity producer resource/actor changed", event, actor)
		}
		for _, panel := range []struct {
			permissions []string
			mergeAction string
			visible     bool
		}{
			{[]string{"queue.read"}, "reception.identity.changed", true},
			{[]string{"appointments.manage"}, "patient.family.changed", true},
			{[]string{"queue.read", "appointments.manage"}, "reception.identity.changed", true},
			{[]string{"visits.intake"}, "reception.identity.changed", true},
			{[]string{}, "patient.family.changed", false},
		} {
			subscriber := core.Actor{ID: "colleague", Portal: "staff", Permissions: panel.permissions}
			got, visible, err := a.projectEvent(t.Context(), subscriber, actor, event)
			wantAction, wantVisible := "reception.identity.changed", panel.visible
			if tc.action == "patient.merge" {
				wantAction, wantVisible = panel.mergeAction, len(panel.permissions) > 0
			}
			if err != nil || visible != wantVisible || (visible && (got.Action != wantAction || got.Resource != "patients" || got.ID != event.ID)) {
				t.Fatalf("%s %+v: %+v %v %v", tc.action, panel.permissions, got, visible, err)
			}
			if visible {
				encoded := core.JSON(got)
				for _, private := range []string{"child", "identity-target", "Private", "01234567890", "01012345678"} {
					if strings.Contains(encoded, private) {
						t.Fatal("identity producer invalidation leaked identifier/content", encoded)
					}
				}
			}
		}
		// Projection preserves immutable producer metadata and existing detailed access.
		detailedSubscribers := []core.Actor{{ID: "auditor", Portal: "staff", Permissions: []string{"queue.read", "settings.manage"}}}
		if actor == "doctor" {
			detailedSubscribers = append(detailedSubscribers, core.Actor{ID: actor, Portal: "staff", Permissions: []string{"queue.read"}})
		}
		for _, subscriber := range detailedSubscribers {
			got, visible, err := a.projectEvent(t.Context(), subscriber, actor, event)
			if err != nil || !visible || got.Action != event.Action || got.Resource != event.Resource {
				t.Fatal("existing detailed identity notification entitlement changed", got, visible, err)
			}
		}
		var resource string
		if err := a.Engine.DB.QueryRow(`SELECT resource FROM outbox WHERE id=?`, event.ID).Scan(&resource); err != nil || resource != "child" {
			t.Fatal("projection changed original outbox", resource, err)
		}
	}
}
