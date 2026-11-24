package operations

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/workday"
)

// Calendar quotas constrain guardian self-service availability, while an
// authorized staff approval can select any valid timestamp independently.
func expectGuardianSlotsForBooking(t *testing.T, h *harness, body string, want int) {
	t.Helper()
	var input appointmentInput
	if err := json.Unmarshal([]byte(body), &input); err != nil {
		t.Fatal(err)
	}
	start, err := timeValue(input.StartAt)
	if err != nil {
		t.Fatal(err)
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		t.Fatal(err)
	}
	code, out := h.call("guardian", "GET", "appointments/slots?day="+start.In(loc).Format("2006-01-02")+"&visitType="+input.VisitType+"&priority="+input.Priority, "", "")
	if code != 200 {
		t.Fatalf("guardian availability: %d %v", code, out)
	}
	if available := len(out["data"].([]any)) > 0; available != (want == 200) {
		t.Fatalf("guardian availability=%v, expected status %d: %v", available, want, out)
	}
}

// Quota/anchor regressions now use the actual two-stage public workflow. This
// helper does not intercept harness.call or permit the disabled legacy route.
// Only its response adapter preserves the old tests' appointment assertions.
func portalRequestReservation(h *harness, body, key string) (int, map[string]any) {
	h.t.Helper()
	var input appointmentInput
	if err := json.Unmarshal([]byte(body), &input); err != nil {
		h.t.Fatal(err)
	}
	start, err := time.Parse(time.RFC3339, input.StartAt)
	if err != nil {
		h.t.Fatal(err)
	}
	// The guardian asks for the day; staff book the exact time on approval.
	request := map[string]any{"patientId": input.PatientID, "day": start.In(workday.Location()).Format("2006-01-02"), "visitType": input.VisitType, "priority": input.Priority, "notes": input.Notes}
	if input.CapacityOverride {
		request["capacityOverride"] = true
	} // deliberately unsupported for guardian requests
	code, out := h.call("guardian", "POST", "booking-requests", core.JSON(request), key+":request")
	if code != 200 {
		return code, out
	}
	pending := out["data"].(map[string]any)
	code, out = h.call("staff", "POST", "booking-requests/"+pending["id"].(string)+"/approve", core.JSON(map[string]any{"version": pending["version"], "startAt": input.StartAt}), key+":approval")
	if code == 200 {
		result := out["data"].(map[string]any)
		if result["outcome"] != "approved" {
			h.t.Fatalf("expected real approval, got %v", result)
		}
		return code, map[string]any{"data": result["appointment"]}
	}
	return code, out
}
func expectPortalApprovalResponse(t *testing.T, h *harness, body, key string, want int, errorCode string) map[string]any {
	t.Helper()
	code, out := portalRequestReservation(h, body, key)
	if code != want {
		t.Fatalf("request/approval expected%d got%d: %v", want, code, out)
	}
	if errorCode != "" && out["error"].(map[string]any)["code"] != errorCode {
		t.Fatalf("expected %s: %v", errorCode, out)
	}
	return out
}

func TestLegacyGuardianConfirmedAppointmentGetCancelStillWorks(t *testing.T) {
	h := setup(t)
	seedPortalAppointment(t, h, "legacy", "2026-10-06T10:00:00Z", "2026-10-06T10:20:00Z", "scheduled", "consult", "normal", "guardian", "g")
	code, out := h.call("guardian", "GET", "appointments?patientId=p", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	rows := out["data"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["id"] != "legacy" {
		t.Fatalf("legacy confirmation hidden: %v", rows)
	}
	code, out = h.call("guardian", "POST", "appointments/legacy/cancel", `{"version":1,"reason":"Changed plans"}`, "cancel")
	if code != 200 {
		t.Fatal(code, out)
	}
	var status string
	var requests int
	h.db.QueryRow("SELECT status FROM appointments WHERE id='legacy'").Scan(&status)
	h.db.QueryRow("SELECT COUNT(*) FROM booking_requests").Scan(&requests)
	if status != "cancelled" || requests != 0 {
		t.Fatalf("legacy appointment was migrated or not cancelled: %s/%d", status, requests)
	}
}
