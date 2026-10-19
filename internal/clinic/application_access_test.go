package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestClosedTasksRollbackClinicalDraftRevisionAndItsTaskCancellation(t *testing.T) {
	h := setup(t)
	original := h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"Original clinical draft"}}`, "original-draft")
	if _, err := h.db.Exec(`INSERT INTO tasks(id,patient_id,visit_id,record_id,title,kind,created_at) VALUES('pending-task','p','v',?,'Original task','procedure','now')`, original); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
	if _, err := h.e.SetApplicationClosed(t.Context(), a, "close-tasks", "tasks", 0, true); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "records/"+original+"/revise-draft", `{"version":1,"reason":"Correct draft","body":{"text":"Replacement"}}`, "closed-revision", 423)
	var status, taskStatus string
	var version, children int
	if err := h.db.QueryRow(`SELECT status,version FROM records WHERE id=?`, original).Scan(&status, &version); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow(`SELECT status FROM tasks WHERE id='pending-task'`).Scan(&taskStatus); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM records WHERE source_id=?`, original).Scan(&children); err != nil {
		t.Fatal(err)
	}
	if status != "draft" || version != 1 || taskStatus != "pending" || children != 0 {
		t.Fatalf("partial write despite tasks closure: status=%s version=%d task=%s children=%d", status, version, taskStatus, children)
	}
	if _, err := h.e.SetApplicationClosed(t.Context(), a, "open-tasks", "tasks", 1, false); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "records/"+original+"/revise-draft", `{"version":1,"reason":"Correct draft","body":{"text":"Replacement"}}`, "closed-revision", 200)
}
