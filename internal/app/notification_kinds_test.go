package app

import (
	"sort"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// bellItems reads an account's notification centre as the browser does.
func bellItems(t *testing.T, a *App, c fileClient) map[string]map[string]any {
	t.Helper()
	items := notificationFeedItems(t, fileJSON(t, a, c, "GET", "/api/v1/"+c.portal+"/notifications?limit=100", "", ""))
	out := map[string]map[string]any{}
	for _, raw := range items {
		item := raw.(map[string]any)
		out[item["id"].(string)] = item
	}
	return out
}

func bellIDs(items map[string]map[string]any) string {
	ids := []string{}
	for id := range items {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	return strings.Join(ids, ",")
}

func outboxEvent(t *testing.T, a *App, id, actor, action, resource, stamp string) {
	t.Helper()
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)`, id, actor, action, resource, stamp)
}

func commandReceipt(t *testing.T, a *App, key, actor, action, resource, response, stamp string) {
	t.Helper()
	execFixture(t, a, `INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES(?,?,?,?,'synthetic',?,?)`, actor, key, action, resource, response, stamp)
}

func TestStaffKindsReachOnlyThePeopleWhoAct(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	reviewer := fileActor(t, a, "reviewer", "staff", []string{"appointments.review"})
	booker := fileActor(t, a, "booker", "staff", []string{"appointments.read"})
	cashier := fileActor(t, a, "cashier", "staff", []string{"payments.record", "refunds.request"})
	colleague := fileActor(t, a, "colleague", "staff", []string{"payments.record"})
	execFixture(t, a, `INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('payment','child','cash',500,'cashier',?)`, core.Now())
	execFixture(t, a, `INSERT INTO refunds(id,payment_id,amount_minor,reason,requested_by,created_at) VALUES('refund','payment',100,'x','cashier',?),('own-refund','payment',100,'x','doctor',?)`, core.Now(), core.Now())

	outboxEvent(t, a, "booking", "guardian", "booking_request.create", "child", core.Now())
	outboxEvent(t, a, "approved", "doctor", "refund.approve", "refund", core.Now())
	outboxEvent(t, a, "own-approved", "doctor", "refund.approve", "own-refund", core.Now())
	// A guardian's test result also writes an automatic message: one bell only.
	submitted := core.Now()
	outboxEvent(t, a, "submitted", "guardian", "test.guardian_submit", "order", submitted)
	outboxEvent(t, a, "auto-message", "guardian", "conversation.message", "guardian", submitted)
	message := core.Now()
	commandReceipt(t, a, "message", "guardian", "conversation.message", "guardian", "{}", message)
	outboxEvent(t, a, "message", "guardian", "conversation.message", "guardian", message)
	for i, action := range []string{"visit.arrive", "visit.room_entry", "visit.finish", "backup.snapshot", "workday_rollover", "settings.update", "record.print", "appointment.book"} {
		outboxEvent(t, a, "routine-"+string(rune('a'+i)), "someone", action, "child", core.Now())
	}

	if got := bellIDs(bellItems(t, a, reviewer)); got != "booking" {
		t.Fatalf("booking reviewer bell %s", got)
	}
	items := bellItems(t, a, doctor)
	if got := bellIDs(items); got != "booking,message,submitted" {
		t.Fatalf("administrator bell %s", got)
	}
	if item := items["booking"]; item["titleAr"] != "طلب حجز جديد" || item["kind"] != "staff.booking_requests" || item["action"] != "booking_request.changed" {
		t.Fatalf("booking request title or projection %v", item)
	}
	if items["submitted"]["titleEn"] != "Test Result from Guardian" {
		t.Fatal(items["submitted"])
	}
	// Appointment readers keep the shared guardian inbox, but are not reviewers.
	if got := bellIDs(bellItems(t, a, booker)); got != "message" {
		t.Fatalf("appointment readers are not reviewers: %s", got)
	}
	if got := bellIDs(bellItems(t, a, cashier)); got != "approved" {
		t.Fatalf("requester bell %s", got)
	}
	if got := bellIDs(bellItems(t, a, colleague)); got != "" {
		t.Fatalf("refund outcomes reach only the requester: %s", got)
	}
	if got := bellIDs(bellItems(t, a, guardian)); got != "" {
		t.Fatalf("guardian bell %s", got)
	}
	var stored int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM notification_decisions WHERE event_id LIKE 'routine-%' OR event_id IN ('auto-message','own-approved')`).Scan(&stored); err != nil || stored != 0 {
		t.Fatalf("routine, automatic or own events stored %d decisions: %v", stored, err)
	}
}

