package clinic

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// legacyPrivateRecord seeds historical privacy metadata without restoring the
// retired management workflow. Retain its version bump for revision fixtures.
func (h *harness) legacyPrivateRecord(id, reason string) {
	h.t.Helper()
	if _, err := h.db.Exec(`UPDATE records SET restricted=1,restriction_reason=?,version=version+1 WHERE id=?`, reason, id); err != nil {
		h.t.Fatal(err)
	}
}

func (h *harness) legacyPrivateOrder(id string) {
	h.t.Helper()
	if _, err := h.db.Exec(`UPDATE test_orders SET restricted=1,version=version+1 WHERE id=?`, id); err != nil {
		h.t.Fatal(err)
	}
	if _, err := h.db.Exec(`UPDATE records SET restricted=1,version=version+1 WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=?`, id); err != nil {
		h.t.Fatal(err)
	}
}

func TestRetiredVisibilityEndpointsCannotChangeHistoricalPrivacy(t *testing.T) {
	h := setup(t)
	record := h.create("records", `{"patientId":"p","kind":"note","body":{"text":"Historical private note"}}`, "note")
	order := h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "order")
	h.expect("staff", "test-orders/"+order+"/result", `{"version":1,"result":{"value":4}}`, "result", 200)
	h.legacyPrivateRecord(record, "Retained privacy")
	h.legacyPrivateOrder(order)
	for _, path := range []string{"records/" + record + "/restrict", "test-orders/" + order + "/restrict"} {
		for _, restricted := range []bool{false, true} {
			code, out := h.call("staff", "POST", path, core.JSON(map[string]any{"version": 2, "restricted": restricted, "reason": "Attempted update"}), core.ID())
			if code != 404 && code != 405 {
				t.Fatal("retired visibility route is available", path, code, out)
			}
		}
	}
	var private, version int
	var reason string
	if err := h.db.QueryRow(`SELECT restricted,restriction_reason,version FROM records WHERE id=?`, record).Scan(&private, &reason, &version); err != nil || private != 1 || version != 2 || reason != "Retained privacy" {
		t.Fatalf("historical record changed: restricted=%d version=%d reason=%q err=%v", private, version, reason, err)
	}
	if err := h.db.QueryRow(`SELECT restricted,version FROM test_orders WHERE id=?`, order).Scan(&private, &version); err != nil || private != 1 || version != 3 {
		t.Fatalf("historical order changed: restricted=%d version=%d err=%v", private, version, err)
	}
	for _, table := range []string{"commands", "audit", "outbox"} {
		var count int
		if err := h.db.QueryRow(`SELECT COUNT(*) FROM ` + table + ` WHERE action IN ('record.restrict','test.restrict')`).Scan(&count); err != nil || count != 0 {
			t.Fatalf("retired visibility write persisted to %s: count=%d err=%v", table, count, err)
		}
	}
	for _, path := range []string{"records/" + record, "test-orders/" + order} {
		if code, out := h.call("guardian", "GET", path, "", ""); code != 404 {
			t.Fatal("retained private data exposed", path, code, out)
		}
	}
}
