package core_test

import (
	"context"
	"database/sql"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestSettingsApplicationsSeparateSharedStorage(t *testing.T) {
	for _, test := range []struct {
		name, key, old, next string
		want                 []string
	}{
		{"unchanged", "schedule", `{"visitTypes":[]}`, `{"visitTypes":[]}`, nil},
		{"hours", "schedule", `{"opens":"09:00","visitTypes":[{"id":"exam"}]}`, `{"opens":"10:00","visitTypes":[{"id":"exam"}]}`, []string{"hours"}},
		{"capacity independent", "schedule", `{"dailyLimits":[],"portalLimits":{}}`, `{"dailyLimits":[{"day":1}],"portalLimits":{}}`, []string{"daily-capacity"}},
		{"mixed schedule", "schedule", `{"visitTypes":[{"id":"old"}],"dailyLimits":[{"visitTypes":[{"visitType":"old"}]}],"portalLimits":{"visitTypes":[{"visitType":"old"}]}}`, `{"visitTypes":[],"dailyLimits":[{"visitTypes":[]}],"portalLimits":{"visitTypes":[]}}`, []string{"daily-capacity", "portal-capacity", "visit-types"}},
		{"medicine only", "clinicalMasterData", `{"medications":[],"diagnoses":[{"id":"x"}]}`, `{"medications":[{"id":"medicine","doses":[{}]}],"diagnoses":[{"id":"x"}]}`, []string{"medications"}},
		{"history only", "clinicalMasterData", `{"examinationFields":[],"medicalHistoryFields":[]}`, `{"examinationFields":[],"medicalHistoryFields":[{"id":"birth"}]}`, []string{"medical-history"}},
		{"null deletes", "clinicalMasterData", `{"allergens":[{"id":"allergen"}],"investigations":[]}`, `{"allergens":null,"investigations":[]}`, []string{"allergens"}},
		{"missing differs from null", "clinicalMasterData", `{}`, `{"medications":null}`, []string{"medications"}},
		{"new shared field", "schedule", `{}`, `{"futureProperty":true}`, []string{"daily-capacity", "hours", "portal-capacity", "visit-types"}},
		{"vitals", "vitals", `{"fields":[]}`, `{"fields":[{"key":"new"}]}`, []string{"vitals"}},
		{"security", "security", `{}`, `{"sessionMinutes":30}`, []string{"security"}},
		{"retired metrics have no application", "growth.optionalMetrics", `[]`, `["bmi"]`, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			got := core.SettingsApplications(test.key, core.DecodeJSON([]byte(test.old)), core.DecodeJSON([]byte(test.next)))
			if !reflect.DeepEqual(got, test.want) {
				t.Fatalf("got %v want %v", got, test.want)
			}
		})
	}
}

func TestCommandApplicationsStaticOwnersAndCrossEffects(t *testing.T) {
	for _, test := range []struct {
		action  string
		payload any
		want    []string
	}{
		{"patient.create", nil, []string{"patients"}},
		{"binding.verify", nil, []string{"guardians"}},
		{"child.request", nil, []string{"guardians"}},
		{"guardian.register", nil, []string{"guardians"}},
		{"profile.update", nil, []string{"guardians"}},
		{"account.profile.update", nil, []string{"guardians"}},
		{"record.revise_draft", nil, []string{"clinical", "tasks"}},
		{"user.create", map[string]any{"portal": "staff", "workspaceRole": "admin"}, []string{"administrators"}},
		{"user.create", map[string]any{"portal": "guardian"}, []string{"guardians"}},
		{"patient.merge", map[string]any{"bindingResolutions": []any{map[string]any{"action": "revoke"}}}, []string{"guardians", "patients"}},
		{"patient.merge", map[string]any{"bindingResolutions": []any{map[string]any{"action": "retain-source"}}}, []string{"patients"}},
		{"patient.merge", map[string]any{"input": map[string]any{"bindingResolutions": []any{map[string]any{"action": "revoke"}}}, "reviewToken": "reviewed"}, []string{"guardians", "patients"}},
		{"patient.merge", map[string]any{"input": map[string]any{"bindingResolutions": []any{map[string]any{"action": "retain-source"}}}, "reviewToken": "reviewed"}, []string{"patients"}},
		{"booking_request.approve", nil, []string{"appointments"}},
		{"appointment.book", map[string]any{"chiefComplaint": "Cough"}, []string{"appointments", "intake"}},
		{"appointment.update", map[string]any{"chiefComplaint": ""}, []string{"appointments", "intake"}},
		{"appointment.update", map[string]any{"chiefComplaint": nil}, []string{"appointments"}},
		{"task.book", nil, []string{"appointments", "tasks"}},
		{"visit.arrive", nil, []string{"appointments", "visits"}},
		{"visit.arrive", map[string]any{"observations": map[string]any{"weight": map[string]any{"value": 12}}}, []string{"appointments", "intake", "visits"}},
		{"visit.payment_choice", nil, []string{"visits"}},
		{"visit.registration", nil, []string{"visits"}},
		{"visit.room_exit", map[string]any{"status": "waiting"}, []string{"visits"}},
		{"external.review", nil, []string{"clinical", "results"}},
		{"test.attachment", nil, []string{"attachments", "clinical", "results"}},
		{"attachment.upload", map[string]any{"threadId": "thread"}, []string{"attachments", "chat"}},
		{"attachment.upload", map[string]any{"recordId": "record"}, []string{"attachments"}},
		{"chat.save_clinical", nil, []string{"clinical"}},
		{"vaccine.administer", map[string]any{"containerId": "container"}, []string{"clinical", "containers", "stock-movements"}},
		{"vaccine.administer", map[string]any{"discrepancyReason": "Unavailable"}, []string{"clinical", "stock-reconciliation"}},
		{"stock.receive", nil, []string{"containers", "stock-movements", "stock-receipts"}},
		{"stock.lots.quarantine", nil, []string{"containers", "stock-movements"}},
		{"stock.discrepancy.resolve", nil, []string{"containers", "stock-movements", "stock-reconciliation"}},
		{"refund.execute", nil, []string{"payments", "refunds"}},
		{"payment.cash", nil, []string{"payments"}},
		{"record.print", nil, []string{"documents"}},
		{"print_template.publish", nil, []string{"print-templates"}},
		{"growth_pack.activate", nil, nil},
		{"backup.r2.upload", nil, []string{"backups-cloud"}},
		{"backup.recovery.initialize", nil, []string{"recovery-package"}},
		{"patient.future_operation", nil, []string{"patients"}},
		{"password.change", nil, nil},
		{"policies.acknowledge", nil, nil},
		{"reception.preferences", nil, nil},
		{"notification.read", nil, nil},
	} {
		t.Run(test.action+":"+core.JSON(test.payload), func(t *testing.T) {
			// Guardian callers are subject to the same application scope mapping.
			got, err := core.CommandApplications(context.Background(), nil, core.Actor{ID: "guardian", Portal: "guardian"}, test.action, "resource", test.payload)
			if err != nil || !reflect.DeepEqual(got, test.want) {
				t.Fatalf("got %v err=%v want %v", got, err, test.want)
			}
		})
	}
}

