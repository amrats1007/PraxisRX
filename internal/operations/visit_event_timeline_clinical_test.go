package operations

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// Clinical actions taken during a visit (orders, amendments, prints, results
// captured later) must all appear on that visit's timeline with their own facts.
func TestVisitEventTimelineShowsTestOrdersAmendmentsPrintsAndCapturedResults(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	for _, q := range []string{
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('other-visit','p','consult','normal','2026-10-01T08:00:00Z','2026-10-01T08:05:00Z',1,'[]','2026-10-01T08:05:00Z')`,
		`INSERT INTO test_orders(id,patient_id,visit_id,name,category,instructions,status,version,created_at) VALUES('order-cbc','p','timeline-visit','CBC with differential','laboratory','Fasting'||char(10)||'Cancellation: Parent declined','cancelled',3,'2026-10-06T08:10:00Z')`,
		`INSERT INTO test_orders(id,patient_id,visit_id,name,category,instructions,status,version,created_at) VALUES('order-legacy','p','timeline-visit','Chest X-ray','imaging','',  'ordered',1,'2026-10-06T08:11:00Z')`,
		`INSERT INTO test_orders(id,patient_id,visit_id,name,category,status,version,created_at) VALUES('order-elsewhere','p','other-visit','Urine','laboratory','ordered',1,'2026-10-01T08:10:00Z')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('dx-original','p','timeline-visit','diagnosis','{}','s','2026-10-06T08:15:00Z')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,source_id,created_by,created_at) VALUES('dx-amended','p','timeline-visit','diagnosis','{"amendment":{"sourceId":"dx-original","reason":"Corrected laterality"}}','dx-original','s','2026-10-06T08:16:00Z')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('later-result','p','other-visit','test_result','{"testOrderId":"order-elsewhere","resultVisitId":"timeline-visit"}','s','2026-10-06T08:18:00Z')`,
		`INSERT INTO print_templates(id,name,body,status,created_at) VALUES('tpl','Prescription','{}','published','2026-10-01T00:00:00Z')`,
		`INSERT INTO print_artifacts(id,patient_id,record_id,template_id,template_version,record_version,hash,blob_key,created_by,created_at) VALUES('print-1','p','dx-amended','tpl',1,1,'h','blob-1','s','2026-10-06T08:20:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
	timelineReceipt(t, h, "order", "s", "test.create", "p", "2026-10-06T08:10:00Z", `{"id":"order-cbc","patientId":"p","visitId":"timeline-visit","name":"CBC","category":"laboratory","instructions":"Fasting","status":"ordered","version":1}`)
	timelineReceipt(t, h, "order-edit", "s", "test.update", "order-cbc", "2026-10-06T08:12:00Z", `{"id":"order-cbc","patientId":"p","visitId":"timeline-visit","name":"CBC with differential","category":"laboratory","instructions":"Fasting","status":"ordered","version":2}`)
	timelineReceipt(t, h, "order-cancel", "s", "test.cancel", "order-cbc", "2026-10-06T08:14:00Z", `{"id":"order-cbc","patientId":"p","visitId":"timeline-visit","name":"CBC with differential","category":"laboratory","instructions":"Fasting\nCancellation: Parent declined","status":"cancelled","version":3}`)
	// A receipt for another visit's order must never leak into this visit.
	timelineReceipt(t, h, "order-other", "s", "test.create", "p", "2026-10-01T08:10:00Z", `{"id":"order-elsewhere","patientId":"p","visitId":"other-visit","name":"Urine","category":"laboratory","status":"ordered","version":1}`)

	code, events, w := timelineRead(t, h, "?patientId=p&limit=50", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	created := timelineAction(events, "test.create")
	if len(created) != 2 {
		t.Fatalf("expected one creation per order of this visit: %s", core.JSON(created))
	}
	if created[0]["resourceId"] != "order-cbc" || created[0]["actorNameEn"] != "Doctor English" || created[0]["details"].(map[string]any)["testName"] != "CBC" {
		t.Fatal("order creation lost its original snapshot", created[0])
	}
	if legacy := created[1]; legacy["resourceId"] != "order-legacy" || legacy["snapshotAvailable"] != true || legacy["details"].(map[string]any)["testName"] != "Chest X-ray" {
		t.Fatal("unmodified legacy order should keep its original details", legacy)
	}
	update := timelineAction(events, "test.update")
	if len(update) != 1 || len(update[0]["changes"].([]any)) != 1 {
		t.Fatalf("order edit: %s", core.JSON(update))
	}
	if change := update[0]["changes"].([]any)[0].(map[string]any); change["field"] != "testName" || change["before"] != "CBC" || change["after"] != "CBC with differential" {
		t.Fatal("order edit diff", change)
	}
	cancel := timelineAction(events, "test.cancel")
	if len(cancel) != 1 || cancel[0]["reason"] != "Parent declined" || cancel[0]["details"].(map[string]any)["instructions"] != "Fasting" {
		t.Fatalf("order cancellation: %s", core.JSON(cancel))
	}
	if changes := cancel[0]["changes"].([]any); len(changes) != 1 || changes[0].(map[string]any)["field"] != "testStatus" || changes[0].(map[string]any)["after"] != "cancelled" {
		t.Fatal("cancellation should change only the order status", changes)
	}
	amend := timelineAction(events, "record.amend")
	if len(amend) != 1 || amend[0]["reason"] != "Corrected laterality" {
		t.Fatalf("amendment reason: %s", core.JSON(amend))
	}
	prints := timelineAction(events, "record.print")
	if len(prints) != 1 || prints[0]["recordId"] != "dx-amended" || prints[0]["occurredAt"] != "2026-10-06T08:20:00Z" || prints[0]["actorNameEn"] != "Doctor English" {
		t.Fatalf("print event: %s", core.JSON(prints))
	}
	found := false
	for _, event := range timelineAction(events, "record.create") {
		found = found || event["recordId"] == "later-result"
	}
	if !found {
		t.Fatal("result captured during this visit is missing", core.JSON(events))
	}
	for i := 1; i < len(events); i++ {
		if events[i-1]["occurredAt"].(string) > events[i]["occurredAt"].(string) {
			t.Fatal("timeline is not chronological", core.JSON(events))
		}
	}
	for _, event := range events {
		if event["resourceId"] == "order-elsewhere" {
			t.Fatal("another visit's order leaked", event)
		}
	}
}
