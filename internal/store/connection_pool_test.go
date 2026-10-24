package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestClinicPoolRetainsConnectionsAfterConcurrentReads(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "pool.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var conns []*sql.Conn
	for i := 0; i < db.Stats().MaxOpenConnections; i++ {
		conn, err := db.Conn(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		conns = append(conns, conn)
	}
	for _, conn := range conns {
		if err := conn.Close(); err != nil {
			t.Fatal(err)
		}
	}
	if stats := db.Stats(); stats.MaxIdleClosed != 0 {
		t.Fatalf("concurrent reads discarded %d reusable SQLite connections", stats.MaxIdleClosed)
	}
}
