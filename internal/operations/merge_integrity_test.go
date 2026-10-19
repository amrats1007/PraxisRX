package operations

import (
	"context"
	"fmt"
	"net/url"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

var mergeStateTables = []string{"patients", "patient_numbers", "patient_search_terms", "bindings", "registry_history", "merges", "commands", "command_permissions", "command_applications", "audit", "outbox"}

func mergeState(t *testing.T, h *harness, tables []string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, table := range tables {
		data, err := rows(context.Background(), h.db, "SELECT * FROM "+table+" ORDER BY rowid")
		if err != nil {
			t.Fatal(table, err)
		}
		out[table] = core.JSON(data)
	}
	return out
}

func TestMergeInvalidRequestsLeaveNoPartialChanges(t *testing.T) {
	for _, tc := range []struct {
		name, path, body string
		status           int
	}{
		{"same file", "p", strings.Replace(mergePToQ, `"targetId":"q"`, `"targetId":"p"`, 1), 400},
		{"missing target", "p", strings.Replace(mergePToQ, `"targetId":"q"`, `"targetId":"missing"`, 1), 404},
		{"missing source", "missing", mergePToQ, 404},
		{"empty reason", "p", strings.Replace(mergePToQ, "Verified same child", "   ", 1), 400},
		{"stale source", "p", strings.Replace(mergePToQ, `"version":1`, `"version":2`, 1), 409},
		{"missing decision", "p", `{"targetId":"q","version":1,"reason":"Verified","bindingResolutions":[]}`, 409},
		{"unknown binding", "p", strings.Replace(mergePToQ, `"bindingId":"b"`, `"bindingId":"other"`, 1), 409},
		{"empty decision reason", "p", strings.Replace(mergePToQ, "Original proof stays at source", " ", 1), 400},
		{"invalid decision", "p", strings.Replace(mergePToQ, "retain-source", "transfer", 1), 400},
		{"duplicate decision", "p", `{"targetId":"q","version":1,"reason":"Verified","bindingResolutions":[{"bindingId":"b","action":"revoke","reason":"First"},{"bindingId":"b","action":"retain-source","reason":"Second"}]}`, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			before := mergeState(t, h, mergeStateTables)
			h.post("patients/"+tc.path+"/merge", tc.body, "invalid-merge", tc.status)
			if after := mergeState(t, h, mergeStateTables); !reflect.DeepEqual(before, after) {
				t.Fatal("rejected merge changed persisted state", before, after)
			}
		})
	}
}

func TestMergeLateFailureRollsBackIdentityBindingHistoryAndReceipt(t *testing.T) {
	for _, table := range []string{"merges", "patient_search_terms", "commands", "outbox"} {
		t.Run(table, func(t *testing.T) {
			h := setup(t)
			before := mergeState(t, h, mergeStateTables)
			token := mergePreview(t, h)["reviewToken"].(string)
			if _, err := h.db.Exec("CREATE TRIGGER fail_merge BEFORE INSERT ON " + table + " BEGIN SELECT RAISE(ABORT,'synthetic merge failure'); END"); err != nil {
				t.Fatal(err)
			}
			body := strings.Replace(mergePToQ, "retain-source", "revoke", 1)
			w := mergeRequest(h, "POST", "patients/p/merge", body, "late-failure", token, []string{"patients.read", "patients.merge"})
			if w.Code < 400 {
				t.Fatal("injected failure was ignored", w.Code, w.Body.String())
			}
			if after := mergeState(t, h, mergeStateTables); !reflect.DeepEqual(before, after) {
				t.Fatal("failed merge committed partial state", before, after)
			}
			if _, err := h.db.Exec("DROP TRIGGER fail_merge"); err != nil {
				t.Fatal(err)
			}
			w = mergeRequest(h, "POST", "patients/p/merge", body, "late-failure", token, []string{"patients.read", "patients.merge"})
			if w.Code != 200 {
				t.Fatal("rolled-back attempt could not be retried", w.Code, w.Body.String())
			}
		})
	}
}

