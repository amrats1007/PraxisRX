package clinic

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func (h *harness) vaccineRequest(actor core.Actor, method, path, body, key string) (int, map[string]any) {
	h.t.Helper()
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), actor))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		h.t.Fatal(err)
	}
	return w.Code, out
}

func seedVaccineOptions(t *testing.T, h *harness) (string, string) {
	t.Helper()
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":1,"openHours":4}`, "vaccine-product")
	receipt := h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"SAFE","expiresAt":"2026-10-08T00:00:00Z","containers":1}`, "vaccine-receive", 200)
	return product, receipt["data"].(map[string]any)["containerIds"].([]any)[0].(string)
}

func TestVaccineOptionsGiveOperationalCapabilitiesNoInventoryAuthority(t *testing.T) {
	h := setup(t)
	product, containerID := seedVaccineOptions(t, h)
	for _, permission := range []string{"clinical.write", "vaccinations.administer", "stock.manage"} {
		t.Run(permission, func(t *testing.T) {
			actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{permission}}
			code, out := h.vaccineRequest(actor, "GET", "vaccine-options", "", "")
			if code != 200 {
				t.Fatal(code, out)
			}
			options := out["data"].(map[string]any)
			products := options["products"].([]any)
			containers := options["containers"].([]any)
			if len(options) != 2 || len(products) != 1 || len(containers) != 1 {
				t.Fatal("unexpected operational projection", options)
			}
			p, c := products[0].(map[string]any), containers[0].(map[string]any)
			if len(p) != 3 || p["id"] != product || p["name"] != "Vaccine" || p["unit"] != "dose" || len(c) != 3 || c["id"] != containerID || c["productId"] != product || c["balance"] != float64(5) {
				t.Fatal("operational selector leaked inventory administration data", options)
			}
			if permission != "stock.manage" {
				for _, request := range []struct{ method, path string }{{"GET", "stock"}, {"GET", "stock/movements"}, {"POST", "stock/products"}, {"POST", "stock/receive"}, {"POST", "stock/containers/" + containerID + "/adjust"}, {"POST", "stock/containers/" + containerID + "/open"}, {"POST", "stock/containers/" + containerID + "/quarantine"}} {
					code, out = h.vaccineRequest(actor, request.method, request.path, `{}`, "inventory-denied-"+core.ID())
					if code != 403 {
						t.Fatal("vaccine selector broadened inventory authority", request, code, out)
					}
				}
			}
		})
	}
	for _, actor := range []core.Actor{{ID: "s", Portal: "staff", Permissions: []string{"clinical.read"}}, {ID: "s", Portal: "staff", Permissions: []string{"tasks.manage"}}, {ID: "s", Portal: "staff", Permissions: []string{"patients.read"}}, {ID: "g", Portal: "guardian", Permissions: []string{"*"}}, {}} {
		code, out := h.vaccineRequest(actor, "GET", "vaccine-options", "", "")
		want := 403
		if actor.ID == "" {
			want = 401
		}
		if code != want {
			t.Fatal("unqualified selector access", actor, code, out)
		}
	}
	var commands, audit, movements int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM commands").Scan(&commands); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM audit").Scan(&audit); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM stock_movements").Scan(&movements); err != nil {
		t.Fatal(err)
	}
	if commands != 2 || audit != 2 || movements != 1 {
		t.Fatal("read endpoint or denied requests wrote inventory", commands, audit, movements)
	}
}

func TestVaccineOptionsExcludeUnusableContainers(t *testing.T) {
	h := setup(t)
	product, usable := seedVaccineOptions(t, h)
	for index, alteration := range []string{"UPDATE stock_containers SET quarantined=1 WHERE id=?", "UPDATE stock_lots SET quarantined=1 WHERE id=(SELECT lot_id FROM stock_containers WHERE id=?)", "UPDATE stock_lots SET expires_at='2026-10-06T09:00:00Z' WHERE id=(SELECT lot_id FROM stock_containers WHERE id=?)", "UPDATE stock_containers SET opened_at='2026-10-06T04:00:00Z',usable_until='2026-10-06T08:00:00Z' WHERE id=?", "UPDATE stock_movements SET quantity=0 WHERE container_id=?"} {
		receipt := h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"FILTER-`+string(rune('A'+index))+`","expiresAt":"2026-10-08T00:00:00Z","containers":1}`, "filter-"+core.ID(), 200)
		containerID := receipt["data"].(map[string]any)["containerIds"].([]any)[0].(string)
		if _, err := h.db.Exec(alteration, containerID); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.vaccineRequest(core.Actor{ID: "s", Portal: "staff", Permissions: []string{"vaccinations.administer"}}, "GET", "vaccine-options", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	containers := out["data"].(map[string]any)["containers"].([]any)
	if len(containers) != 1 || containers[0].(map[string]any)["id"] != usable {
		t.Fatal("unusable container was offered", containers)
	}
}

