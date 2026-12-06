package platform

import (
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

const drillPassphrase = "restore drill recovery passphrase"

type drillSource struct {
	base, archive string
	pkg           []byte
	db            *sql.DB
	patients      int
	objects       int
}

// newDrillSource builds a clinic with patients, settings and encrypted
// attachments, then exports it as a replacement host would receive it.
func newDrillSource(t *testing.T, beforeExport func(*sql.DB)) drillSource {
	t.Helper()
	ctx := context.Background()
	base := t.TempDir()
	data, state := filepath.Join(base, "source"), filepath.Join(base, "source-state")
	v, err := OpenVaultWithState(data, state, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(data, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	s := drillSource{base: base, db: db, patients: 25, objects: 3}
	for i := 0; i < s.patients; i++ {
		if _, err = db.Exec("INSERT INTO patients(id,name,created_at) VALUES(?,?,?)", fmt.Sprintf("p%02d", i), fmt.Sprintf("مريض %d", i), core.Now()); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < s.objects; i++ {
		if _, err = v.Put(bytes.Repeat([]byte{byte(i + 1)}, 4096)); err != nil {
			t.Fatal(err)
		}
	}
	if beforeExport != nil {
		beforeExport(db)
	}
	backup, err := NewBackup(core.New(db), v, data, filepath.Join(base, "repository"))
	if err != nil {
		t.Fatal(err)
	}
	if s.pkg, err = backup.InitializeRecovery(drillPassphrase); err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	if err = backup.Export(ctx, &archive); err != nil {
		t.Fatal(err)
	}
	s.archive = filepath.Join(base, "portable.zip")
	if err = os.WriteFile(s.archive, archive.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	return s
}

func (s drillSource) drill(t *testing.T, mutate func(*RestoreDrillInput)) (RestoreDrillReport, string) {
	t.Helper()
	scratch := filepath.Join(s.base, "drill")
	in := RestoreDrillInput{Archive: s.archive, RecoveryPackage: s.pkg, Passphrase: drillPassphrase, Scratch: scratch, Development: true}
	if mutate != nil {
		mutate(&in)
	}
	return RunRestoreDrill(context.Background(), in), in.Scratch
}

func TestRestoreDrillRestoresOpensAndVerifiesClinicCopy(t *testing.T) {
	s := newDrillSource(t, nil)
	report, scratch := s.drill(t, nil)
	if !report.Passed {
		t.Fatalf("drill failed: %+v", report)
	}
	if report.Tables["patients"] != int64(s.patients) {
		t.Fatalf("restored %d patients, want %d", report.Tables["patients"], s.patients)
	}
	if report.Objects < s.objects {
		t.Fatalf("verified %d encrypted objects, want at least %d", report.Objects, s.objects)
	}
	if report.SchemaVersion != store.SchemaVersion || report.SourceSchema != store.SchemaVersion {
		t.Fatalf("schema source=%d restored=%d", report.SourceSchema, report.SchemaVersion)
	}
	if _, err := os.Stat(scratch); !os.IsNotExist(err) || !report.ScratchRemoved {
		t.Fatalf("scratch copy of clinical data left behind: %v", err)
	}
	if report.CompletedAt.Before(report.StartedAt) || report.Scope == "" {
		t.Fatalf("drill timing or scope missing: %+v", report)
	}
	// The live clinic is untouched.
	var n int
	if err := s.db.QueryRow("SELECT count(*) FROM patients").Scan(&n); err != nil || n != s.patients {
		t.Fatalf("source changed: %d %v", n, err)
	}
}

// A backup taken before the migration ledger must restore on this executable,
// which migrates the scratch copy forward while opening it.
func TestRestoreDrillMigratesPreLedgerBackup(t *testing.T) {
	s := newDrillSource(t, func(db *sql.DB) {
		if _, err := db.Exec("DELETE FROM schema_version WHERE version>1"); err != nil {
			t.Fatal(err)
		}
	})
	report, _ := s.drill(t, nil)
	if !report.Passed || report.SourceSchema != 1 || report.SchemaVersion != store.SchemaVersion {
		t.Fatalf("pre-ledger backup drill: %+v", report)
	}
}

func TestRestoreDrillFailsClosedAndRemovesScratch(t *testing.T) {
	s := newDrillSource(t, nil)
	corrupt := filepath.Join(s.base, "corrupt.zip")
	raw, err := os.ReadFile(s.archive)
	if err != nil {
		t.Fatal(err)
	}
	raw[len(raw)/2] ^= 0xff
	if err = os.WriteFile(corrupt, raw, 0600); err != nil {
		t.Fatal(err)
	}
	for name, mutate := range map[string]func(*RestoreDrillInput){
		"wrong passphrase": func(in *RestoreDrillInput) { in.Passphrase = "not the clinic recovery passphrase" },
		"corrupt archive":  func(in *RestoreDrillInput) { in.Archive = corrupt },
		"missing archive":  func(in *RestoreDrillInput) { in.Archive = filepath.Join(s.base, "absent.zip") },
	} {
		t.Run(name, func(t *testing.T) {
			report, scratch := s.drill(t, func(in *RestoreDrillInput) {
				mutate(in)
				in.Scratch = filepath.Join(s.base, "drill-"+name)
			})
			if report.Passed || report.Failure == "" {
				t.Fatalf("failed drill reported success: %+v", report)
			}
			if _, err := os.Stat(scratch); !os.IsNotExist(err) {
				t.Fatalf("failed drill left scratch data: %v", err)
			}
		})
	}
}

func TestRestoreDrillRefusesNonEmptyScratch(t *testing.T) {
	s := newDrillSource(t, nil)
	scratch := filepath.Join(s.base, "occupied")
	keep := filepath.Join(scratch, "operator-notes.txt")
	if err := os.MkdirAll(scratch, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(keep, []byte("keep me"), 0600); err != nil {
		t.Fatal(err)
	}
	report, _ := s.drill(t, func(in *RestoreDrillInput) { in.Scratch = scratch })
	if report.Passed || report.Failure != "scratch_unusable" {
		t.Fatalf("non-empty scratch accepted: %+v", report)
	}
	if raw, err := os.ReadFile(keep); err != nil || string(raw) != "keep me" {
		t.Fatalf("drill touched an existing file: %v", err)
	}
}

func TestRecordedDrillFeedsRecoveryTimeObjective(t *testing.T) {
	state := t.TempDir()
	if drill, err := LatestRestoreDrill(state); err != nil || drill != nil {
		t.Fatalf("no drill recorded yet: %+v %v", drill, err)
	}
	start := time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC)
	report := RestoreDrillReport{StartedAt: start, CompletedAt: start.Add(42 * time.Minute), Scope: "portable export restored on test host", Passed: true}
	if err := RecordRestoreDrill(state, report); err != nil {
		t.Fatal(err)
	}
	drill, err := LatestRestoreDrill(state)
	if err != nil || drill == nil {
		t.Fatal(drill, err)
	}
	r := AssessOperationalReadiness(Runtime{}, OperationalEvidence{ObservedAt: start.Add(time.Hour), RestoreDrill: drill.Evidence()})
	if r.RTO.State != "within_target" || r.RTO.ObservedSeconds == nil || *r.RTO.ObservedSeconds != 42*60 || r.RTO.Scope != report.Scope {
		t.Fatalf("recorded drill did not measure RTO: %+v", r.RTO)
	}
	report.Passed = false
	if err = RecordRestoreDrill(state, report); err != nil {
		t.Fatal(err)
	}
	drill, _ = LatestRestoreDrill(state)
	if r = AssessOperationalReadiness(Runtime{}, OperationalEvidence{ObservedAt: start.Add(time.Hour), RestoreDrill: drill.Evidence()}); r.RTO.State != "failed" {
		t.Fatalf("failed drill not reported: %+v", r.RTO)
	}
}
