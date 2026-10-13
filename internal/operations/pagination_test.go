package operations

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/identity"
	"testing"
)

func TestOperationalListsAreBoundedAndDashboardRoomRemainsIndependent(t *testing.T) {
	h := setup(t)
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 535; i++ {
		id := fmt.Sprintf("page%04d", i)
		for _, query := range []string{
			"INSERT INTO patients(id,name,dob,gender,created_at) VALUES(?,'Paged child','2023-01-01','unknown','2026-10-06T08:00:00Z')",
			"INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES(?,'p','2026-10-06T09:00:00Z','2026-10-06T09:20:00Z','consult','normal','staff',100,'s','2026-10-06T08:00:00Z')",
			"INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES(?,'p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','2026-10-06T08:00:00Z')",
			"INSERT INTO tasks(id,patient_id,title,kind,body,created_at) VALUES(?,'p','Check','check','{}','2026-10-06T08:00:00Z')",
		} {
			if _, err = tx.Exec(query, id); err != nil {
				t.Fatal(err)
			}
		}
	}
	for i := 0; i < 535; i++ {
		if err = identity.RefreshPatientSearch(t.Context(), tx, fmt.Sprintf("page%04d", i)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = tx.Exec("INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('occupied','page0534','2026-10-06T09:00:00Z','s')"); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	for _, resource := range []string{"patients?search=Paged", "appointments?patientId=p", "visits?patientId=p"} {
		seen := map[string]bool{}
		for offset := 0; offset < 535; offset += 200 {
			code, out := h.call("staff", "GET", fmt.Sprintf("%s&limit=200&offset=%d", resource, offset), "", "")
			if code != 200 {
				t.Fatal(resource, code)
			}
			list := out["data"].([]any)
			if len(list) > 200 {
				t.Fatal("unbounded", resource, len(list))
			}
			for _, row := range list {
				id := row.(map[string]any)["id"].(string)
				if seen[id] {
					t.Fatal("repeated", id)
				}
				seen[id] = true
			}
		}
		if len(seen) != 535 {
			t.Fatal("lost history", resource, len(seen))
		}
	}
	code, out := h.call("staff", "GET", "dashboard?limit=20&offset=0", "", "")
	if code != 200 {
		t.Fatal(code)
	}
	data := out["data"].(map[string]any)
	if len(data["queue"].([]any)) != 20 || len(data["tasks"].([]any)) != 20 || data["queueHasMore"] != true || data["tasksHasMore"] != true {
		t.Fatal("dashboard unbounded or lost continuation")
	}
	if data["room"].(map[string]any)["visitId"] != "page0534" {
		t.Fatal("room context depends on page")
	}
	if data["waiting"] != float64(535) {
		t.Fatal("actual queue count paginated", data["waiting"])
	}
}
