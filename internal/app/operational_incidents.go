package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"sort"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
)

type operationalIncident struct {
	Code                  string `json:"code"`
	Severity              string `json:"severity"`
	OwnerRole             string `json:"ownerRole"`
	AssigneeID            string `json:"assigneeId,omitempty"`
	FirstSeen             string `json:"firstSeen"`
	ResolvedAt            string `json:"resolvedAt,omitempty"`
	AcknowledgedAt        string `json:"acknowledgedAt,omitempty"`
	AcknowledgedBy        string `json:"acknowledgedBy,omitempty"`
	Occurrences           int    `json:"occurrences"`
	EscalatesAfterSeconds int    `json:"escalatesAfterSeconds"`
	Runbook               string `json:"runbook"`
}

var incidentRunbooks = map[string]string{
	"backup_failed":          "Check free space and backup repository access; create and verify a fresh recovery point. Cloud success does not repair a local failure.",
	"backup_stale":           "Create and verify a fresh local recovery point; investigate the scheduler. Acknowledge only after assigning an owner; acknowledgement does not clear this cause.",
	"recovery_point_unknown": "Verify an existing backup or create a new point with snapshot-time evidence. Completion time alone does not establish RPO.",
	"data_space_low":         "Free approved non-clinical temporary files or extend the data volume. Never delete clinic.db, WAL, blobs or audit records manually.",
	"backup_space_low":       "Extend backup capacity or use supported retention. Do not remove referenced encrypted objects manually.",
	"cloud_backup_failed":    "Check the independently configured cloud provider, credentials and network, then verify delivery. Local clinic work remains independent.",
}

func readIncidents(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}) ([]operationalIncident, error) {
	var raw string
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='operations.incidents'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return []operationalIncident{}, nil
	}
	if err != nil {
		return nil, err
	}
	var result []operationalIncident
	if len(raw) > 64<<10 || json.Unmarshal([]byte(raw), &result) != nil || len(result) > len(incidentRunbooks) {
		return nil, core.E("operational_state_invalid", 503)
	}
	return result, nil
}
func (a *App) readOperationalIncidents(ctx context.Context) ([]operationalIncident, error) {
	return readIncidents(ctx, a.Engine.DB)
}
func saveIncidents(ctx context.Context, tx *sql.Tx, items []operationalIncident, stamp string) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO settings(key,value,updated_at) VALUES('operations.incidents',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1,updated_at=excluded.updated_at", core.JSON(items), stamp)
	return err
}

func (a *App) syncOperationalIncidents(ctx context.Context, signals map[string]bool) error {
	return a.Engine.WriteTransaction(ctx, func(tx *sql.Tx) error {
		items, err := readIncidents(ctx, tx)
		if err != nil {
			return err
		}
		stamp := core.Time(a.Engine.Now())
		changed := false
		for code, runbook := range incidentRunbooks {
			index := -1
			for i := range items {
				if items[i].Code == code {
					index = i
					break
				}
			}
			if signals[code] {
				if index < 0 {
					items = append(items, operationalIncident{Code: code, Severity: "critical", OwnerRole: "clinic-administrator", FirstSeen: stamp, Occurrences: 1, EscalatesAfterSeconds: 3600, Runbook: runbook})
					changed = true
				} else if items[index].ResolvedAt != "" {
					items[index].FirstSeen = stamp
					items[index].ResolvedAt = ""
					items[index].AcknowledgedAt = ""
					items[index].AcknowledgedBy = ""
					items[index].Occurrences++
					changed = true
				}
			} else if index >= 0 && items[index].ResolvedAt == "" {
				items[index].ResolvedAt = stamp
				changed = true
			}
		}
		if !changed {
			return nil
		}
		sort.Slice(items, func(i, j int) bool { return items[i].Code < items[j].Code })
		return saveIncidents(ctx, tx, items, stamp)
	})
}

func (a *App) operationalSignals() map[string]bool {
	status := a.Backup.Status()
	signals := map[string]bool{"backup_failed": status["error"] != "", "cloud_backup_failed": status["cloudError"] != ""}
	bound, _ := time.Parse(time.RFC3339Nano, fmtString(status["lastSnapshotNotBefore"]))
	signals["recovery_point_unknown"] = bound.IsZero()
	signals["backup_stale"] = !bound.IsZero() && a.Engine.Now().Sub(bound) > 30*time.Minute
	for _, volume := range platform.StorageVolumes(a.Config) {
		if volume.Status == "critical" || volume.Status == "warning" {
			signals[volume.Kind+"_space_low"] = true
		}
	}
	return signals
}
func fmtString(value any) string { result, _ := value.(string); return result }

func (a *App) startOperationalMonitor() {
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-a.lifetime.Done():
				return
			case <-ticker.C:
				if !a.updateWorkAllowed() {
					continue
				}
				ctx, cancel := context.WithTimeout(a.lifetime, 5*time.Second)
				err := a.syncOperationalIncidents(ctx, a.operationalSignals())
				cancel()
				if err != nil && a.lifetime.Err() == nil {
					slog.Warn("operational monitor unavailable", "code", "operational_monitor_failed")
				}
			}
		}
	}()
}

func (a *App) acknowledgeIncident(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Occurrences int `json:"occurrences"`
	}
	if err := core.Decode(r, &input); err != nil {
		core.Fail(w, r, err)
		return
	}
	code := r.PathValue("code")
	if _, ok := incidentRunbooks[code]; !ok {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	if input.Occurrences < 1 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	actor := core.ActorFrom(r.Context())
	ctx := core.WithPermissionResolver(r.Context(), func(*sql.Tx) (core.PermissionRequirements, error) {
		return core.PermissionRequirements{"settings.manage"}, nil
	})
	ctx = core.WithApplicationScopes(ctx, func(*sql.Tx) ([]string, error) { return []string{"system-health"}, nil })
	ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
		items, err := readIncidents(ctx, tx)
		if err != nil {
			return err
		}
		for _, item := range items {
			if item.Code == code {
				if item.Occurrences != input.Occurrences || item.ResolvedAt != "" {
					return core.E("conflict", 409)
				}
				return nil
			}
		}
		return core.E("not_found", 404)
	})
	result, err := a.Engine.Command(ctx, actor, core.Key(r), "operations.incident.ack", code, input, func(tx *sql.Tx) (any, error) {
		items, err := readIncidents(ctx, tx)
		if err != nil {
			return nil, err
		}
		for i := range items {
			if items[i].Code == code {
				if items[i].ResolvedAt != "" {
					return nil, core.E("conflict", 409)
				}
				items[i].AcknowledgedAt = core.Time(a.Engine.CommandTime(tx))
				items[i].AcknowledgedBy = actor.ID
				if items[i].AssigneeID == "" {
					items[i].AssigneeID = actor.ID
				}
				if err := saveIncidents(ctx, tx, items, items[i].AcknowledgedAt); err != nil {
					return nil, err
				}
				return items[i], nil
			}
		}
		return nil, core.E("not_found", 404)
	})
	core.Handle(w, r, result, err)
}
