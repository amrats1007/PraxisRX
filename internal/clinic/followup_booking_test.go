package clinic

import (
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestSignedFollowupAfterRoomExitCreatesOneCoordinationTask(t *testing.T) {
	for _, exitFirst := range []bool{false, true} {
		t.Run(core.JSON(exitFirst), func(t *testing.T) {
			h := setup(t)
			body := `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","instructions":"Review progress","targetDate":"2026-10-07"}}`
			id := h.create("records", body, "create")
			if exitFirst {
				if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:00:00Z','s','2026-10-06T08:20:00Z','s')`); err != nil {
					t.Fatal(err)
				}
			}
			h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign", 200)
			var count int
			h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup'").Scan(&count)
			if !exitFirst && count != 0 {
				t.Fatal("coordination before actual exit", count)
			}
			if !exitFirst {
				h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:00:00Z','s','2026-10-06T08:20:00Z','s')`)
			}
			ctx := core.WithActor(context.Background(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}})
			tx, err := h.db.BeginTx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			if err = EmitPostTasks(ctx, tx, h.e, core.ActorFrom(ctx), "v", true); err != nil {
				tx.Rollback()
				t.Fatal(err)
			}
			if err = tx.Commit(); err != nil {
				t.Fatal(err)
			}
			h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup'").Scan(&count)
			if count != 1 {
				t.Fatal("expected one coordination", count)
			}
			var task string
			h.db.QueryRow("SELECT id FROM tasks WHERE kind='followup'").Scan(&task)
			h.expect("staff", "tasks/"+task+"/complete", `{"version":1,"status":"completed","result":{}}`, "no-booking", 409)
			h.expect("staff", "tasks/"+task+"/complete", `{"version":1,"status":"declined","result":{},"reason":"Family declined followup"}`, "decline", 200)
		})
	}
}

func TestFollowupBookingExplicitRuleDuplicateAndUnsignedRevision(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:00:00Z','s','2026-10-06T08:20:00Z','s')`, `INSERT INTO settings(key,value,updated_at) VALUES('taskRules','[{"recordKind":"followup","taskKind":"followup","title":"Rule coordination","enabled":true}]','2026-10-06T08:20:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","instructions":"Review","timeframe":"next week","postTask":{"kind":"followup","title":"Explicit review"}}}`, "create")
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign", 200)
	var count int
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup'").Scan(&count)
	if count != 1 {
		t.Fatal("explicit/rule duplicate", count)
	}
	child := h.create("records/"+id+"/amend", `{"version":2,"reason":"Draft change","body":{"type":"review","instructions":"New draft","timeframe":"later"}}`, "amend")
	revision := h.create("records/"+child+"/revise-draft", `{"version":1,"reason":"Refine unsigned change","body":{"type":"review","instructions":"Refined draft","timeframe":"later"}}`, "draft")
	var status string
	h.db.QueryRow("SELECT status FROM tasks WHERE record_id=? AND kind='followup'", id).Scan(&status)
	if status != "pending" {
		t.Fatal("unsigned revision withdrew signed recommendation", status)
	}
	h.expect("staff", "records/"+revision+"/sign", `{"version":1}`, "sign-new", 200)
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup' AND status='pending'").Scan(&count)
	if count != 1 {
		t.Fatal("replacement coordination", count)
	}
}

func TestFollowupSignedSiblingReplacementCancelsOldPendingCoordination(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:00:00Z','s','2026-10-06T08:20:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	original := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","instructions":"Original","timeframe":"later"}}`, "original")
	h.expect("staff", "records/"+original+"/sign", `{"version":1}`, "original-sign", 200)
	first := h.create("records/"+original+"/amend", `{"version":2,"reason":"First draft","body":{"type":"review","instructions":"First draft","timeframe":"later"}}`, "first")
	second := h.create("records/"+original+"/amend", `{"version":2,"reason":"Second draft","body":{"type":"review","instructions":"Second draft","timeframe":"later"}}`, "second")
	h.expect("staff", "records/"+first+"/sign", `{"version":1}`, "first-sign", 200)
	h.expect("staff", "records/"+second+"/sign", `{"version":1}`, "second-sign", 200)
	var pending int
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE kind='followup' AND status='pending'").Scan(&pending)
	if pending != 1 {
		t.Fatal("two signed replacements left parallel coordination", pending)
	}
	var taskRecord string
	h.db.QueryRow("SELECT record_id FROM tasks WHERE kind='followup' AND status='pending'").Scan(&taskRecord)
	if taskRecord != second {
		t.Fatal("wrong authoritative recommendation", taskRecord, second)
	}
}

func TestFollowupLegacyGenericTaskCanBeDeclinedOrCancelledWithReason(t *testing.T) {
	for _, disposition := range []string{"declined", "cancelled"} {
		t.Run(disposition, func(t *testing.T) {
			h := setup(t)
			record := h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"Legacy generic coordination"}}`, "legacy-source")
			if _, err := h.db.Exec("INSERT INTO tasks(id,patient_id,visit_id,record_id,title,kind,body,created_at) VALUES('legacy','p','v',?,'Legacy coordination','followup','{}','2026-10-06T08:00:00Z')", record); err != nil {
				t.Fatal(err)
			}
			h.expect("staff", "tasks/legacy/complete", `{"version":1,"status":"completed","result":{}}`, "no-booking", 409)
			h.expect("staff", "tasks/legacy/complete", core.JSON(map[string]any{"version": 1, "status": disposition, "reason": "Family declined coordination", "result": map[string]any{}}), "close", 200)
			var status string
			h.db.QueryRow("SELECT status FROM tasks WHERE id='legacy'").Scan(&status)
			if status != disposition {
				t.Fatal(status)
			}
		})
	}
}