func TestGuardianKindsFollowPrivacyAndPrimaryEvents(t *testing.T) {
	a, _, guardian := fileFixture(t)
	other := fileActor(t, a, "other-guardian", "guardian", []string{})
	for _, kind := range []string{"terms", "privacy", "refund"} {
		execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('other-guardian',?,?)", kind, core.Now())
	}
	for _, id := range []string{"moved", "shifted", "swapped", "booked"} {
		execFixture(t, a, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES(?,'child','2026-12-20T08:00:00Z','2026-12-20T08:15:00Z','consultation','normal','reception',0,'doctor',?)`, id, core.Now())
	}
	execFixture(t, a, `UPDATE test_orders SET status='resulted' WHERE id='order'`)
	execFixture(t, a, `INSERT INTO test_orders(id,patient_id,name,category,status,restricted,created_at) VALUES('hidden-order','child','TSH','lab','resulted',1,?)`, core.Now())
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('result','child','test_result','{"testOrderId":"order"}','saved','doctor',?),('hidden-result','child','test_result','{"testOrderId":"hidden-order"}','saved','doctor',?)`, core.Now(), core.Now())
	execFixture(t, a, `INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('payment','child','cash',500,'doctor',?)`, core.Now())
	execFixture(t, a, `INSERT INTO refunds(id,payment_id,amount_minor,reason,requested_by,created_at) VALUES('refund','payment',100,'x','guardian',?)`, core.Now())

	moved := core.Now()
	commandReceipt(t, a, "moved", "doctor", "appointment.update", "moved", "{}", moved)
	outboxEvent(t, a, "moved", "doctor", "appointment.update", "moved", moved)
	// Bookings that only shift position are written by the command for others.
	outboxEvent(t, a, "shifted", "doctor", "appointment.update", "shifted", moved)
	swapped := core.Now()
	commandReceipt(t, a, "swap", "doctor", "appointment.swap", "elsewhere", "{}", swapped)
	outboxEvent(t, a, "swapped", "doctor", "appointment.update", "swapped", swapped)
	booked := core.Now()
	commandReceipt(t, a, "book", "doctor", "appointment.book", "child", `{"id":"booked"}`, booked)
	outboxEvent(t, a, "booked", "doctor", "appointment.book", "child", booked)
	outboxEvent(t, a, "result", "doctor", "test.result", "order", core.Now())
	outboxEvent(t, a, "hidden-result", "doctor", "test.result", "hidden-order", core.Now())
	outboxEvent(t, a, "refund", "doctor", "refund.approve", "refund", core.Now())
	message := core.Now()
	commandReceipt(t, a, "message", "doctor", "conversation.message", "guardian", "{}", message)
	outboxEvent(t, a, "message", "doctor", "conversation.message", "guardian", message)
	outboxEvent(t, a, "room", "doctor", "visit.room_entry", "child", core.Now())

	items := bellItems(t, a, guardian)
	if got := bellIDs(items); got != "booked,message,moved,refund,result,swapped" {
		t.Fatalf("guardian bell %s", got)
	}
	if item := items["booked"]; item["resource"] != "booked" || item["titleAr"] != "تم حجز موعد جديد" {
		t.Fatalf("staff booking must name the appointment, never the selected patient: %v", item)
	}
	if item := items["result"]; item["action"] != "test.visibility.changed" || item["resource"] != "child" || item["titleEn"] != "New Test Result" {
		t.Fatalf("result notification must keep its privacy projection: %v", item)
	}
	if got := bellIDs(bellItems(t, a, other)); got != "" {
		t.Fatalf("an unrelated guardian was notified: %s", got)
	}
	// Live refresh still reaches the bound guardian for a staff booking.
	events, _, err := a.eventList(t.Context(), core.Actor{ID: "guardian", Portal: "guardian"}, 0)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, e := range events {
		found = found || e.ID == "booked" && e.Resource == "booked"
	}
	if !found {
		t.Fatal("staff booking no longer refreshes the guardian's appointments")
	}
}