func TestMergeRejectsChangedObligationsAfterReview(t *testing.T) {
	for _, change := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('new-appointment','q','2026-10-07T09:00:00Z','2026-10-07T09:20:00Z','consult','normal','staff',10000,'s','2026-10-06T09:00:00Z')`,
		`INSERT INTO tasks(id,patient_id,title,kind,created_at) VALUES('new-task','q','Call','call','2026-10-06T09:00:00Z')`,
		`UPDATE bindings SET relationship='guardian' WHERE id='b'`,
		`UPDATE patients SET phone='01022222222',version=version+1 WHERE id='q'`,
	} {
		t.Run(strings.Fields(change)[1], func(t *testing.T) {
			h := setup(t)
			token := mergePreview(t, h)["reviewToken"].(string)
			if _, err := h.db.Exec(change); err != nil {
				t.Fatal(err)
			}
			before := mergeState(t, h, mergeStateTables)
			w := mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "changed-review", token, []string{"patients.read", "patients.merge"})
			if w.Code != 409 || !strings.Contains(w.Body.String(), "merge_review_changed") {
				t.Fatal("stale review accepted", w.Code, w.Body.String())
			}
			if after := mergeState(t, h, mergeStateTables); !reflect.DeepEqual(before, after) {
				t.Fatal("stale review changed state")
			}
		})
	}
}

func TestMergePreservesOriginalDataAndSearchesAliases(t *testing.T) {
	h := setup(t)
	for _, query := range []string{
		`UPDATE patients SET name='Original source',phone='01011111111',address='Source district',national_id='SYNTHETIC',contacts='[{"name":"Source relative","relationship":"parent","phone":"01033333333"}]' WHERE id='p'`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('original-appointment','p','2026-10-07T09:00:00Z','2026-10-07T09:20:00Z','consult','normal','staff',10000,'s','2026-10-06T09:00:00Z')`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,status,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('original-visit','p','original-appointment','consult','completed','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','2026-10-06T09:00:00Z')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('original-record','p','original-visit','note','{"text":"Original signed note"}','signed','s','2026-10-06T09:00:00Z')`,
		`INSERT INTO test_orders(id,patient_id,visit_id,name,category,created_at) VALUES('original-order','p','original-visit','Synthetic lab','lab','2026-10-06T09:00:00Z')`,
		`INSERT INTO attachments(id,patient_id,record_id,uploaded_by,name,media_type,size,blob_key,created_at) VALUES('original-file','p','original-record','s','Synthetic attachment','image/png',1,'synthetic-blob','2026-10-06T09:00:00Z')`,
		`INSERT INTO tasks(id,patient_id,visit_id,record_id,title,kind,created_at) VALUES('original-task','p','original-visit','original-record','Call','call','2026-10-06T09:00:00Z')`,
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('original-charge','p','original-visit','Consult',10000,'s','2026-10-06T09:00:00Z')`,
		`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,actor_id,created_at) VALUES('original-payment','p','original-visit','cash',10000,'s','2026-10-06T09:00:00Z')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('original-allocation','original-payment','original-charge',10000,'Consult','s','2026-10-06T09:00:00Z')`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err, query)
		}
	}
	tables := []string{"appointments", "visits", "records", "test_orders", "attachments", "tasks", "charges", "payments", "payment_allocations", "patient_numbers", "bindings"}
	before := mergeState(t, h, tables)
	token := mergePreview(t, h)["reviewToken"].(string)
	for i := 0; i < 2; i++ {
		w := mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "preserve-originals", token, []string{"patients.read", "patients.merge"})
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	if after := mergeState(t, h, tables); !reflect.DeepEqual(before, after) {
		t.Fatal("merge rewrote original records", before, after)
	}
	for _, table := range []string{"merges", "registry_history", "commands", "audit", "outbox"} {
		var n int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 1 {
			t.Fatal("receipt replay duplicated effects", table, n, err)
		}
	}
	for _, search := range []string{"Original source", "01011111111", "Source district", "Source relative", "01033333333"} {
		code, out := h.call("staff", "GET", "patients?search="+url.QueryEscape(search), "", "")
		if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != "q" {
			t.Fatal("source alias no longer finds reference file", search, code, out)
		}
	}
	var integrity string
	if err := h.db.QueryRow("PRAGMA integrity_check").Scan(&integrity); err != nil || integrity != "ok" {
		t.Fatal(integrity, err)
	}
	fk, err := rows(context.Background(), h.db, "PRAGMA foreign_key_check")
	if err != nil || len(fk) != 0 {
		t.Fatal("broken references after merge", fk, err)
	}
}

func TestMergeConcurrentOppositeDirectionsCannotCreateCycle(t *testing.T) {
	h := setup(t)
	requests := []struct{ source, body string }{
		{"p", mergePToQ},
		{"q", `{"targetId":"p","version":1,"reason":"Verified same child","bindingResolutions":[]}`},
	}
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i, request := range requests {
		wg.Add(1)
		go func(i int, source, body string) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "patients/"+source+"/merge", body, fmt.Sprintf("opposite-%d", i))
			statuses <- code
		}(i, request.source, request.body)
	}
	wg.Wait()
	close(statuses)
	wins := 0
	for status := range statuses {
		if status == 200 {
			wins++
		} else if status != 404 && status != 409 {
			t.Fatal("unexpected concurrent merge outcome", status)
		}
	}
	if wins != 1 {
		t.Fatal("opposite merges must have exactly one winner", wins)
	}
	for _, id := range []string{"p", "q"} {
		if _, err := canonicalPatient(context.Background(), h.db, id); err != nil {
			t.Fatal("merge created a reference cycle", id, err)
		}
	}
}

func TestMergeReviewedRevocationRespectsGuardianApplicationClosure(t *testing.T) {
	for _, reviewed := range []bool{false, true} {
		t.Run(map[bool]string{false: "legacy", true: "reviewed"}[reviewed], func(t *testing.T) {
			h := setup(t)
			token := ""
			if reviewed {
				token = mergePreview(t, h)["reviewToken"].(string)
			}
			if _, err := h.db.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('guardians',1,1,'s','2026-10-06T09:00:00Z')`); err != nil {
				t.Fatal(err)
			}
			body := strings.Replace(mergePToQ, "retain-source", "revoke", 1)
			w := mergeRequest(h, "POST", "patients/p/merge", body, "closed-guardian-merge", token, []string{"patients.read", "patients.merge"})
			if w.Code != 423 || !strings.Contains(w.Body.String(), "application_closed") {
				t.Fatalf("closed guardian application allowed revocation: %d %s", w.Code, w.Body.String())
			}
			var changes int
			if err := h.db.QueryRow(`SELECT (SELECT COUNT(*) FROM merges)+(SELECT COUNT(*) FROM bindings WHERE revoked_at IS NOT NULL)+(SELECT COUNT(*) FROM patients WHERE canonical_id IS NOT NULL)`).Scan(&changes); err != nil || changes != 0 {
				t.Fatal("rejected merge mutated identity or access", changes, err)
			}
		})
	}
}
