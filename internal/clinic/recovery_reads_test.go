package clinic

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"testing"
)

func recoveryRead(h *harness, perms []string, path string) (int, map[string]any) {
	r := httptest.NewRequest("GET", "/api/v1/staff/"+path, nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: perms}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}
func TestRecoveryAdvanceReaderExactOriginalStateAndLiveAuthority(t *testing.T) {
	h, p := advanceFixture(t)
	link := h.create("appointments/a/advance-payments", fmt.Sprintf(`{"paymentId":%q,"amountMinor":1000,"reason":"reserve"}`, p), "held")
	if _, err := h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('root','Root','now');UPDATE patients SET canonical_id='root' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	path := "appointments/a/advance-payments?patientId=p&paymentId=" + p + "&id=" + link + "&limit=1"
	code, out := recoveryRead(h, []string{"payments.record"}, path)
	if code != 200 {
		t.Fatal(code, out)
	}
	rows := out["data"].([]any)
	if len(rows) != 1 {
		t.Fatal(rows)
	}
	x := rows[0].(map[string]any)
	if x["patientId"] != "p" || x["paymentPatientId"] != "p" || x["appointmentId"] != "a" || x["paymentId"] != p || x["state"] != "held" || x["version"] != float64(1) || x["appointmentStatus"] != "scheduled" || x["appointmentVersion"] != float64(1) {
		t.Fatal(x)
	}
	for _, bad := range []string{"appointments/a/advance-payments?patientId=root", "appointments/a2/advance-payments?patientId=p&id=" + link} {
		code, out = recoveryRead(h, []string{"payments.record"}, bad)
		if code == 200 && len(out["data"].([]any)) != 0 {
			t.Fatal("unrelated anchor exposed", out)
		}
	}
	code, _ = recoveryRead(h, []string{"queue.read"}, path)
	if code != 403 {
		t.Fatal(code)
	}
	h.db.Exec(`UPDATE users SET permissions='["payments.verify"]' WHERE id='s'`)
	code, _ = recoveryRead(h, []string{"payments.record"}, path)
	if code != 403 {
		t.Fatal("disjoint claimed/stored", code)
	}
	h.db.Exec(`UPDATE users SET permissions='["payments.record"]',must_change=1 WHERE id='s'`)
	code, _ = recoveryRead(h, []string{"payments.record"}, path)
	if code != 403 {
		t.Fatal("restricted", code)
	}
	h.db.Exec(`UPDATE users SET must_change=0 WHERE id='s';UPDATE appointment_advances SET state='released',version=2 WHERE id='` + link + `'`)
	code, out = recoveryRead(h, []string{"payments.record"}, path)
	if code != 200 || out["data"].([]any)[0].(map[string]any)["state"] != "released" {
		t.Fatal(code, out)
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointment_advance_history`).Scan(&count)
	if count != 1 {
		t.Fatal("GET wrote history", count)
	}
}
func TestRecoveryClosedRegisterReaderUsesRealAuditWithoutInventedVersion(t *testing.T) {
	h, _ := advanceFixture(t)
	code, out := h.call("staff", "GET", "register", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	h.expect("staff", "register/"+id+"/close", `{"countedMinor":10000,"reason":"end shift"}`, "close", 200)
	code, out = recoveryRead(h, []string{"payments.record"}, "register/"+id)
	if code != 200 {
		t.Fatal(code, out)
	}
	x := out["data"].(map[string]any)
	if x["id"] != id || x["closedBy"] != "s" || x["closedAt"] == nil || x["openedBy"] != "s" {
		t.Fatal(x)
	}
	if _, ok := x["version"]; ok {
		t.Fatal("invented version", x)
	}
	code, _ = recoveryRead(h, []string{"queue.read"}, "register/"+id)
	if code != 403 {
		t.Fatal(code)
	}
	h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'`)
	code, _ = recoveryRead(h, []string{"payments.record"}, "register/"+id)
	if code != 403 {
		t.Fatal("revoked", code)
	}
}
func TestRecoveryBookingReportLinkFiltersBeforePageAndPreservesGuardianDTO(t *testing.T) {
	h, _ := advanceFixture(t)
	h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('paymentChannels','[{"id":"bank","enabled":true}]','now')`)
	id := h.create("transfer-reports", `{"patientId":"p","appointmentId":"a","amountMinor":1000,"channelId":"bank","reference":"linked","transferredAt":"2026-10-06T08:00:00Z"}`, "linked")
	h.create("transfer-reports", `{"patientId":"p","appointmentId":"a2","amountMinor":1000,"channelId":"bank","reference":"other","transferredAt":"2026-10-06T08:00:00Z"}`, "other")
	path := "transfer-reports?patientId=p&appointmentId=a&limit=1"
	code, out := recoveryRead(h, []string{"payments.verify"}, path)
	if code != 200 {
		t.Fatal(code, out)
	}
	rows := out["data"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["id"] != id || rows[0].(map[string]any)["appointmentId"] != "a" {
		t.Fatal(out)
	}
	guardianCode, guardianOut := h.call("guardian", "POST", "transfer-reports", `{"patientId":"p","amountMinor":1000,"channelId":"bank","reference":"guardian","transferredAt":"2026-10-06T08:00:00Z"}`, "guardian-report")
	if guardianCode != 200 {
		t.Fatal(guardianCode, guardianOut)
	}
	code, out = h.call("guardian", "GET", "transfer-reports?patientId=p", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	if len(out["data"].([]any)) != 1 {
		t.Fatal("guardian reader must return its actual own report", out)
	}
	for _, r := range out["data"].([]any) {
		if _, ok := r.(map[string]any)["appointmentId"]; ok {
			t.Fatal("guardian projection changed", r)
		}
	}
	h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'`)
	code, _ = recoveryRead(h, []string{"payments.verify"}, path)
	if code != 403 {
		t.Fatal(code)
	}
}
func TestRecoveryExternalProjectsLinkedRecordVersionWithoutGenericRead(t *testing.T) {
	h := setup(t)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","result":{}}`, "capture")
	code, out := recoveryRead(h, []string{"clinical.sign"}, "external-results/"+id)
	if code != 200 {
		t.Fatal(code, out)
	}
	x := out["data"].(map[string]any)
	if x["recordVersion"] != float64(1) {
		t.Fatal(x)
	}
	rec := x["recordId"].(string)
	h.expect("staff", "records/"+rec+"/restrict", `{"version":1,"restricted":true,"reason":"sensitive"}`, "restrict", 200)
	code, out = recoveryRead(h, []string{"results.capture"}, "external-results/"+id)
	if code != 200 || out["data"].(map[string]any)["recordVersion"] != float64(2) {
		t.Fatal(code, out)
	}
	code, _ = recoveryRead(h, []string{"results.capture"}, "records/"+rec)
	if code != 403 {
		t.Fatal("generic read granted", code)
	}
}

