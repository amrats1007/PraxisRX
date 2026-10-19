package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type harness struct {
	t   *testing.T
	db  *sql.DB
	e   *core.Engine
	mux *http.ServeMux
}

func setup(t *testing.T) *harness {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	for _, q := range []string{`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('s','staff','s','Staff','x','["*"]','2026-10-06T08:00:00Z'),('g','guardian','g','Guardian','x','[]','2026-10-06T08:00:00Z')`, `INSERT INTO patients(id,name,dob,gender,created_at) VALUES('p','Child','2023-01-01','female','2026-10-06T08:00:00Z'),('q','Other','2023-01-02','male','2026-10-06T08:00:00Z')`, `INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('b','g','p','parent','s','2026-10-06T08:00:00Z','verified identity')`, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"urgentDurationMinutes":30,"priceMinor":10000,"urgentPriceMinor":12000,"enabled":true}]}','2026-10-06T08:00:00Z'),('vitals','{"fields":[{"key":"chiefComplaint","required":true},{"key":"weight","unit":"kg","required":true},{"key":"temperature","unit":"°C","required":true}]}','2026-10-06T08:00:00Z')`} {
		if _, err = db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	e := core.New(db)
	e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	mux := http.NewServeMux()
	// Operations fixtures deliberately inject policy consent; actual sessions
	// and published-policy authority are exercised by the app HTTP tests.
	service := New(e)
	service.SetGuardianPolicyCheck(func(context.Context, *sql.Tx, string) (bool, error) { return true, nil })
	service.Register(mux, func(_ string, h http.HandlerFunc) http.Handler { return h })
	return &harness{t, db, e, mux}
}
func (h *harness) call(portal, method, path, body, key string) (int, map[string]any) {
	h.t.Helper()
	a := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
	if portal == "guardian" {
		a = core.Actor{ID: "g", Portal: "guardian"}
	}
	r := httptest.NewRequest(method, "/api/v1/"+portal+"/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), a))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}
func (h *harness) post(path, body, key string, status int) map[string]any {
	h.t.Helper()
	code, out := h.call("staff", "POST", path, body, key)
	if code != status {
		h.t.Fatalf("%s expected %d got %d %v", path, status, code, out)
	}
	return out
}
func TestConcurrentStaffAppointmentsCanOverlap(t *testing.T) {
	h := setup(t)
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i, p := range []string{"p", "q"} {
		wg.Add(1)
		go func(i int, p string) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "appointments", `{"patientId":"`+p+`","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, p)
			statuses <- code
		}(i, p)
	}
	wg.Wait()
	close(statuses)
	wins, conflicts := 0, 0
	for code := range statuses {
		if code == 200 {
			wins++
		}
		if code == 409 {
			conflicts++
		}
	}
	if wins != 2 || conflicts != 0 {
		t.Fatalf("wins %d conflicts %d", wins, conflicts)
	}
}
func TestStaffNoShowActionHasNoTimeGate(t *testing.T) {
	h := setup(t)
	out := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "book", 200)
	id := out["data"].(map[string]any)["id"].(string)
	h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T14:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "second", 200)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 20, 0, 0, time.UTC) }
	h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T15:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "elapsed", 200)
	h.post("appointments/"+id+"/no-show", `{"version":1}`, "early", 200)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 35, 0, 0, time.UTC) }
	h.post("appointments/"+id+"/no-show", `{"version":2}`, "noshow", 409)
}
func TestGuardianChildRequestDoesNotCreateRegistryAndBindingIsolation(t *testing.T) {
	h := setup(t)
	code, out := h.call("guardian", "POST", "children", `{"name":"New Child","dob":"2024-01-01","gender":"male","relationship":"parent"}`, "request")
	if code != 200 {
		t.Fatal(code, out)
	}
	var n int
	h.db.QueryRow("SELECT COUNT(*) FROM patients").Scan(&n)
	if n != 2 {
		t.Fatal(n)
	}
	code, _ = h.call("guardian", "POST", "booking-requests", `{"patientId":"q","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal"}`, "unauthorized")
	if code != 404 {
		t.Fatal(code)
	}
	h.db.Exec("UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE id='b'")
	_, out = h.call("guardian", "GET", "children", "", "")
	if len(out["data"].(map[string]any)["patients"].([]any)) != 0 {
		t.Fatal(out)
	}
}
func TestAttendanceHasNoChargeAndExitGeneratesTaskWithoutSigning(t *testing.T) {
	h := setup(t)
	out := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T12:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "book", 200)
	appointment := out["data"].(map[string]any)["id"].(string)
	body := `{"patientId":"p","appointmentId":"` + appointment + `","visitType":"consult","priority":"normal","slotAt":"2026-10-06T12:00:00+03:00","chiefComplaint":"fever","observations":{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:55:00Z"},"temperature":{"value":38,"unit":"°C","measuredAt":"2026-10-06T08:55:00Z"}}}`
	out = h.post("visits", body, "arrive", 200)
	visit := out["data"].(map[string]any)["id"].(string)
	h.post("visits", body, "arrive", 200)
	h.post("visits", body, "another", 409)
	var charges int
	h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges)
	if charges != 0 {
		t.Fatal(charges)
	}
	h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('r','p',?,'vaccine_plan','{"postTask":{"kind":"vaccine","title":"Administer","productId":"product","quantity":1}}','s','2026-10-06T09:00:00Z')`, visit)
	settleConsultation(t, h, visit)
	h.post("visits/"+visit+"/room-entry", `{"version":1}`, "enter", 200)
	h.post("visits/"+visit+"/room-exit", `{"version":2}`, "exit", 200)
	var tasks, signed int
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE status='pending'").Scan(&tasks)
	h.db.QueryRow("SELECT COUNT(*) FROM records WHERE status='signed'").Scan(&signed)
	if tasks != 1 || signed != 0 {
		t.Fatalf("tasks %d signed %d", tasks, signed)
	}
}

func TestClinicCivilDOBAndSlotGrid(t *testing.T) {
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 5, 21, 30, 0, 0, time.UTC) }
	h.post("patients", `{"name":"Newborn","dob":"2026-10-06","gender":"female","phone":"01012345678","guardians":[],"contacts":[]}`, "newborn", 200)
	h.db.Exec(`UPDATE settings SET value=json_set(value,'$.opens','09:03') WHERE key='schedule'`)
	code, out := h.call("staff", "GET", "appointments/slots?day=2026-10-06&visitType=consult&priority=normal", "", "")
	if code != 200 || len(out["data"].([]any)) == 0 {
		t.Fatal(code, out)
	}
	first := out["data"].([]any)[0].(map[string]any)["startAt"].(string)
	slot, err := time.Parse(time.RFC3339, first)
	if err != nil || slot.Minute()%5 != 0 {
		t.Fatal("offered unbookable off-grid slot", first)
	}
	h.post("appointments", `{"patientId":"p","startAt":"`+first+`","visitType":"consult","priority":"normal","source":"phone"}`, "slot", 200)
}
func TestMultipleRoomVisitsAndSecretaryCannotCorrectEnteredIntake(t *testing.T) {
	h := setup(t)
	for _, id := range []string{"v1", "v2"} {
		patient := "p"
		if id == "v2" {
			patient = "q"
		}
		if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,chief_complaint,created_at) VALUES(?,?,'consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'["weight"]','{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:55:00Z"}}','fever','2026-10-06T09:00:00Z')`, id, patient); err != nil {
			t.Fatal(err)
		}
	}
	seedConsultation(t, h, "v1", 10000, true)
	seedConsultation(t, h, "v2", 10000, true)
	h.post("visits/v1/room-entry", `{"version":1}`, "enter", 200)
	h.post("visits/v2/room-entry", `{"version":1}`, "occupied", 200)
	a := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"visits.intake", "visits.manage"}}
	r := httptest.NewRequest("POST", "/api/v1/staff/visits/v1/observations", strings.NewReader(`{"version":2,"chiefComplaint":"corrected","observations":{},"reason":"entry correction"}`))
	r = r.WithContext(core.WithActor(r.Context(), a))
	r.Header.Set("Idempotency-Key", "correction")
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal(w.Code, w.Body.String())
	}
}
func TestPatientMergeRequiresBindingResolutionAndRetainsOriginalRecords(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('r','p','note','{}','signed','s','2026-10-06T09:00:00Z')`)
	h.post("patients/p/merge", `{"version":1,"targetId":"q","reason":"same child"}`, "unresolved", 409)
	h.post("patients/p/merge", `{"version":1,"targetId":"q","reason":"same child","bindingResolutions":[{"bindingId":"b","action":"retain-source","reason":"retain original evidence only"}]}`, "merge", 200)
	var recordPatient, bindingPatient string
	h.db.QueryRow("SELECT patient_id FROM records WHERE id='r'").Scan(&recordPatient)
	h.db.QueryRow("SELECT patient_id FROM bindings WHERE id='b'").Scan(&bindingPatient)
	if recordPatient != "p" || bindingPatient != "p" {
		t.Fatal(recordPatient, bindingPatient)
	}
	code, _ := h.call("guardian", "PUT", "children/q/demographics", `{"version":1,"phone":"01012345678","address":"New"}`, "target")
	if code != 404 {
		t.Fatal("merge broadened guardian access", code)
	}
}

func TestGuardianIdempotentReplayRechecksBinding(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal"}`
	code, out := h.call("guardian", "POST", "booking-requests", body, "book")
	if code != 200 {
		t.Fatal(code, out)
	}
	h.db.Exec(`UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE id='b'`)
	code, out = h.call("guardian", "POST", "booking-requests", body, "book")
	if code != 404 {
		t.Fatal("cached command bypassed revoked binding", code, out)
	}
}

