package store

import (
 "context"
 "path/filepath"
 "testing"
)

func TestFreshDatabaseDoesNotCreateGrowthBusinessTables(t *testing.T) {
 db, err := Open(context.Background(), filepath.Join(t.TempDir(), "clinic.db"))
 if err != nil { t.Fatal(err) }
 defer db.Close()
 for _, name := range []string{"growth_packs","growth_reports","growth_migration_history","measurement_sets","measurement_events","measurement_event_revisions","measurement_legacy_visits"} {
  var count int
  if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, name).Scan(&count); err != nil { t.Fatal(err) }
  if count != 0 { t.Errorf("retired business schema still created: %s", name) }
 }
}
