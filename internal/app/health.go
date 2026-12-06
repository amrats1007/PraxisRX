package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
)

func (a *App) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	database := databaseHealth(ctx, a.Engine.DB, filepath.Join(a.Config.DataDir, "clinic.db"))
	var raw string
	var security any
	if err := a.Engine.DB.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='security'").Scan(&raw); err == nil {
		_ = json.Unmarshal([]byte(raw), &security)
	}
	backup := a.Backup.Status()
	client, cloudErr := a.cloud(ctx)
	if cloudErr == nil {
		backup["cloudEnabled"] = client.Enabled()
	} else {
		backup["cloudEnabled"] = nil
		backup["cloudError"] = "cloud_status_unavailable"
		var configurationError *core.Error
		if errors.As(cloudErr, &configurationError) && configurationError.Code == "invalid_configuration" {
			backup["cloudError"] = "invalid_configuration"
		}
	}
	storage := platform.StorageHealth(a.Config)
	storage["volumes"] = platform.StorageVolumes(a.Config)
	now := time.Now().UTC()
	report := map[string]any{
		"version": Version, "development": a.Config.Development,
		"buildIdentity": platform.CurrentBuildIdentity(),
		"checkedAt":     now.Format(time.RFC3339Nano),
		"database":      database, "storage": storage,
		"resources":   resourceHealth(a.Engine.DB),
		"certificate": a.certificateStatus(r), "backup": backup,
		"sessionsConnected": a.active.Load(), "security": security,
		"lanListener":    a.Config.Listen,
		"internetAccess": a.internetHealth(),
	}
	if a.Config.LegacyTunnelFields != "" {
		report["legacyTunnelConfiguration"] = a.Config.LegacyTunnelFields
	}
	evidence := platform.OperationalEvidence{ObservedAt: now, StorageStatus: storage, BackupStatus: backup}
	// The latest drill recorded by `clinic-server restore-drill` measures RTO.
	if drill, err := platform.LatestRestoreDrill(a.Config.EffectiveStateDir()); err == nil && drill != nil {
		evidence.RestoreDrill = drill.Evidence()
		report["restoreDrill"] = drill
	} else if err != nil {
		report["restoreDrill"] = map[string]any{"error": "restore_drill_record_unreadable"}
	}
	report["operationalReadiness"] = platform.AssessOperationalReadiness(a.Config, evidence)
	if a.updateWorkAllowed() {
		if err := a.syncOperationalIncidents(ctx, a.operationalSignals()); err != nil {
			report["incidentStatus"] = "unavailable"
		}
	}
	if incidents, err := a.readOperationalIncidents(ctx); err == nil {
		report["incidents"] = incidents
	} else {
		report["incidentStatus"] = "unavailable"
	}
	report["database"].(map[string]any)["writer"] = a.Engine.WriterStats()
	if a.walMonitor != nil {
		report["database"].(map[string]any)["checkpoint"] = a.walMonitor.Snapshot()
	}
	if !a.startedAt.IsZero() {
		report["startedAt"] = a.startedAt.UTC().Format(time.RFC3339Nano)
		report["uptimeSeconds"] = max(int64(0), int64(now.Sub(a.startedAt).Seconds()))
	}
	w.Header().Set("Cache-Control", "no-store")
	core.Reply(w, http.StatusOK, report)
}

func databaseHealth(ctx context.Context, db *sql.DB, path string) map[string]any {
	var runtime, mode string
	var pages, pageSize, freePages int64
	var synchronous, foreignKeys, busyTimeout, autoCheckpoint int
	// Read-only pragmas: no integrity scan, checkpoint or filesystem traversal.
	conn, err := db.Conn(ctx)
	if err != nil {
		return map[string]any{"status": "unavailable", "code": "database_query_failed", "fileStatsAvailable": false}
	}
	defer conn.Close()
	err = conn.QueryRowContext(ctx, `SELECT sqlite_version(),
		(SELECT journal_mode FROM pragma_journal_mode),
		(SELECT page_count FROM pragma_page_count),
		(SELECT page_size FROM pragma_page_size),
		(SELECT freelist_count FROM pragma_freelist_count)`).Scan(&runtime, &mode, &pages, &pageSize, &freePages)

	if err == nil {
		for pragma, target := range map[string]*int{"synchronous": &synchronous, "foreign_keys": &foreignKeys, "busy_timeout": &busyTimeout, "wal_autocheckpoint": &autoCheckpoint} {
			if err = conn.QueryRowContext(ctx, "PRAGMA "+pragma).Scan(target); err != nil {
				break
			}
		}
	}
	if err != nil {
		return map[string]any{"status": "unavailable", "code": "database_query_failed", "fileStatsAvailable": false}
	}
	report := map[string]any{
		"status": "ok", "runtime": runtime, "mode": mode,
		"pageCount": pages, "pageSize": pageSize, "freePages": freePages,
		"logicalSizeBytes": pages * pageSize, "freeBytes": freePages * pageSize,
		"fileStatsAvailable": true,
		"synchronous":        synchronous, "foreignKeys": foreignKeys == 1, "busyTimeoutMilliseconds": busyTimeout, "autoCheckpointPages": autoCheckpoint,
	}
	for _, file := range []struct{ suffix, field string }{{"", "sizeBytes"}, {"-wal", "walBytes"}, {"-shm", "sharedMemoryBytes"}} {
		info, err := os.Lstat(path + file.suffix)
		if os.IsNotExist(err) && file.suffix != "" {
			report[file.field] = int64(0)
		} else if err == nil && info.Mode().IsRegular() {
			report[file.field] = info.Size()
		} else {
			report["fileStatsAvailable"] = false
			report["code"] = "database_file_metrics_unavailable"
		}
	}
	return report
}
