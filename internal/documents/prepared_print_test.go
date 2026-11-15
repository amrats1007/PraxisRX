package documents

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"reflect"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

type holdingPrintVault struct {
	entered chan struct{}
	release chan struct{}
	puts    atomic.Int32
}

func TestPreparedPrintRenderingDoesNotHoldWriter(t *testing.T) {
	h, template := preparedPrintFixture(t)
	entered, release := make(chan struct{}, 1), make(chan struct{})
	var once sync.Once
	t.Cleanup(func() { once.Do(func() { close(release) }) })
	h.s.renderPrint = func(layout Layout, values map[string]string, tests *prescriptionTestContent, medicines ...[]PrescriptionMedicine) ([]byte, string, error) {
		entered <- struct{}{}
		<-release
		return renderWithTests(layout, values, tests, medicines...)
	}
	printed := make(chan *httptest.ResponseRecorder, 1)
	go func() { printed <- preparedPrintCall(h, "off-writer-render", template) }()
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("print never reached renderer")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	_, err := h.s.e.Command(ctx, core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"*"}}, "save-while-rendering", "patient.update", "patient", map[string]any{"version": 1}, func(tx *sql.Tx) (any, error) {
		_, err := tx.ExecContext(ctx, `UPDATE patients SET phone='saved-during-render' WHERE id='patient'`)
		return true, err
	})
	cancel()
	once.Do(func() { close(release) })
	out := <-printed
	if err != nil {
		t.Fatalf("render held the command writer: %v", err)
	}
	if out.Code != 200 {
		t.Fatalf("print failed after independent write: %d %s", out.Code, out.Body.String())
	}
}

func TestPreparedPrintRejectsChangedPlanAndAuthority(t *testing.T) {
	cases := []struct {
		name, query string
		status      int
		tests       bool
	}{
		{"record-version", `UPDATE records SET version=version+1 WHERE id='prepared-record'`, 409, false},
		{"record-content", `UPDATE records SET body='{"instructions":"Changed after preparation"}' WHERE id='prepared-record'`, 409, false},
		{"template-version", `UPDATE print_templates SET version=version+1 WHERE id='prepared-template'`, 409, false},
		{"template-content", `UPDATE print_templates SET body=json_set(body,'$.fields[0].fontSize',13) WHERE id='prepared-template'`, 409, false},
		{"patient-name", `UPDATE patients SET name='Changed patient' WHERE id='patient'`, 409, false},
		{"patient-dob-provenance", `UPDATE patients SET dob_estimated=1 WHERE id='patient'`, 409, false},
		{"physician-name", `UPDATE users SET name='Changed physician' WHERE id='staff'`, 409, false},
		{"clinic-content", `INSERT INTO settings(key,value,updated_at) VALUES('clinic','{"nameEn":"Changed clinic"}','2026-11-14T12:00:00Z')`, 409, false},
		{"test-content", `UPDATE test_orders SET name='Changed test' WHERE id='prepared-test'`, 409, true},
		{"test-identity", `UPDATE test_orders SET id='different-test' WHERE id='prepared-test'`, 409, true},
		{"revoked-read", `UPDATE users SET permissions='["records.print"]' WHERE id='staff'`, 403, false},
		{"revoked-print", `UPDATE users SET permissions='["clinical.read"]' WHERE id='staff'`, 403, false},
		{"application-closed", `INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('documents',1,1,'staff','2026-11-14T12:00:00Z')`, 423, false},
		{"record-status", `UPDATE records SET status='cancelled' WHERE id='prepared-record'`, 409, false},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			h, template := preparedPrintFixture(t)
			if test.tests {
				for _, statement := range []struct {
					query string
					args  []any
				}{
					{`UPDATE print_templates SET body=? WHERE id='prepared-template'`, []any{core.JSON(requestedTestsLayout(t))}},
					{`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('prepared-visit','patient','consult','normal','2026-11-14T12:00:00Z','2026-11-14T12:00:00Z',1,'[]','2026-11-14T12:00:00Z')`, nil},
					{`UPDATE records SET visit_id='prepared-visit' WHERE id='prepared-record'`, nil},
					{`INSERT INTO test_orders(id,patient_id,visit_id,name,category,created_at) VALUES('prepared-test','patient','prepared-visit','CBC','lab','2026-11-14T12:00:00Z')`, nil},
				} {
					if _, err := h.s.e.DB.Exec(statement.query, statement.args...); err != nil {
						t.Fatal(err)
					}
				}
			}
			h.s.renderPrint = func(layout Layout, values map[string]string, tests *prescriptionTestContent, medicines ...[]PrescriptionMedicine) ([]byte, string, error) {
				ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
				defer cancel()
				if _, err := h.s.e.Exec(ctx, test.query); err != nil {
					return nil, "", err
				}
				return renderWithTests(layout, values, tests, medicines...)
			}
			out := preparedPrintCall(h, "changed-plan", template)
			if out.Code != test.status {
				t.Fatalf("changed plan/authority accepted: status=%d want=%d body=%s", out.Code, test.status, out.Body.String())
			}
			for _, table := range []string{"print_artifacts", "commands", "outbox", "audit"} {
				var count int
				if err := h.s.e.DB.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil {
					t.Fatal(err)
				}
				if count != 0 {
					t.Fatalf("rejected print left %s effects: %d", table, count)
				}
			}
		})
	}
}

