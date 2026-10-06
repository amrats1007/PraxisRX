package clinic

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func pageCall(h *harness, portal, path string) (int, map[string]any, string) {
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
	if portal == "guardian" {
		actor = core.Actor{ID: "g", Portal: "guardian"}
	}
	request := httptest.NewRequest("GET", "/api/v1/"+portal+"/"+path, nil)
	request = request.WithContext(core.WithActor(request.Context(), actor))
	response := httptest.NewRecorder()
	h.mux.ServeHTTP(response, request)
	var body map[string]any
	json.Unmarshal(response.Body.Bytes(), &body)
	return response.Code, body, response.Header().Get("X-Has-More")
}
func TestBoundedHistoryPaginationAndOlderRecordDetailRetainAllAuthorizedRows(t *testing.T) {
	h := setup(t)
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 535; i++ {
		id := fmt.Sprintf("history%04d", i)
		if _, err = tx.Exec("INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES(?,'p','note','{}','signed','s','2026-10-06T09:00:00Z','s','2026-10-06T09:00:00Z')", id); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec("INSERT INTO test_orders(id,patient_id,name,category,created_at) VALUES(?,'p','Test','lab','2026-10-06T09:00:00Z')", id); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec("INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES(?,'p','cash',1,'s','2026-10-06T09:00:00Z')", id); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	for _, resource := range []string{"records", "test-orders", "payments"} {
		code, out, hasMore := pageCall(h, "staff", resource+"?patientId=p")
		if code != 200 || len(out["data"].([]any)) != 200 || hasMore != "true" {
			t.Fatal(resource, code, out, hasMore)
		}
		seen := map[string]bool{}
		for offset := 0; offset < 535; offset += 200 {
			code, out, more := pageCall(h, "staff", fmt.Sprintf("%s?patientId=p&limit=200&offset=%d", resource, offset))
			if code != 200 {
				t.Fatal(code, out)
			}
			if (offset < 400 && more != "true") || (offset == 400 && more != "false") {
				t.Fatal(resource, offset, more)
			}
			for _, row := range out["data"].([]any) {
				id := row.(map[string]any)["id"].(string)
				if seen[id] {
					t.Fatal("duplicate page entry", id)
				}
				seen[id] = true
			}
		}
		if len(seen) != 535 {
			t.Fatal("history lost", resource, len(seen))
		}
		if !seen["history0000"] {
			t.Fatal(seen)
		}
	}
	for _, portal := range []string{"staff", "guardian"} {
		code, out, _ := pageCall(h, portal, "records/history0000")
		if code != 200 || out["data"].(map[string]any)["id"] != "history0000" {
			t.Fatal(code, out)
		}
		if portal == "guardian" {
			if _, present := out["data"].(map[string]any)["signedBy"]; present {
				t.Fatal("private actor exposed")
			}
		}
	}
	for _, query := range []string{"limit=501", "limit=0", "offset=-1", "limit=garbage"} {
		code, _, _ := pageCall(h, "staff", "records?"+query)
		if code != 400 {
			t.Fatal(query, code)
		}
	}
}
func TestGuardianRecordDetailEnforcesOriginalBindingAndRestrictionAncestry(t *testing.T) {
	h := setup(t)
	h.db.Exec("INSERT INTO patients(id,name,created_at) VALUES('q','Other','2026-10-06T09:00:00Z')")
	h.db.Exec("UPDATE patients SET canonical_id='q' WHERE id='p'")
	for _, q := range []string{
		`INSERT INTO records(id,patient_id,kind,body,status,restricted,created_by,created_at) VALUES('unrelated','q','note','{}','signed',0,'s','2026-10-06T09:00:00Z'),('source','p','note','{}','signed',1,'s','2026-10-06T09:00:00Z'),('draft','p','note','{}','draft',0,'s','2026-10-06T09:00:00Z')`,
		`INSERT INTO records(id,patient_id,kind,body,status,source_id,created_by,created_at) VALUES('child','p','note','{}','signed','source','s','2026-10-06T09:00:00Z')`,
		`INSERT INTO test_orders(id,patient_id,name,category,status,created_at) VALUES('order','p','Test','lab','resulted','2026-10-06T09:00:00Z')`,
		`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('result','p','test_result','{"testOrderId":"order"}','signed','s','2026-10-06T09:00:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"unrelated", "source", "child", "draft", "result"} {
		code, out, _ := pageCall(h, "guardian", "records/"+id)
		if code != 404 {
			t.Fatal(id, code, out)
		}
		code, _, _ = pageCall(h, "staff", "records/"+id)
		if code != http.StatusOK {
			t.Fatal(id, code)
		}
	}
	h.db.Exec("UPDATE test_orders SET status='reviewed' WHERE id='order'")
	if _, err := h.db.Exec(`INSERT INTO test_orders(id,patient_id,name,category,status,created_at) VALUES('foreign-order','q','Other result','lab','reviewed','2026-10-06T09:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('mismatched','p','test_result','{"testOrderId":"foreign-order"}','signed','s','2026-10-06T09:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if code, _, _ := pageCall(h, "guardian", "records/mismatched"); code != 404 {
		t.Fatal("result order must belong to exact record patient", code)
	}
	code, _, _ := pageCall(h, "guardian", "records/result")
	if code != 200 {
		t.Fatal(code)
	}
	h.db.Exec("UPDATE bindings SET revoked_at='2026-10-06T10:00:00Z'")
	code, out, _ := pageCall(h, "guardian", "records/result")
	if code != 404 || strings.Contains(core.JSON(out), "testOrderId") {
		t.Fatal(code, out)
	}
}
