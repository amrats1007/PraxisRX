package store_test

import (
	"context"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/store"
	"path/filepath"
	"testing"
)

func TestClinicCollectionIdentityMigrationPreservesMetadataAndRunsOnce(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "legacy.db")
	db, err := store.OpenAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	raw := `{"phones":[{"number":"01000000001","kind":"mobile"}],"services":[{"nameAr":"خدمة","nameEn":"Service","enabled":true}],"retained":{"source":"legacy"}}`
	if _, err = db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinic',?,3,'old')`, raw); err != nil {
		db.Close()
		t.Fatal(err)
	}
	if _, err = db.Exec(`DELETE FROM data_migrations WHERE key='clinic-collection-identities-v1'`); err != nil {
		db.Close()
		t.Fatal(err)
	}
	db.Close()
	db, err = store.OpenAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	var migrated string
	var version int
	err = db.QueryRow(`SELECT value,version FROM settings WHERE key='clinic'`).Scan(&migrated, &version)
	db.Close()
	if err != nil {
		t.Fatal(err)
	}
	var clinic map[string]any
	if json.Unmarshal([]byte(migrated), &clinic) != nil {
		t.Fatal(migrated)
	}
	if version != 4 || clinic["retained"].(map[string]any)["source"] != "legacy" {
		t.Fatal(version, migrated)
	}
	for _, collection := range []string{"phones", "services"} {
		if clinic[collection].([]any)[0].(map[string]any)["id"] == nil {
			t.Fatal(migrated)
		}
	}
	db, err = store.OpenAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var after string
	var afterVersion int
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='clinic'`).Scan(&after, &afterVersion); err != nil || after != migrated || afterVersion != version {
		t.Fatalf("repeat migration: %d %s %v", afterVersion, after, err)
	}
}
