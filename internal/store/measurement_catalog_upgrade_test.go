package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/measurements"
)

func TestSystemMeasurementCatalogUpgradeBacksUpAndPreservesExistingData(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	legacy := `{"fields":[{"key":"chiefComplaint","required":true},{"key":"measurement_custom","nameAr":"خاص","nameEn":"Custom","type":"text"}]}`
	if _, err = db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,7,'retained'),('growth.optionalMetrics','[]',3,'retained')`, legacy); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('retained','staff','retained','Retained','retained-hash','["clinical.read"]','retained')`); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()
	db, err = openAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	var raw, hash, grants, optional string
	var version int
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='vitals'`).Scan(&raw, &version); err != nil {
		t.Fatal(err)
	}
	var settings measurements.Settings
	if err = json.Unmarshal([]byte(raw), &settings); err != nil {
		t.Fatal(err)
	}
	if len(settings.Fields) != 6 || version != 8 || settings.Fields[1].Key != "measurement_custom" {
		t.Fatalf("catalog not upgraded safely: %s v%d", raw, version)
	}
	if err = db.QueryRow(`SELECT password_hash,permissions FROM users WHERE id='retained'`).Scan(&hash, &grants); err != nil || hash != "retained-hash" || grants != `["clinical.read"]` {
		t.Fatal("account changed", err)
	}
	if err = db.QueryRow(`SELECT value FROM settings WHERE key='growth.optionalMetrics'`).Scan(&optional); err != nil || optional != "[]" {
		t.Fatal("legacy option lost", err)
	}
	var archived string
	if err = db.QueryRow(`SELECT json_extract(body,'$.vitals.value') FROM measurement_catalog_history WHERE key='system-measurement-catalog-v1'`).Scan(&archived); err != nil || archived != legacy {
		t.Fatal("missing exact legacy provenance", err)
	}
	_ = db.Close()
	db, err = openAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var again string
	var count int
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='vitals'`).Scan(&again, &version); err != nil || again != raw || version != 8 {
		t.Fatal("repeated migration changed settings", err)
	}
	if err = db.QueryRow(`SELECT COUNT(*) FROM measurement_catalog_history`).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
	backups, err := filepath.Glob(filepath.Join(filepath.Dir(path), "migration-backups", "*system-measurements*.db"))
	if err != nil || len(backups) != 1 {
		t.Fatal("consistent migration backup missing", backups, err)
	}
	backup, err := sql.Open("sqlite", backups[0])
	if err != nil {
		t.Fatal(err)
	}
	defer backup.Close()
	var integrity, saved string
	if err = backup.QueryRow(`PRAGMA integrity_check`).Scan(&integrity); err != nil || integrity != "ok" {
		t.Fatal(integrity, err)
	}
	if err = backup.QueryRow(`SELECT value FROM settings WHERE key='vitals'`).Scan(&saved); err != nil || saved != legacy {
		t.Fatal("backup not before migration", err)
	}
}