func TestPreparedPrintCachedReceiptDoesNotRenderOrRequireOldPlan(t *testing.T) {
	h, template := preparedPrintFixture(t)
	var renders atomic.Int32
	h.s.renderPrint = func(layout Layout, values map[string]string, tests *prescriptionTestContent, medicines ...[]PrescriptionMedicine) ([]byte, string, error) {
		renders.Add(1)
		return renderWithTests(layout, values, tests, medicines...)
	}
	first := preparedPrintCall(h, "same-print", template)
	if first.Code != 200 {
		t.Fatalf("initial print: %d %s", first.Code, first.Body.String())
	}
	for _, q := range []string{`UPDATE records SET version=2,body='{"diagnosis":"Later revision"}' WHERE id='prepared-record'`, `UPDATE print_templates SET version=4,status='draft' WHERE id='prepared-template'`} {
		if _, err := h.s.e.DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	h.s.v = nil
	replay := preparedPrintCall(h, "same-print", template)
	var before, after any
	if err := json.Unmarshal(first.Body.Bytes(), &before); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(replay.Body.Bytes(), &after); err != nil {
		t.Fatal(err)
	}
	if replay.Code != 200 || !reflect.DeepEqual(before, after) || renders.Load() != 1 {
		t.Fatalf("cached print was rebuilt/rejected: status=%d renders=%d body=%s", replay.Code, renders.Load(), replay.Body.String())
	}
	if _, err := h.s.e.DB.Exec(`UPDATE users SET permissions='["records.print"]' WHERE id='staff'`); err != nil {
		t.Fatal(err)
	}
	if out := preparedPrintCall(h, "same-print", template); out.Code != 403 {
		t.Fatalf("cached receipt bypassed revoked read: %d %s", out.Code, out.Body.String())
	}
	if _, err := h.s.e.DB.Exec(`UPDATE users SET permissions='["*"]' WHERE id='staff'`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.s.e.DB.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('documents',1,1,'staff','2026-11-14T12:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if out := preparedPrintCall(h, "same-print", template); out.Code != 423 {
		t.Fatalf("cached receipt bypassed closed application: %d %s", out.Code, out.Body.String())
	}
	if renders.Load() != 1 {
		t.Fatal("rejected receipt re-rendered")
	}
}

type concurrentPrintVault struct{ puts atomic.Int32 }

func (v *concurrentPrintVault) Put([]byte) (string, error) {
	return fmt.Sprintf("concurrent-%d", v.puts.Add(1)), nil
}
func (v *concurrentPrintVault) Get(string) ([]byte, error) { return nil, fmt.Errorf("unused") }

func TestPreparedPrintConcurrentSameKeyPublishesOneArtifactAndReceipt(t *testing.T) {
	h, template := preparedPrintFixture(t)
	entered, release := make(chan struct{}, 2), make(chan struct{})
	var once sync.Once
	t.Cleanup(func() { once.Do(func() { close(release) }) })
	h.s.v = &concurrentPrintVault{}
	h.s.renderPrint = func(layout Layout, values map[string]string, tests *prescriptionTestContent, medicines ...[]PrescriptionMedicine) ([]byte, string, error) {
		entered <- struct{}{}
		<-release
		return renderWithTests(layout, values, tests, medicines...)
	}
	done := make(chan *httptest.ResponseRecorder, 2)
	for i := 0; i < 2; i++ {
		go func() { done <- preparedPrintCall(h, "concurrent-same-key", template) }()
	}
	for i := 0; i < 2; i++ {
		select {
		case <-entered:
		case <-time.After(10 * time.Second):
			t.Fatal("concurrent preparation did not enter renderer")
		}
	}
	once.Do(func() { close(release) })
	one, two := <-done, <-done
	if dataID(t, one) != dataID(t, two) {
		t.Fatalf("same command returned different artifacts: %s %s", one.Body.String(), two.Body.String())
	}
	for _, table := range []string{"print_artifacts", "commands", "outbox", "audit"} {
		var count int
		if err := h.s.e.DB.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Fatalf("same key produced %d %s effects", count, table)
		}
	}
}

func (v *holdingPrintVault) Put(pdf []byte) (string, error) {
	n := v.puts.Add(1)
	v.entered <- struct{}{}
	<-v.release
	return fmt.Sprintf("prepared-%d", n), nil
}
func (v *holdingPrintVault) Get(string) ([]byte, error) { return nil, fmt.Errorf("unused") }

func preparedPrintFixture(t *testing.T) (*harness, string) {
	t.Helper()
	h := fixture(t)
	for _, statement := range []struct {
		query string
		args  []any
	}{
		{`INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('prepared-template','Synthetic print',?,'published',3,?)`, []any{core.JSON(DefaultLayout()), core.Now()}},
		{`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('prepared-record','patient','prescription','{}','saved','staff',?,'staff',?)`, []any{core.Now(), core.Now()}},
	} {
		if _, err := h.s.e.DB.Exec(statement.query, statement.args...); err != nil {
			t.Fatal(err)
		}
	}
	return h, "prepared-template"
}
func preparedPrintCall(h *harness, key, template string, checks ...func(*sql.Tx) error) *httptest.ResponseRecorder {
	request := httptest.NewRequest("POST", "/api/v1/staff/records/prepared-record/print", bytes.NewBufferString(fmt.Sprintf(`{"templateId":%q,"version":1}`, template)))
	request.Header.Set("Idempotency-Key", key)
	request = request.WithContext(core.WithActor(request.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"*"}}))
	for _, check := range checks {
		request = request.WithContext(core.WithCommandAuthorization(request.Context(), check))
	}
	output := httptest.NewRecorder()
	h.m.ServeHTTP(output, request)
	return output
}