func TestCanonicalStaffAppointmentAndVisitHistoryPreservesSourceIdentity(t *testing.T) {
	h := setup(t)
	out := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T12:00:00+03:00","visitType":"consult","priority":"normal","source":"staff"}`, "book", 200)
	appointment := out["data"].(map[string]any)["id"].(string)
	h.post("visits", `{"patientId":"p","appointmentId":"`+appointment+`","visitType":"consult","priority":"normal","slotAt":"2026-10-06T12:00:00+03:00"}`, "arrive", 200)
	h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`)
	h.db.Exec(`UPDATE bindings SET patient_id='q' WHERE id='b'`)
	for _, path := range []string{"appointments?patientId=q", "visits?patientId=q"} {
		code, out := h.call("staff", "GET", path, "", "")
		if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["patientId"] != "p" {
			t.Fatal(path, code, out)
		}
	}
	_, out = h.call("guardian", "GET", "appointments?patientId=q", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("guardian sourcehistory expanded", out)
	}
}
func TestBindingVerificationRequiresInPersonAttendedVisitIdentityAnchor(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE id='b'`)
	body := `{"guardianId":"g","patientId":"p","relationship":"parent","evidenceNote":"Identity and relationship checked in clinic"}`
	h.post("bindings", body, "no-visit", 400)
	out := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T12:00:00+03:00","visitType":"consult","priority":"normal","source":"staff"}`, "book", 200)
	appointment := out["data"].(map[string]any)["id"].(string)
	out = h.post("visits", `{"patientId":"p","appointmentId":"`+appointment+`","visitType":"consult","priority":"normal","slotAt":"2026-10-06T12:00:00+03:00"}`, "arrive", 200)
	visit := out["data"].(map[string]any)["id"].(string)
	body = `{"guardianId":"g","patientId":"p","visitId":"` + visit + `","inPerson":true,"relationship":"parent","evidenceNote":"Identity and relationship checked in clinic"}`
	h.post("bindings", body, "missing-identity", 400)
	h.db.Exec(`UPDATE users SET identity='Verified parent identity',must_change=1 WHERE id='g'`)
	out = h.post("bindings", body, "verified", 200)
	if out["data"].(map[string]any)["verificationVisitId"] != visit {
		t.Fatal(out)
	}
	h.db.Exec(`UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE revoked_at IS NULL`)
	body = `{"guardianId":"g","patientId":"q","visitId":"` + visit + `","inPerson":true,"relationship":"parent","evidenceNote":"Wrong patient"}`
	h.post("bindings", body, "wrong-patient", 400)
}