func applicationScopeFixture(t *testing.T) *sql.DB {
	t.Helper()
	_, db := engine(t)
	for _, statement := range []string{
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','[]','now'),('guardian','guardian','guardian','Guardian','hash','[]','now')`,
		`INSERT INTO patients(id,name,created_at) VALUES('patient','Patient','now')`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('appointment','patient','2030-01-01T09:00:00Z','2030-01-01T09:20:00Z','consult','normal','staff',1000,'staff','now')`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('visit','patient','appointment','consult','normal','now','now',1,'[]','now')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('record','patient','visit','note','{}','staff','now')`,
		`INSERT INTO tasks(id,patient_id,visit_id,record_id,title,kind,created_at) VALUES('task','patient','visit','record','Task','check','now')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func TestOwnAccountProfileUsesItsAccountApplication(t *testing.T) {
	for _, test := range []struct{ portal, role, application string }{
		{"staff", "assistant", "team"}, {"staff", "doctor", "team"}, {"staff", "admin", "administrators"}, {"guardian", "", "guardians"},
	} {
		got, err := core.CommandApplications(t.Context(), nil, core.Actor{ID: "own-account", Portal: test.portal, WorkspaceRole: test.role}, "account.profile.update", "own-account", nil)
		if err != nil || !reflect.DeepEqual(got, []string{test.application}) {
			t.Fatalf("%s/%s scopes %v %v", test.portal, test.role, got, err)
		}
	}
}

func assertApplicationScopes(t *testing.T, db *sql.DB, action, resource string, payload any, want []string) {
	t.Helper()
	tx, err := db.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	got, err := core.CommandApplications(context.Background(), tx, core.Actor{ID: "staff", Portal: "staff"}, action, resource, payload)
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("%s got %v err=%v want %v", action, got, err, want)
	}
}

func TestCommandApplicationsUseTargetAccountAndBothRoleTransitionSides(t *testing.T) {
	db := applicationScopeFixture(t)
	assertApplicationScopes(t, db, "user.access", "staff", map[string]any{"workspaceRole": "admin"}, []string{"administrators", "team"})
	assertApplicationScopes(t, db, "credential.reissue", "guardian", nil, []string{"guardians"})
	if _, err := db.Exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('staff','admin')`); err != nil {
		t.Fatal(err)
	}
	assertApplicationScopes(t, db, "user.access", "staff", map[string]any{"workspaceRole": "doctor"}, []string{"administrators", "team"})
}

