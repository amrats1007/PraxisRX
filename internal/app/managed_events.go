package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Managed accounts receive collection refreshes for their applications. An
// outbox's original source ID never turns a shared route grant into a read.
func (a *App) managedApplicationEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, error) {
	return a.managedApplicationEventWithApplications(ctx, user, actor, event, nil)
}

func (a *App) managedApplicationEventWithApplications(ctx context.Context, user core.Actor, actor string, event Event, saved *sql.NullString) (Event, bool, error) {
	var applications []string
	if saved != nil {
		if saved.Valid {
			if err := json.Unmarshal([]byte(saved.String), &applications); err != nil {
				return event, false, err
			}
		}
	} else if a.Engine != nil {
		var raw string
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT ca.applications FROM command_applications ca JOIN commands c ON c.actor_id=ca.actor_id AND c.command_key=ca.command_key WHERE c.actor_id=? AND c.action=? AND c.resource=? AND c.created_at=? LIMIT 1`, actor, event.Action, event.Resource, event.CreatedAt).Scan(&raw)
		if err == nil {
			if err = json.Unmarshal([]byte(raw), &applications); err != nil {
				return event, false, err
			}
		} else if !errors.Is(err, sql.ErrNoRows) {
			return event, false, err
		}
	}
	if len(applications) == 0 {
		if event.Action == "settings.update" {
			switch event.Resource {
			case "schedule":
				applications = []string{"hours", "visit-types", "booking-capacity"}
			case "security":
				applications = []string{"security", "portal-messages"}
			case "clinicalMasterData":
				applications = []string{"medications", "diagnoses", "investigations", "examination", "clinical-tabs", "medical-history", "vaccinations", "treatment-plans"}
			default:
				applications = core.SettingsApplications(event.Resource, nil, map[string]any{"__owner_probe": true})
			}
		} else if strings.HasPrefix(event.Action, "access_role.") {
			applications = []string{"roles"}
		} else if event.Action == "registration.sources.changed" {
			applications = []string{"registration-sources", "visits", "appointments"}
		} else {
			var err error
			applications, err = core.CommandApplications(ctx, nil, user, event.Action, event.Resource, nil)
			if err != nil {
				return event, false, err
			}
		}
	}
	for _, id := range applications {
		if core.ApplicationLevel(user, id) >= 1 {
			event.Resource = "application:" + id
			return event, true, nil
		}
	}
	return event, false, nil
}
