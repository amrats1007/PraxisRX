package operations

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianChildContextOmitsDisabledRequests(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO child_requests(id,guardian_id,name,dob,gender,relationship,created_at) VALUES('request-a','g','Pending A','2024-01-01','female','parent','now'),('request-b','g','Pending B','2024-01-02','male','parent','now')`); err != nil {
		t.Fatal(err)
	}
	for _, childrenEnabled := range []bool{false, true} {
		t.Run(map[bool]string{false: "records context", true: "children enabled"}[childrenEnabled], func(t *testing.T) {
			levels := map[string]int{"guardian-records": 1}
			if childrenEnabled {
				levels["guardian-children"] = 1
			}
			r := httptest.NewRequest("GET", "/api/v1/guardian/children?limit=1", nil)
			r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "g", Portal: "guardian", ApplicationLevels: levels}))
			out := httptest.NewRecorder()
			h.mux.ServeHTTP(out, r)
			if out.Code != 200 {
				t.Fatalf("children context %d: %s", out.Code, out.Body.String())
			}
			var response struct {
				Data struct {
					Patients        []map[string]any `json:"patients"`
					Requests        []map[string]any `json:"requests"`
					RequestsHasMore bool             `json:"requestsHasMore"`
				} `json:"data"`
			}
			if err := json.Unmarshal(out.Body.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			if len(response.Data.Patients) != 1 || response.Data.Patients[0]["id"] != "p" {
				t.Fatalf("bound child context missing: %s", out.Body.String())
			}
			if childrenEnabled {
				if len(response.Data.Requests) != 1 || !response.Data.RequestsHasMore {
					t.Fatalf("enabled request page missing: %s", out.Body.String())
				}
			} else if len(response.Data.Requests) != 0 || response.Data.RequestsHasMore {
				t.Fatalf("disabled requests leaked: %s", out.Body.String())
			}
		})
	}
}
