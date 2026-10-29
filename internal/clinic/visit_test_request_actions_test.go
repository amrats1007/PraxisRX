package clinic

import (
	"strings"
	"testing"
)

func TestVisitTestRequestActionsRespectPermissionsVersionsAndOriginalVisit(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","instructions":"Original notes"}`, "request")
	path := "test-orders/" + id
	update := `{"version":1,"name":"Updated CBC","category":"imaging","instructions":"Changed notes"}`
	if code, out := h.actorCall([]string{"clinical.delete"}, path+"/update", update, "delete-cannot-edit"); code != 403 {
		t.Fatal(code, out)
	}
	if code, out := h.actorCall([]string{"clinical.write"}, path+"/update", update, "edit"); code != 200 {
		t.Fatal(code, out)
	}
	h.expect("staff", path+"/update", update, "stale-edit", 409)
	remove := `{"version":2}`
	if code, out := h.actorCall([]string{"clinical.write"}, path+"/cancel", remove, "edit-cannot-delete"); code != 403 {
		t.Fatal(code, out)
	}
	for range 2 {
		code, out := h.actorCall([]string{"clinical.delete"}, path+"/cancel", remove, "remove")
		if code != 200 {
			t.Fatal(code, out)
		}
		order := out["data"].(map[string]any)
		if order["patientId"] != "p" || order["visitId"] != "v" || order["status"] != "cancelled" || order["version"] != float64(3) || !strings.Contains(order["instructions"].(string), "Changed notes") {
			t.Fatal("original request and visit must remain intact", order)
		}
	}
	h.expect("staff", path+"/update", `{"version":3,"name":"Reopen cancelled","category":"lab"}`, "edit-cancelled", 409)
	resulted := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"Saved CBC","category":"lab"}`, "saved-request")
	h.expect("staff", "test-orders/"+resulted+"/result", `{"version":1,"result":{"text":"Recorded result"}}`, "saved-result", 200)
	h.expect("staff", "test-orders/"+resulted+"/cancel", `{"version":2,"reason":"Remove result"}`, "remove-result", 409)
}

func TestVisitTestRequestDeletionReasonIsOptional(t *testing.T) {
	for _, tc := range []struct {
		name, payload, instructions string
	}{
		{"omitted", `{"version":1}`, "Original notes"},
		{"empty", `{"version":1,"reason":""}`, "Original notes"},
		{"blank", `{"version":1,"reason":"  "}`, "Original notes"},
		{"legacy reason", `{"version":1,"reason":"Duplicate request"}`, "Original notes\nCancellation: Duplicate request"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","instructions":"Original notes"}`, "request")
			code, out := h.actorCall([]string{"clinical.delete"}, "test-orders/"+id+"/cancel", tc.payload, "remove")
			if code != 200 {
				t.Fatal(code, out)
			}
			order := out["data"].(map[string]any)
			if order["status"] != "cancelled" || order["instructions"] != tc.instructions || order["version"] != float64(2) {
				t.Fatal(order)
			}
		})
	}
}
