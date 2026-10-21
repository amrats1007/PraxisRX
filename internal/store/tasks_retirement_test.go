package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// Historical tables are deliberately local to this fixture; production schema
// must never recreate them for either new or upgraded clinics.
const historicalTasksSchema = `
CREATE TABLE tasks(id TEXT PRIMARY KEY,patient_id TEXT NOT NULL REFERENCES patients(id),visit_id TEXT REFERENCES visits(id),record_id TEXT REFERENCES records(id),title TEXT NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL DEFAULT '{}',status TEXT NOT NULL DEFAULT 'pending',version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
CREATE TABLE task_appointments(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id),appointment_id TEXT NOT NULL REFERENCES appointments(id));
CREATE TABLE task_booking_history(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id),appointment_id TEXT REFERENCES appointments(id),source_snapshot TEXT NOT NULL);
CREATE INDEX task_patient ON tasks(patient_id,status);
CREATE INDEX task_visit ON tasks(visit_id,status);
CREATE INDEX task_recent ON tasks(created_at,id);`

func TestFreshDatabaseHasNoTaskBusinessTables(t *testing.T) {
	db, err := Open(context.Background(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, table := range []string{"tasks", "task_appointments", "task_booking_history"} {
		var count int
		if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, table).Scan(&count); err != nil || count != 0 {
			t.Errorf("retired task table %s exists: %d %v", table, count, err)
		}
	}
}

func taskRetirementFixture(t *testing.T) (string, *sql.DB) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	// Allow the fixture to model the full historical schema both before and after
	// production stops creating the retired tables.
	for _, statement := range []string{
		`DROP TABLE IF EXISTS task_booking_history`, `DROP TABLE IF EXISTS task_appointments`, `DROP TABLE IF EXISTS tasks`, historicalTasksSchema,
		`DELETE FROM data_migrations WHERE key IN ('tasks-feature-retired-v1','independent-operation-permissions-v1','application-read-and-open-permissions-v1')`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','retained-hash','["appointments.manage","tasks.manage","tasks.read","tasks.delete","applications.tasks.open","applications.task-rules.open"]','old'),('unaffected','staff','unaffected','Unaffected','other-hash','["patients.read"]','old'),('guardian','guardian','guardian','Guardian','guardian-hash','["tasks.read"]','old')`,
		`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('staff','assistant')`,
		`INSERT INTO sessions(token_hash,user_id,csrf,expires_at,created_at) VALUES('affected','staff','csrf','later','old'),('keep','unaffected','csrf','later','old'),('guardian-session','guardian','csrf','later','old')`,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','old')`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('ordinary','p','2030-01-01T09:00:00Z','2030-01-01T09:20:00Z','consult','normal','staff',1000,'staff','old'),('task-origin','p','2030-01-02T09:00:00Z','2030-01-02T09:20:00Z','consult','normal','task',1000,'staff','old')`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES('v','p','ordinary','consult','normal','2030-01-01T09:00:00Z','2030-01-01T09:00:00Z',1,'[]','{"weight":12}','old')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('r','p','v','vaccination','{"postTask":{"kind":"vaccination"},"taskId":"historic-task","sourceTaskId":"historic-task"}','signed','staff','old','staff','old')`,
		`INSERT INTO tasks(id,patient_id,visit_id,record_id,title,kind,created_at) VALUES('historic-task','p','v','r','Follow up','followup','old')`,
		`INSERT INTO task_appointments(id,task_id,appointment_id) VALUES('link','historic-task','task-origin')`,
		`INSERT INTO task_booking_history(id,task_id,appointment_id,source_snapshot) VALUES('history','historic-task','task-origin','{"recordId":"r"}')`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('taskRules','[{"recordKind":"note","taskKind":"check","title":"Old rule","enabled":true}]',4,'old'),('schedule','{"visitTypes":[]}',7,'old')`,
		`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('tasks',1,3,'staff','old'),('task-rules',1,4,'staff','old'),('appointments',0,2,'staff','old')`,
		`INSERT INTO stock_products(id,name,unit,units_per_container,created_at) VALUES('product','Vaccine','dose',10,'old')`,
		`INSERT INTO stock_lots(id,product_id,lot_number,expires_at,created_at) VALUES('lot','product','lot-number','2035-01-01','old')`,
		`INSERT INTO stock_containers(id,lot_id,created_at) VALUES('container','lot','old')`,
		`INSERT INTO stock_movements(id,product_id,lot_id,container_id,kind,quantity,record_id,actor_id,created_at) VALUES('movement','product','lot','container','administer',-1,'r','staff','old')`,
		`INSERT INTO charges(id,patient_id,appointment_id,description,amount_minor,actor_id,created_at) VALUES('charge','p','task-origin','consultation',1000,'staff','old')`,
		`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('payment','p','cash',1000,'staff','old')`,
		`INSERT INTO appointment_advances(id,appointment_id,payment_id,amount_minor,state,actor_id,created_at,updated_at,reason) VALUES('advance','task-origin','payment',1000,'held','staff','old','old','retained')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('allocation','payment','charge',1000,'retained','staff','old')`,
		`INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES('audit','staff','task.book','historic-task','old','request')`,
		`INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('event','staff','task.book','historic-task','old')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatalf("fixture statement failed: %s: %v", statement, err)
		}
	}
	// Materialize current reception projections before taking preservation hashes.
	tx, err := db.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := applyReceptionSchema(context.Background(), tx, nil); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	for _, item := range []struct{ key, action, scopes, permissions string }{
		{"ordinary-receipt", "appointment.cancel", `["appointments","tasks","payments"]`, `["appointments.delete"]`},
		{"old-task-receipt", "task.complete", `["tasks","clinical","stock-movements"]`, `["tasks.manage","clinical.create|vaccinations.administer","stock.manage|vaccinations.administer"]`},
		{"mixed-derived-receipt", "appointment.restore", `["appointments","tasks","task-rules"]`, `["appointments.manage|tasks.manage","tasks.delete","applications.tasks.open|patients.read","payments.record"]`},
		{"unrelated-receipt", "appointment.book", `[ "appointments", "intake" ]`, `[ "appointments.create", "visits.intake.create|clinical.create" ]`},
	} {
		digest := sha256.Sum256([]byte("null"))
		if _, err := db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('staff',?,?,'ordinary',?,'{"retained":true,"taskId":"historic-task"}','old')`, item.key, item.action, hex.EncodeToString(digest[:])); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO command_applications(actor_id,command_key,applications) VALUES('staff',?,?)`, item.key, item.scopes); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('staff',?,?)`, item.key, item.permissions); err != nil {
			t.Fatal(err)
		}
	}
	return path, db
}

func taskPreservedData(t *testing.T, db *sql.DB) map[string]string {
	t.Helper()
	result := map[string]string{}
	for _, table := range []string{"patients", "appointments", "visits", "records", "record_restrictions", "test_orders", "stock_products", "stock_lots", "stock_containers", "stock_movements", "stock_discrepancies", "charges", "payments", "payment_allocations", "payment_reports", "refunds", "appointment_advances", "appointment_advance_history", "appointment_transfer_reports", "appointment_transfer_history", "appointment_booking_positions", "visit_registration", "visit_registration_origins", "commands", "audit", "outbox", "staff_workspace_roles"} {
		rows, err := db.Query(`SELECT * FROM ` + table + ` ORDER BY rowid`)
		if err != nil {
			t.Fatal(err)
		}
		columns, err := rows.Columns()
		if err != nil {
			t.Fatal(err)
		}
		all := [][]any{}
		for rows.Next() {
			values, targets := make([]any, len(columns)), make([]any, len(columns))
			for i := range values {
				targets[i] = &values[i]
			}
			if err := rows.Scan(targets...); err != nil {
				t.Fatal(err)
			}
			all = append(all, values)
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		rows.Close()
		result[table] = core.JSON(all)
	}
	return result
}

func TestTaskRetirementPreservesClinicalAppointmentsInventoryFinanceAndReplay(t *testing.T) {
	path, db := taskRetirementFixture(t)
	preserved := taskPreservedData(t, db)
	db.Close()
	for reopen := 0; reopen < 2; reopen++ {
		var err error
		db, err = Open(context.Background(), path)
		if err != nil {
			t.Fatal(err)
		}
		retained := taskPreservedData(t, db)
		for table, want := range preserved {
			if got := retained[table]; got != want {
				t.Fatalf("retirement changed %s: %s != %s", table, got, want)
			}
		}
		for _, query := range []string{
			`SELECT COUNT(*) FROM sqlite_master WHERE name IN ('tasks','task_appointments','task_booking_history','task_patient','task_visit','task_recent')`,
			`SELECT COUNT(*) FROM settings WHERE key='taskRules'`,
			`SELECT COUNT(*) FROM application_access WHERE application_id IN ('tasks','task-rules')`,
			`SELECT COUNT(*) FROM sessions WHERE user_id IN ('staff','guardian')`,
		} {
			var count int
			if err := db.QueryRow(query).Scan(&count); err != nil || count != 0 {
				t.Fatalf("retirement incomplete: %s = %d %v", query, count, err)
			}
		}
		for _, item := range []struct{ query, want string }{
			{`SELECT permissions FROM users WHERE id='staff'`, `["appointments.manage","appointments.create","appointments.delete","appointments.read","applications.appointments.open"]`},
			{`SELECT permissions FROM users WHERE id='guardian'`, `[]`},
			{`SELECT password_hash FROM users WHERE id='staff'`, `retained-hash`},
			{`SELECT token_hash FROM sessions WHERE user_id='unaffected'`, `keep`},
			{`SELECT value FROM settings WHERE key='schedule'`, `{"visitTypes":[]}`},
			{`SELECT applications FROM command_applications WHERE command_key='ordinary-receipt'`, `["appointments","payments"]`},
			{`SELECT applications FROM command_applications WHERE command_key='mixed-derived-receipt'`, `["appointments"]`},
			{`SELECT requirements FROM command_permissions WHERE command_key='mixed-derived-receipt'`, `["appointments.manage","patients.read","payments.record"]`},
			{`SELECT requirements FROM command_permissions WHERE command_key='old-task-receipt'`, `["clinical.create|vaccinations.administer","stock.manage|vaccinations.administer"]`},
			{`SELECT requirements FROM command_permissions WHERE command_key='ordinary-receipt'`, `["appointments.delete"]`},
			{`SELECT requirements FROM command_permissions WHERE command_key='unrelated-receipt'`, `[ "appointments.create", "visits.intake.create|clinical.create" ]`},
			{`SELECT applications FROM command_applications WHERE command_key='unrelated-receipt'`, `[ "appointments", "intake" ]`},
		} {
			var got string
			if err := db.QueryRow(item.query).Scan(&got); err != nil || got != item.want {
				t.Fatalf("%s = %q want %q: %v", item.query, got, item.want, err)
			}
		}
		var integrity string
		if err := db.QueryRow(`PRAGMA integrity_check`).Scan(&integrity); err != nil || integrity != "ok" {
			t.Fatal(integrity, err)
		}
		foreignKeys, err := db.Query(`PRAGMA foreign_key_check`)
		if err != nil {
			t.Fatal(err)
		}
		if foreignKeys.Next() || foreignKeys.Err() != nil {
			t.Fatal("retirement broke foreign keys")
		}
		foreignKeys.Close()
		actor := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"appointments.delete"}}
		response, err := core.New(db).Command(context.Background(), actor, "ordinary-receipt", "appointment.cancel", "ordinary", nil, func(*sql.Tx) (any, error) {
			t.Fatal("ordinary replay executed again")
			return nil, nil
		})
		if err != nil || core.JSON(response) != `{"retained":true,"taskId":"historic-task"}` {
			t.Fatalf("ordinary replay lost: %s %v", core.JSON(response), err)
		}
		actor.Permissions = []string{"patients.read"}
		if _, err := core.New(db).Command(context.Background(), actor, "ordinary-receipt", "appointment.cancel", "ordinary", nil, func(*sql.Tx) (any, error) {
			t.Fatal("unauthorized replay executed")
			return nil, nil
		}); err == nil {
			t.Fatal("retirement weakened ordinary replay authorization")
		}
		db.Close()
	}
}

func TestTaskRetirementFailureRollsBackAllChanges(t *testing.T) {
	path, db := taskRetirementFixture(t)
	if _, err := db.Exec(`CREATE TRIGGER stop_retirement BEFORE DELETE ON application_access WHEN OLD.application_id='tasks' BEGIN SELECT RAISE(ABORT,'retirement failure'); END`); err != nil {
		t.Fatal(err)
	}
	var originalGrants string
	if err := db.QueryRow(`SELECT permissions FROM users WHERE id='staff'`).Scan(&originalGrants); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if opened, err := Open(context.Background(), path); err == nil {
		opened.Close()
		t.Fatal("migration ignored failure")
	}
	db, err := sql.Open("sqlite", path+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, query := range []string{`SELECT COUNT(*) FROM tasks`, `SELECT COUNT(*) FROM task_appointments`, `SELECT COUNT(*) FROM task_booking_history`, `SELECT COUNT(*) FROM settings WHERE key='taskRules'`, `SELECT COUNT(*) FROM sessions WHERE user_id='staff'`} {
		var count int
		if err := db.QueryRow(query).Scan(&count); err != nil || count != 1 {
			t.Fatalf("failed retirement partially applied: %s = %d %v", query, count, err)
		}
	}
	var grants string
	if err := db.QueryRow(`SELECT permissions FROM users WHERE id='staff'`).Scan(&grants); err != nil || grants != originalGrants {
		t.Fatalf("failed migration changed grants: %s %v", grants, err)
	}
}

func TestTaskRetirementAcceptsPartialLegacySchema(t *testing.T) {
	for _, table := range []string{"tasks", "task_appointments", "task_booking_history"} {
		t.Run(table, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "clinic.db")
			db, err := Open(context.Background(), path)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(`CREATE TABLE ` + table + `(id TEXT PRIMARY KEY)`); err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(`DELETE FROM data_migrations WHERE key='tasks-feature-retired-v1'`); err != nil {
				t.Fatal(err)
			}
			db.Close()
			db, err = Open(context.Background(), path)
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var count int
			if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name IN ('tasks','task_appointments','task_booking_history')`).Scan(&count); err != nil || count != 0 {
				t.Fatalf("partial legacy tables survived: %d %v", count, err)
			}
		})
	}
}