func TestCommandApplicationsConditionalAppointmentAndVisitEffects(t *testing.T) {
	db := applicationScopeFixture(t)
	assertApplicationScopes(t, db, "appointment.cancel", "appointment", nil, []string{"appointments"})
	assertApplicationScopes(t, db, "appointment.restore", "appointment", nil, []string{"appointments"})
	assertApplicationScopes(t, db, "visit.cancel", "visit", nil, []string{"appointments", "tasks", "visits"})
	assertApplicationScopes(t, db, "visit.restore", "visit", nil, []string{"appointments", "visits"})
	assertApplicationScopes(t, db, "task.complete", "task", map[string]any{"status": "completed"}, []string{"tasks"})
	for _, statement := range []string{
		`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('payment','patient','cash',1000,'staff','now')`,
		`INSERT INTO appointment_advances(id,appointment_id,payment_id,amount_minor,state,reason,actor_id,created_at,updated_at) VALUES('advance','appointment','payment',1000,'held','Hold','staff','now','now')`,
		`INSERT INTO task_appointments(id,task_id,task_version,source_patient_id,source_visit_id,record_id,appointment_id,appointment_patient_id,booking_actor_id,active,created_at) VALUES('link','task',1,'patient','visit','record','appointment','patient','staff',1,'now')`,
		`UPDATE tasks SET kind='vaccination' WHERE id='task'`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	assertApplicationScopes(t, db, "appointment.cancel", "appointment", nil, []string{"appointments", "payments", "tasks"})
	assertApplicationScopes(t, db, "appointment.restore", "appointment", nil, []string{"appointments", "tasks"})
	assertApplicationScopes(t, db, "visit.cancel", "visit", nil, []string{"appointments", "payments", "tasks", "visits"})
	assertApplicationScopes(t, db, "visit.restore", "visit", nil, []string{"appointments", "tasks", "visits"})
	assertApplicationScopes(t, db, "task.complete", "task", map[string]any{"status": "completed", "containerId": "container"}, []string{"clinical", "containers", "stock-movements", "tasks"})
	assertApplicationScopes(t, db, "task.complete", "task", map[string]any{"status": "cancelled"}, []string{"tasks"})
}

func TestCommandApplicationsSettingsFallbackReadsPreviousWithinTransaction(t *testing.T) {
	db := applicationScopeFixture(t)
	if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","visitTypes":[]}', 'now')`); err != nil {
		t.Fatal(err)
	}
	assertApplicationScopes(t, db, "settings.update", "schedule", map[string]any{"value": map[string]any{"opens": "10:00", "visitTypes": []any{}}}, []string{"hours"})
	assertApplicationScopes(t, db, "settings.update", "schedule", map[string]any{"value": map[string]any{"opens": "09:00", "visitTypes": []any{}}}, nil)
}

func TestCommandApplicationsIntakeAndTaskEffectsDoNotCoupleCatalogApps(t *testing.T) {
	db := applicationScopeFixture(t)
	assertApplicationScopes(t, db, "visit.observations", "visit", nil, []string{"intake"})
	assertApplicationScopes(t, db, "record.sign", "record", nil, []string{"clinical"})
	assertApplicationScopes(t, db, "visit.room_exit", "visit", map[string]any{"status": "post_consultation"}, []string{"visits"})
	for _, statement := range []string{
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','visit','now','staff','later','staff')`,
		`UPDATE records SET body='{"postTask":{"kind":"procedure","title":"Aftercare"}}' WHERE id='record'`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	assertApplicationScopes(t, db, "visit.observations", "visit", nil, []string{"clinical", "intake"})
	assertApplicationScopes(t, db, "record.sign", "record", nil, []string{"clinical", "tasks"})
	assertApplicationScopes(t, db, "visit.finalize", "visit", nil, []string{"clinical", "tasks", "visits"})
}

func TestCommandApplicationsRegistrationOnlyAddsIntakeForChangedRequirements(t *testing.T) {
	db := applicationScopeFixture(t)
	for _, statement := range []string{
		`INSERT INTO settings(key,value,updated_at) VALUES('vitals','{"fields":[{"key":"weight","required":false}]}','now'),('schedule','{"visitTypes":[{"id":"same","requiredFields":[]},{"id":"weight","requiredFields":["weight"]}]}','now')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	assertApplicationScopes(t, db, "visit.registration", "visit", map[string]any{"visitType": "same"}, []string{"visits"})
	assertApplicationScopes(t, db, "visit.registration", "visit", map[string]any{"visitType": "weight"}, []string{"intake", "visits"})
}

func TestCommandApplicationsDraftRevisionIncludesCancelableSourceTasks(t *testing.T) {
	db := applicationScopeFixture(t)
	assertApplicationScopes(t, db, "record.revise_draft", "record", nil, []string{"clinical", "tasks"})
	if _, err := db.Exec(`UPDATE tasks SET kind='followup' WHERE id='task'`); err != nil {
		t.Fatal(err)
	}
	assertApplicationScopes(t, db, "record.revise_draft", "record", nil, []string{"clinical"})
	if _, err := db.Exec(`UPDATE tasks SET kind='procedure',status='completed' WHERE id='task'`); err != nil {
		t.Fatal(err)
	}
	assertApplicationScopes(t, db, "record.revise_draft", "record", nil, []string{"clinical"})
	if _, err := db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,source_id,created_by,created_at) VALUES('child','patient','visit','note','{}','record','staff','now')`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE tasks SET status='pending' WHERE id='task'`); err != nil {
		t.Fatal(err)
	}
	assertApplicationScopes(t, db, "record.revise_draft", "child", nil, []string{"clinical", "tasks"})
}
