package core_test

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

func TestSQLiteCapacityFailurePreservesHistoryAndReturnsSafeAction(t *testing.T) {
	e, db := engine(t)
	db.SetMaxOpenConns(1)
	if _, err := db.Exec("INSERT INTO patients(id,name,created_at) VALUES('historic','Existing record',?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	var pages int
	if err := db.QueryRow("PRAGMA page_count").Scan(&pages); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("PRAGMA max_page_count=" + strconv.Itoa(pages)); err != nil {
		t.Fatal(err)
	}
	_, err := e.Command(context.Background(), core.Actor{ID: "doctor"}, "capacity", "record.create", "historic", nil, func(tx *sql.Tx) (any, error) {
		_, err := tx.Exec("INSERT INTO records(id,patient_id,kind,body,created_by,created_at) VALUES('new','historic','note',?,'doctor',?)", core.JSON(map[string]any{"note": strings.Repeat("private clinical text", 20000)}), core.Now())
		return true, err
	})
	if err == nil {
		t.Fatal("real SQLite page quota failed to reject write")
	}
	w := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/test", nil)
	r = r.WithContext(core.WithRequest(r.Context(), "capacity-case"))
	core.Fail(w, r, err)
	if w.Code != 507 || !strings.Contains(w.Body.String(), "storage_capacity") || !strings.Contains(w.Body.String(), "capacity-case") || strings.Contains(w.Body.String(), "private clinical") {
		t.Fatalf("unsafe or unactionable capacity response: %d %s", w.Code, w.Body.String())
	}
	var patients, records, audits int
	db.QueryRow("SELECT COUNT(*) FROM patients").Scan(&patients)
	db.QueryRow("SELECT COUNT(*) FROM records").Scan(&records)
	db.QueryRow("SELECT COUNT(*) FROM audit").Scan(&audits)
	if patients != 1 || records != 0 || audits != 0 {
		t.Fatal("capacity failure changed prior history or partially committed")
	}
}
