package operations

import "testing"

func TestChildRequestDirectoryFiltersBeforePagination(t *testing.T) {
	h := setup(t)
	_, err := h.db.Exec(`INSERT INTO child_requests(id,guardian_id,name,dob,gender,relationship,status,created_at) VALUES('older','g','Needle Child','2024-01-01','female','mother','pending','2026-01-01'),('newer','g','Other Child','2024-01-01','female','mother','verified','2026-02-01')`)
	if err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "child-requests?status=pending&search=Needle&limit=1", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	rows := out["data"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["id"] != "older" {
		t.Fatal(out)
	}
	code, out = h.call("staff", "GET", "child-requests?countOnly=true&search=absent", "", "")
	if code != 200 || out["data"].(map[string]any)["pending"] != float64(1) {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "GET", "child-requests?status=invalid", "", "")
	if code != 400 {
		t.Fatal(code, out)
	}
}
