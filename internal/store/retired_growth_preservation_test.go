package store

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/measurements"
)

func TestRetiringGrowthPreservesHistoricDataAndNormalizesOnlyCatalog(t *testing.T) {
	ctx := context.Background()
	name := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(ctx, name)
	if err != nil {
		t.Fatal(err)
	}
	legacy := `{"fields":[{"key":"chiefComplaint","required":true},{"key":"weight","unit":"kg","required":true,"protected":true},{"key":"height","unit":"cm","protected":true,"linkedFields":[{"key":"device","nameAr":"الجهاز","nameEn":"Device","type":"text"}]},{"key":"headCircumference","unit":"cm","protected":true},{"key":"bmi","unit":"kg/m²","protected":true,"derived":true},{"key":"custom","nameAr":"مخصص","nameEn":"Custom","type":"text"}]}`
	const observation = `{"bmi":{"value":21,"unit":"kg/m²","measuredAt":"2026-10-06T08:55:00Z"}}`
	const body = `{"profile":{"growthContext":{"gestationalAge":{"weeks":31,"days":2}},"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[]}}`
	queries := []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,9,'retained')`, []any{legacy}},
		{`INSERT INTO data_migrations(key,applied_at) VALUES('automatic-growth-catalog-v1','retained')`, nil},
		{`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('doctor','staff','doctor','Doctor','retained-hash','retained')`, nil},
		{`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','retained')`, nil},
		{`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES('v','p','consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'[]',?,'retained')`, []any{observation}},
		{`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('signed','p','longitudinal_history',?,'signed','doctor','retained','doctor','retained')`, []any{body}},
		{`CREATE TABLE growth_reports(id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)`, nil},
		{`INSERT INTO growth_reports VALUES('historic-report','immutable stored report')`, nil},
		{`CREATE TABLE measurement_events(id TEXT PRIMARY KEY, body TEXT NOT NULL)`, nil},
		{`INSERT INTO measurement_events VALUES('historic-reading','actual historical reading')`, nil},
	}
	for _, q := range queries {
		if _, err = db.Exec(q.sql, q.args...); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	db, err = openAsPreLedger(ctx, name)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, q := range []struct{ sql, want string }{
		{`SELECT observations FROM visits WHERE id='v'`, observation},
		{`SELECT body FROM records WHERE id='signed'`, body},
		{`SELECT snapshot FROM growth_reports WHERE id='historic-report'`, "immutable stored report"},
		{`SELECT body FROM measurement_events WHERE id='historic-reading'`, "actual historical reading"},
		{`SELECT password_hash FROM users WHERE id='doctor'`, "retained-hash"},
	} {
		var got string
		if err = db.QueryRow(q.sql).Scan(&got); err != nil || got != q.want {
			t.Fatalf("historic data changed: %s %v", q.sql, err)
		}
	}
	var raw string
	var version int
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='vitals'`).Scan(&raw, &version); err != nil || version != 10 {
		t.Fatal(version, err)
	}
	var catalog measurements.Settings
	if err = json.Unmarshal([]byte(raw), &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Fields) != 6 || !catalog.Fields[1].Required || len(catalog.Fields[2].LinkedFields) != 1 || catalog.Fields[5].Key != "custom" {
		t.Fatal(raw)
	}
	for _, f := range catalog.Fields {
		if f.Key == "bmi" && (!f.Protected || measurements.ValidateValue(f, 21.0, nil) != nil) {
			t.Fatal("BMI not ordinary protected input")
		}
	}
	if _, err = measurements.Parse(json.RawMessage(raw), false); err != nil {
		t.Fatal(err)
	}
}