func TestPreparedPrintRechecksComposedSessionAuthorityAfterPreparation(t *testing.T) {
	h, template := preparedPrintFixture(t)
	var valid atomic.Bool
	valid.Store(true)
	var checks atomic.Int32
	authorize := func(*sql.Tx) error {
		checks.Add(1)
		if !valid.Load() {
			return core.E("unauthorized", 401)
		}
		return nil
	}
	h.s.renderPrint = func(layout Layout, values map[string]string, tests *prescriptionTestContent, medicines ...[]PrescriptionMedicine) ([]byte, string, error) {
		valid.Store(false)
		return renderWithTests(layout, values, tests, medicines...)
	}
	out := preparedPrintCall(h, "revoked-during-render", template, authorize)
	if out.Code != 401 || checks.Load() < 2 {
		t.Fatalf("session guard lost between preparation and final command: status=%d checks=%d body=%s", out.Code, checks.Load(), out.Body.String())
	}
	for _, table := range []string{"print_artifacts", "commands", "outbox", "audit"} {
		var count int
		if err := h.s.e.DB.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Fatalf("revoked print left %d %s effects", count, table)
		}
	}
}

func TestPreparedPrintVaultWorkDoesNotHoldWriter(t *testing.T) {
	h, template := preparedPrintFixture(t)
	vault := &holdingPrintVault{entered: make(chan struct{}, 1), release: make(chan struct{})}
	h.s.v = vault
	printed := make(chan *httptest.ResponseRecorder, 1)
	go func() { printed <- preparedPrintCall(h, "off-writer-vault", template) }()
	select {
	case <-vault.entered:
	case <-time.After(10 * time.Second):
		t.Fatal("print never reached vault")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	_, writerErr := h.s.e.Command(ctx, core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"*"}}, "independent-write", "patient.update", "patient", map[string]any{"version": 1}, func(tx *sql.Tx) (any, error) {
		_, err := tx.ExecContext(ctx, `UPDATE patients SET phone='synthetic-phone' WHERE id='patient'`)
		return map[string]bool{"saved": true}, err
	})
	cancel()
	close(vault.release)
	output := <-printed
	if writerErr != nil {
		t.Fatalf("vault preparation held the command writer: %v", writerErr)
	}
	if output.Code != 200 {
		t.Fatalf("print failed after independent writer: %d %s", output.Code, output.Body.String())
	}
}
