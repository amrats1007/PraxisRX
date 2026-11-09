package operations

import (
	"github.com/misktech/praxisrx/internal/identity"
	"os"
	"sort"
	"strings"
	"testing"
	"time"
)

// Opt-in, synthetic and socket-free: records candidate lookup cost independently
// of HTTP authorization/network overhead. Query-plan regressions are the CI gate.
func TestPatientSearchIndexPerformance(t *testing.T) {
	if os.Getenv("PRAXISRX_SEARCH_BENCH") != "1" {
		t.Skip("opt-in synthetic search measurement")
	}
	h := setup(t)
	if _, err := h.db.Exec(`WITH RECURSIVE n(x) AS (SELECT 0 UNION ALL SELECT x+1 FROM n WHERE x<19999)
 INSERT INTO patients(id,name,phone,created_at) SELECT 'search-perf-'||x,'بحث فريد '||x,'01'||printf('%09d',x),'2026-11-09' FROM n;
 INSERT INTO patient_search_terms(patient_id,normalized_text) SELECT id,name||' '||phone FROM patients WHERE id LIKE 'search-perf-%';`); err != nil {
		t.Fatal(err)
	}
	term := "بحث فريد 19990"
	match, _ := identity.SearchTrigramQuery(term)
	for _, query := range []struct {
		name, sql string
		args      []any
	}{
		{"substring_scan", `SELECT patient_id FROM patient_search_terms WHERE instr(normalized_text,?)>0`, []any{term}},
		{"trigram_index", `SELECT t.patient_id FROM patient_search_fts f JOIN patient_search_terms t ON t.rowid=f.rowid WHERE patient_search_fts MATCH ? AND instr(t.normalized_text,?)>0`, []any{match, term}},
	} {
		samples := []time.Duration{}
		for i := 0; i < 21; i++ {
			start := time.Now()
			rows, err := h.db.Query(query.sql, query.args...)
			if err != nil {
				t.Fatal(err)
			}
			ids := []string{}
			for rows.Next() {
				var id string
				if err := rows.Scan(&id); err != nil {
					t.Fatal(err)
				}
				ids = append(ids, id)
			}
			if err := rows.Err(); err != nil {
				t.Fatal(err)
			}
			rows.Close()
			if len(ids) != 1 || ids[0] != "search-perf-19990" {
				t.Fatal("search semantics changed", ids)
			}
			if i > 0 {
				samples = append(samples, time.Since(start))
			}
		}
		sort.Slice(samples, func(i, j int) bool { return samples[i] < samples[j] })
		t.Logf("search_candidates method=%s patients=20000 samples=%d p50_ms=%.3f p95_ms=%.3f", query.name, len(samples), float64(samples[10])/1e6, float64(samples[18])/1e6)
	}
}

func TestPatientDirectoryCursorPlanUsesItsOrderingIndex(t *testing.T) {
	h := setup(t)
	rows, err := h.db.Query(`EXPLAIN QUERY PLAN SELECT * FROM patients WHERE canonical_id IS NULL AND (created_at,id)<(?,?) ORDER BY created_at DESC,id DESC LIMIT 11`, "2026-11-09", "cursor")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	indexed := false
	for rows.Next() {
		var a, b, c int
		var detail string
		if err := rows.Scan(&a, &b, &c, &detail); err != nil {
			t.Fatal(err)
		}
		t.Log(detail)
		if strings.Contains(detail, "TEMP B-TREE") {
			t.Errorf("directory cursor must use index order: %s", detail)
		}
		if strings.Contains(detail, "SEARCH patients USING INDEX patient_directory_recent") {
			indexed = true
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if !indexed {
		t.Fatal("cursor does not seek into the directory ordering index")
	}
}

func TestPatientSearchCandidatePlanUsesTrigramIndex(t *testing.T) {
	h := setup(t)
	match, _ := identity.SearchTrigramQuery("احمد")
	rows, err := h.db.Query(`EXPLAIN QUERY PLAN SELECT t.patient_id FROM patient_search_fts f JOIN patient_search_terms t ON t.rowid=f.rowid WHERE patient_search_fts MATCH ? AND instr(t.normalized_text,?)>0`, match, "احمد")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	indexed := false
	for rows.Next() {
		var a, b, c int
		var detail string
		if err := rows.Scan(&a, &b, &c, &detail); err != nil {
			t.Fatal(err)
		}
		t.Log(detail)
		if strings.Contains(detail, "VIRTUAL TABLE INDEX") && strings.Contains(detail, ":M") {
			indexed = true
		}
		if strings.HasPrefix(detail, "SCAN t") {
			t.Errorf("search scans the complete normalized projection: %s", detail)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if !indexed {
		t.Fatal("search does not use the trigram MATCH index")
	}
}

func TestPatientDirectoryDeepPagePerformance(t *testing.T) {
	if os.Getenv("PRAXISRX_SEARCH_BENCH") != "1" {
		t.Skip("opt-in synthetic directory measurement")
	}
	h := setup(t)
	if _, err := h.db.Exec(`WITH RECURSIVE n(x) AS (SELECT 0 UNION ALL SELECT x+1 FROM n WHERE x<19999)
 INSERT INTO patients(id,name,created_at) SELECT 'directory-perf-'||printf('%05d',x),'Synthetic','2026-11-09' FROM n;`); err != nil {
		t.Fatal(err)
	}
	for _, method := range []struct {
		name, sql string
		args      []any
	}{
		{"offset_19990", `SELECT id FROM patients WHERE canonical_id IS NULL ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET 19990`, nil},
		{"cursor_19990", `SELECT id FROM patients WHERE canonical_id IS NULL AND (created_at,id)<(?,?) ORDER BY created_at DESC,id DESC LIMIT 10`, []any{"2026-11-09", "directory-perf-00010"}},
	} {
		samples := []time.Duration{}
		const batch = 100 // Keep very short seeks above the platform clock resolution.
		for i := 0; i < 21; i++ {
			start := time.Now()
			for repeat := 0; repeat < batch; repeat++ {
				rows, err := h.db.Query(method.sql, method.args...)
				if err != nil {
					t.Fatal(err)
				}
				ids := []string{}
				for rows.Next() {
					var id string
					if err := rows.Scan(&id); err != nil {
						t.Fatal(err)
					}
					ids = append(ids, id)
				}
				if err := rows.Err(); err != nil {
					t.Fatal(err)
				}
				rows.Close()
				if len(ids) != 10 || ids[0] != "directory-perf-00009" || ids[9] != "directory-perf-00000" {
					t.Fatal("directory boundary changed", ids)
				}
			}
			if i > 0 {
				samples = append(samples, time.Since(start)/batch)
			}
		}
		sort.Slice(samples, func(i, j int) bool { return samples[i] < samples[j] })
		t.Logf("directory_page method=%s patients=20000 batches=%d queries_per_batch=%d p50_batch_mean_ms=%.3f p95_batch_mean_ms=%.3f", method.name, len(samples), batch, float64(samples[10])/1e6, float64(samples[18])/1e6)
	}
}
