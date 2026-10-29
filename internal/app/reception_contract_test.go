package app

import (
	"encoding/json"
	"testing"
)

func TestPublishedReceptionContractCoversCurrentWorkflow(t *testing.T) {
	var spec struct {
		Paths map[string]map[string]struct {
			Permission string `json:"x-permission"`
			Parameters []struct {
				Name     string `json:"name"`
				Required bool   `json:"required"`
			} `json:"parameters"`
			RequestBody json.RawMessage `json:"requestBody"`
		} `json:"paths"`
	}
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	cases := []struct{ method, path, permission string }{
		{"get", "staff/reception/day", "queue.read|queue.manage|visits.manage|visits.intake"},
		{"get", "staff/reception/slots", "queue.manage|visits.manage"},
		{"post", "staff/visits/{id}/queue/reorder", "queue.manage|visits.manage"},
		{"post", "staff/appointments/{id}/swap", "appointments.manage"},
		{"post", "staff/appointments/{id}/reorder", "appointments.manage"},
		{"put", "staff/appointments/{id}", "appointments.manage"},
		{"get", "staff/reception/booking-position", "appointments.manage"},
		{"get", "staff/reception/followups", "appointments.manage|appointments.review"},
		{"get", "staff/reception/intake-settings", "visits.intake"},
		{"get", "staff/reception/visits/{id}/preparation", "queue.read|queue.manage|visits.manage|visits.intake|results.capture|payments.record|payments.verify|refunds.request|refunds.approve|refunds.execute|reports.read|clinical.read|clinical.write"},
		{"put", "staff/reception/preferences", "queue.read|queue.manage|visits.manage|visits.intake|appointments.manage|results.capture|payments.record|payments.verify"},
		{"post", "guardian/booking-requests", ""},
		{"get", "staff/booking-requests", "appointments.review"},
		{"post", "staff/booking-requests/{id}/approve", "appointments.review"},
		{"get", "staff/patients/{id}/merge-preview", "patients.merge"},
		{"get", "staff/patients/{id}/attended-visits", "guardians.manage"},
		{"get", "staff/chat/recipients", "chat.use"},
		{"get", "staff/chat/{id}", "chat.use"},
		{"post", "staff/external-results", "results.capture"},
		{"post", "staff/visits/{id}/finish", "visits.finish"},
		{"put", "staff/records/{id}", "clinical.write"},
	}
	for _, c := range cases {
		t.Run(c.method+" "+c.path, func(t *testing.T) {
			operation, ok := spec.Paths["/api/v1/"+c.path][c.method]
			if !ok {
				t.Fatal("current reception workflow operation missing from public contract")
			}
			if operation.Permission != c.permission {
				t.Fatalf("permission=%q want%q", operation.Permission, c.permission)
			}
			if c.method == "post" || c.method == "put" {
				if len(operation.RequestBody) == 0 {
					t.Error("missing documented command body")
				}
				required := map[string]bool{}
				for _, p := range operation.Parameters {
					required[p.Name] = p.Required
				}
				if !required["Idempotency-Key"] || !required["X-CSRF-Token"] {
					t.Error("retry and CSRF command headers must remain required")
				}
			}
		})
	}
	for _, path := range []string{"/api/v1/staff/records/{id}/restrict", "/api/v1/staff/test-orders/{id}/restrict"} {
		if _, ok := spec.Paths[path]; ok {
			t.Errorf("retired guardian visibility path remains in the public contract: %s", path)
		}
	}
}