func TestRecoveryProofAuthorityUsesSpecificExistingReaderSets(t *testing.T) {
	h, p := advanceFixture(t)
	link := h.create("appointments/a/advance-payments", fmt.Sprintf(`{"paymentId":%q,"amountMinor":1000,"reason":"reserve"}`, p), "held")
	_, out := h.call("staff", "GET", "register", "", "")
	register := out["data"].(map[string]any)["id"].(string)
	for _, test := range []struct {
		permission, path string
		want             int
	}{
		{"reports.read", "appointments/a/advance-payments?patientId=p&id=" + link, 403},
		{"reports.read", "register/" + register, 403},
		{"reports.read", "transfer-reports?patientId=p&appointmentId=a", 403},
		{"refunds.request", "appointments/a/advance-payments?patientId=p&id=" + link, 200},
		{"refunds.request", "register/" + register, 403},
		{"refunds.request", "transfer-reports?patientId=p&appointmentId=a", 403},
		{"refunds.execute", "register/" + register, 200},
	} {
		h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON([]string{test.permission}))
		code, out := recoveryRead(h, []string{test.permission}, test.path)
		if code != test.want {
			t.Fatal(test, code, out)
		}
	}
	h.db.Exec(`UPDATE users SET permissions='["*"]',active=0 WHERE id='s'`)
	code, _ := recoveryRead(h, []string{"payments.record"}, "register/"+register)
	if code != 403 {
		t.Fatal("inactive", code)
	}
	h.db.Exec(`UPDATE users SET active=1 WHERE id='s'`)
	var before, after int
	h.db.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&before)
	for _, path := range []string{"register/" + register, "appointments/a/advance-payments?patientId=p&id=" + link, "transfer-reports?patientId=p&appointmentId=a"} {
		code, out := recoveryRead(h, []string{"payments.record"}, path)
		if code != 200 {
			t.Fatal(code, out)
		}
	}
	h.db.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&after)
	if before != after {
		t.Fatal("GET wrote commands", before, after)
	}
}
