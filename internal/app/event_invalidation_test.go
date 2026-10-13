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
		{"record restriction", "record.restrict", "private-record", "signed", false, "record.visibility.changed"},
		{"restricted ancestor", "record.restrict", "private-record", "superseded", true, "record.visibility.changed"},
		{"typed result revision", "test.result", "order", "signed", false, "test.visibility.changed"},
		{"document result revision", "test.attachment", "order", "signed", false, "test.visibility.changed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a, _, guardian := fileFixture(t)
			kind, body := "note", `{"text":"protected content"}`
			if strings.HasPrefix(tc.action, "test.") {
				kind, body = "test_result", `{"testOrderId":"order","text":"protected result"}`
			}
			execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,restricted,signed_at,created_by,created_at) VALUES('private-record','child',?,?,?,1,?,'doctor',?)", kind, body, tc.rootStatus, core.Now(), core.Now())
			if tc.signedChild {
				execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,source_id,signed_at,created_by,created_at) VALUES('private-descendant','child','note','{}','signed','private-record',?,'doctor',?)", core.Now(), core.Now())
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
	execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,signed_at,created_by,created_at) VALUES('private-record','child','note','{}','signed',?,'doctor',?)", core.Now(), core.Now())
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
		{"queue.read", "visit.arrive", "present", "reception.queue.changed", "queue", true},
		{"queue.manage", "visit.queue", "present", "reception.queue.changed", "queue", true},
		{"visits.manage", "room.enter", "present", "reception.queue.changed", "queue", true},
		{"visits.intake", "visit.observations", "present", "reception.queue.changed", "queue", true},
		{"visits.intake", "visit.cancel", "cancelled", "reception.queue.changed", "queue", true},
		{"visits.intake", "appointment.cancel", "private-appointment", "", "", false},
		{"visits.intake", "payment.cash", "event-child", "reception.queue.changed", "queue", true},
		{"visits.intake", "record.create", "event-child", "reception.queue.changed", "queue", true},
		{"visits.intake", "payment.cash", "unrelated", "", "", false},
		{"visits.intake", "appointment.book", "private-appointment", "", "", false},
		{"queue.read", "appointment.book", "private-appointment", "", "", false},
		{"appointments.manage", "appointment.book", "private-appointment", "appointment.book", "private-appointment", true},
		{"appointments.review", "appointment.book", "private-appointment", "", "", false},
		{"queue.read", "payment.record", "private-payment", "reception.queue.changed", "queue", true},
		{"queue.read", "record.sign", "private-record", "reception.queue.changed", "queue", true},
		{"queue.read", "test.result", "private-order", "reception.queue.changed", "queue", true},
		{"patients.read", "visit.arrive", "present", "visit.arrive", "present", true},
		{"payments.record", "payment.record", "private-payment", "payment.record", "private-payment", true},
		{"clinical.read", "record.sign", "private-record", "record.sign", "private-record", true},
		{"visits.intake|payments.record", "payment.cash", "event-child", "payment.cash", "event-child", true},
		{"visits.intake|clinical.read", "record.sign", "private-record", "record.sign", "private-record", true},
	} {
		user := core.Actor{ID: "worker", Portal: "staff", Permissions: strings.Split(tc.permission, "|")}
		got, visible, err := a.projectEvent(t.Context(), user, "another", Event{ID: "event", Action: tc.action, Resource: tc.resource})
		if err != nil || visible != tc.visible || (visible && (got.Action != tc.wantAction || got.Resource != tc.wantResource)) {
			t.Errorf("%+v: %+v %v %v", tc, got, visible, err)
		}
	}
}
