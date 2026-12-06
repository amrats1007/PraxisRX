package app

import (
	"context"
	"github.com/misktech/praxisrx/internal/platform"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestHealthResourceCountersAreMeasuredAndCumulative(t *testing.T) {
	a := testApp(t)
	report := resourceHealth(a.Engine.DB)
	if report["heapAllocatedBytes"].(uint64) == 0 || report["goroutines"].(int) < 1 {
		t.Fatalf("missing runtime measurements: %v", report)
	}
	pool := report["databasePool"].(map[string]any)
	if pool["waitCount"].(int64) < 0 || pool["waitTotalSeconds"].(float64) < 0 || pool["open"].(int) != pool["inUse"].(int)+pool["idle"].(int) {
		t.Fatalf("invalid database counters: %v", pool)
	}
}

func TestHealthReportsActualDatabaseAndStorageMeasurements(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "health-admin", "staff", []string{"settings.manage"})
	out := fileJSON(t, a, admin, "GET", "/api/v1/staff/health", "", "")
	fileStatus(t, out, http.StatusOK)
	if out.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("health snapshots may be cached")
	}
	data := fileData(t, out)
	stamp, err := time.Parse(time.RFC3339Nano, textHealth(data["checkedAt"]))
	if err != nil || time.Since(stamp) > time.Minute {
		t.Fatalf("missing fresh server check time: %v", data["checkedAt"])
	}
	if _, err := time.Parse(time.RFC3339Nano, textHealth(data["startedAt"])); err != nil {
		t.Fatal("missing server start time")
	}
	database := data["database"].(map[string]any)
	if database["status"] != "ok" || database["mode"] != "wal" {
		t.Fatalf("database response not measured: %#v", database)
	}
	if database["synchronous"] != float64(2) || database["foreignKeys"] != true || database["busyTimeoutMilliseconds"] != float64(5000) || database["autoCheckpointPages"] != float64(1000) {
		t.Fatalf("missing durability measurements: %#v", database)
	}
	writer, ok := database["writer"].(map[string]any)
	if !ok || writer["waiting"].(float64) < 0 || writer["waitCount"].(float64) < 0 {
		t.Fatalf("missing application writer measurements: %#v", database)
	}
	info, err := os.Stat(filepath.Join(a.Config.DataDir, "clinic.db"))
	if err != nil || database["sizeBytes"] != float64(info.Size()) {
		t.Fatalf("database size differs from actual file: %#v / %v", database, err)
	}
	if database["logicalSizeBytes"] != database["pageCount"].(float64)*database["pageSize"].(float64) {
		t.Fatal("database page accounting does not match")
	}
	storage := data["storage"].(map[string]any)
	volumes, ok := storage["volumes"].([]any)
	if !ok || len(volumes) != 2 {
		t.Fatalf("missing both storage locations: %#v", storage)
	}
	for i, kind := range []string{"data", "backup"} {
		volume := volumes[i].(map[string]any)
		if volume["kind"] != kind || volume["status"] == "unavailable" || volume["totalBytes"].(float64) <= 0 {
			t.Fatalf("missing actual volume capacity: %#v", volume)
		}
		if volume["availableBytes"].(float64) > volume["totalBytes"].(float64) {
			t.Fatalf("invalid capacity: %#v", volume)
		}
	}
}

func TestHealthKeepsOtherDiagnosticsWhenDatabaseIsUnavailable(t *testing.T) {
	a := testApp(t)
	if err := a.Engine.DB.Close(); err != nil {
		t.Fatal(err)
	}
	out := httptest.NewRecorder()
	a.health(out, httptest.NewRequest("GET", "/api/v1/staff/health", nil))
	fileStatus(t, out, http.StatusOK)
	data := fileData(t, out)
	if data["database"].(map[string]any)["status"] != "unavailable" || data["storage"] == nil || data["checkedAt"] == nil {
		t.Fatalf("one failed check erased the rest: %#v", data)
	}
	backup := data["backup"].(map[string]any)
	if backup["cloudEnabled"] != nil || backup["cloudError"] != "cloud_status_unavailable" {
		t.Fatalf("unread cloud settings were reported as disabled or invalid: %#v", backup)
	}
}

func TestHealthDistinguishesInvalidCloudConfiguration(t *testing.T) {
	a := testApp(t)
	execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('r2','invalid','now')`)
	out := httptest.NewRecorder()
	a.health(out, httptest.NewRequest("GET", "/api/v1/staff/health", nil))
	fileStatus(t, out, http.StatusOK)
	backup := fileData(t, out)["backup"].(map[string]any)
	if backup["cloudEnabled"] != nil || backup["cloudError"] != "invalid_configuration" {
		t.Fatalf("invalid settings were not distinguished from failed reads: %#v", backup)
	}
}

func TestHealthRequiresAuthorizedStaff(t *testing.T) {
	a := testApp(t)
	staff := fileActor(t, a, "health-reader-denied", "staff", []string{"patients.read"})
	fileStatus(t, fileJSON(t, a, fileClient{}, "GET", "/api/v1/staff/health", "", ""), http.StatusUnauthorized)
	fileStatus(t, fileJSON(t, a, staff, "GET", "/api/v1/staff/health", "", ""), http.StatusForbidden)
}

func TestHealthFileMeasurementFailureDoesNotInventZeroSizes(t *testing.T) {
	a := testApp(t)
	database := databaseHealth(context.Background(), a.Engine.DB, filepath.Join(t.TempDir(), "missing.db"))
	if database["status"] != "ok" || database["fileStatsAvailable"] != false || database["sizeBytes"] != nil {
		t.Fatalf("failed file measurement was represented as a real size: %#v", database)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if databaseHealth(ctx, a.Engine.DB, "unused")["status"] != "unavailable" {
		t.Fatal("cancelled database probe was reported as healthy")
	}
}

func textHealth(value any) string {
	text, _ := value.(string)
	return text
}

func TestHealthMeasuresRecoveryTimeFromRecordedDrill(t *testing.T) {
	a := testApp(t)
	read := func() map[string]any {
		out := httptest.NewRecorder()
		a.health(out, httptest.NewRequest("GET", "/api/v1/staff/health", nil))
		fileStatus(t, out, http.StatusOK)
		return fileData(t, out)["operationalReadiness"].(map[string]any)["rto"].(map[string]any)
	}
	if rto := read(); rto["state"] != "unknown" {
		t.Fatalf("RTO measured without a drill: %#v", rto)
	}
	start := time.Now().UTC().Add(-time.Hour)
	drill := platform.RestoreDrillReport{StartedAt: start, CompletedAt: start.Add(20 * time.Minute), Scope: "portable export restored on replacement host", Passed: true}
	if err := platform.RecordRestoreDrill(a.Config.EffectiveStateDir(), drill); err != nil {
		t.Fatal(err)
	}
	if rto := read(); rto["state"] != "within_target" || rto["observedSeconds"] != float64(20*60) {
		t.Fatalf("recorded drill not measured: %#v", rto)
	}
}