func TestVaccinationCapabilityConsumesOnlySignedTaskWithoutInventoryGrant(t *testing.T) {
	h := setup(t)
	product, containerID := seedVaccineOptions(t, h)
	sourceBody := `{"postTask":{"kind":"vaccine","title":"Give vaccine","productId":"` + product + `","quantity":1,"doseAmount":0.5,"doseUnit":"ml"}}`
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('order','p','v','vaccine_plan',?,'signed','s','2026-10-06T09:00:00Z','s','2026-10-06T09:00:00Z')`, sourceBody); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:55:00Z','s','2026-10-06T09:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO tasks(id,patient_id,visit_id,record_id,title,kind,body,created_at) VALUES('task','p','v','order','Give vaccine','vaccine',?,'2026-10-06T09:00:00Z')`, `{"productId":"`+product+`","quantity":1,"doseAmount":0.5,"doseUnit":"ml"}`); err != nil {
		t.Fatal(err)
	}
	body := `{"version":1,"status":"completed","containerId":"` + containerID + `","result":{"doseAmount":0.5,"doseUnit":"ml","site":"arm"}}`
	for _, permissions := range [][]string{{"tasks.manage"}, {"vaccinations.administer"}, {"tasks.manage", "clinical.write"}} {
		code, out := h.actorCall(permissions, "tasks/task/complete", body, "denied-task-"+core.ID())
		if code != 403 {
			t.Fatal("vaccination task missing authority accepted", permissions, code, out)
		}
	}
	permissions := []string{"tasks.manage", "vaccinations.administer"}
	code, out := h.actorCall(permissions, "tasks/task/complete", strings.Replace(body, `"version":1`, `"version":2`, 1), "wrong-version")
	if code != 409 {
		t.Fatal("version protection weakened", code, out)
	}
	code, out = h.actorCall(permissions, "tasks/task/complete", strings.Replace(body, `"doseAmount":0.5`, `"doseAmount":0.6`, 1), "wrong-dose")
	if code != 409 {
		t.Fatal("doctor dose protection weakened", code, out)
	}
	code, out = h.actorCall(permissions, "tasks/task/complete", body, "complete-narrow-task")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.actorCall(permissions, "tasks/task/complete", body, "complete-narrow-task")
	if code != 200 {
		t.Fatal("idempotent retry failed", code, out)
	}
	var balance, administrations int
	if err := h.db.QueryRow("SELECT SUM(quantity) FROM stock_movements WHERE container_id=?", containerID).Scan(&balance); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM records WHERE kind='vaccination' AND json_extract(body,'$.doctorOrderId')='order'").Scan(&administrations); err != nil {
		t.Fatal(err)
	}
	if balance != 4 || administrations != 1 {
		t.Fatal("task did not consume exactly once", balance, administrations)
	}
	code, out = h.actorCall(permissions, "vaccinations", `{"patientId":"p","productId":"`+product+`","containerId":"`+containerID+`","quantity":1,"body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"}}`, "direct-denied")
	if code != 403 {
		t.Fatal("assistant bypassed signed doctor order", code, out)
	}
}

func TestDoctorWithVaccinationCapabilityCanDebitWithoutInventoryAdministration(t *testing.T) {
	h := setup(t)
	product, containerID := seedVaccineOptions(t, h)
	code, out := h.actorCall([]string{"clinical.write", "vaccinations.administer"}, "vaccinations", `{"patientId":"p","productId":"`+product+`","containerId":"`+containerID+`","quantity":1,"body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"}}`, "doctor-narrow-dose")
	if code != 200 || out["data"].(map[string]any)["stockDebited"] != true {
		t.Fatal("doctor operational dose could not debit", code, out)
	}
}