func TestCanonicalOutstandingUsesConsolidatedActualAccountBalance(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`)
	h.db.Exec(`INSERT INTO charges(id,patient_id,description,amount_minor,actor_id,created_at) VALUES('sourcecharge','p','consultation',1000,'s','2026-10-06T09:00:00Z'),('targetcharge','q','consultation',1000,'s','2026-10-06T09:00:00Z')`)
	h.db.Exec(`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('sourcepayment','p','transfer',1500,'s','2026-10-06T09:00:00Z')`)
	code, out := h.call("staff", "GET", "dashboard", "", "")
	if code != 200 || out["data"].(map[string]any)["outstandingMinor"] != float64(500) {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	if data["chargeOutstandingMinor"] != float64(2000) || data["unallocatedCreditMinor"] != float64(1500) {
		t.Fatal("account balance and allocation balance must be distinct", data)
	}
}

func TestRegistryReaderDashboardDoesNotExposeTasksOrClinicalIntake(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,observation_history,chief_complaint,created_at) VALUES('visit','p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'["weight"]','{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:55:00Z"}}','[{"private":"old intake"}]','Private complaint','2026-10-06T09:00:00Z')`)
	h.db.Exec(`INSERT INTO tasks(id,patient_id,visit_id,title,kind,body,created_at) VALUES('t','p','visit','Private task','check','{"private":"clinical instructions"}','2026-10-06T09:00:00Z')`)
	for _, path := range []string{"dashboard", "visits?patientId=p"} {
		r := httptest.NewRequest("GET", "/api/v1/staff/"+path, nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"patients.read"}}))
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var out map[string]any
		json.Unmarshal(w.Body.Bytes(), &out)
		var queue []any
		if path == "dashboard" {
			data := out["data"].(map[string]any)
			if _, present := data["tasks"]; present {
				t.Fatal("task data leaked", data)
			}
			queue = data["queue"].([]any)
		} else {
			queue = out["data"].([]any)
		}
		for _, visit := range queue {
			entry := visit.(map[string]any)
			for _, private := range []string{"observations", "observationHistory", "chiefComplaint", "requirements"} {
				if _, present := entry[private]; present {
					t.Fatal("private intake leaked", path, private, entry)
				}
			}
		}
	}
}
func TestTaskRuleProjectionDoesNotCopyWholeClinicalRecord(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES('visit','p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'in_room','[]','2026-10-06T09:00:00Z')`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','visit','2026-10-06T09:00:00Z','s')`)
	h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('record','p','visit','note','{"history":"Private medical history","assessment":"Private assessment","instructions":"Call to arrange followup","medicines":[{"name":"Medicine","amount":1,"unit":"ml","schedule":"daily"}]}','s','2026-10-06T09:00:00Z')`)
	h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('taskRules','[{"recordKind":"note","taskKind":"check","title":"Call","enabled":true}]','2026-10-06T09:00:00Z')`)
	h.post("visits/visit/room-exit", `{"version":1}`, "exit", 200)
	var body string
	h.db.QueryRow("SELECT body FROM tasks WHERE record_id='record'").Scan(&body)
	var task map[string]any
	json.Unmarshal([]byte(body), &task)
	if task["instructions"] != "Call to arrange followup" {
		t.Fatal(task)
	}
	for _, private := range []string{"history", "assessment", "medicines"} {
		if _, present := task[private]; present {
			t.Fatal("EMR copied into task without explicit projection", task)
		}
	}
}
func TestDoctorClinicalWriteCanRequestAdditionalIntakeFields(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('visit','p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','2026-10-06T09:00:00Z')`)
	r := httptest.NewRequest("POST", "/api/v1/staff/visits/visit/observations", strings.NewReader(`{"version":1,"chiefComplaint":"Clinical intake","observations":{},"additionalRequired":["height"],"reason":"Doctor requires height"}`))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"clinical.write", "clinical.create"}}))
	r.Header.Set("Idempotency-Key", "doctor-fields")
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
}
