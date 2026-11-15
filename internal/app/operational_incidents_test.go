package app

import (
	"testing"
	"time"
)

func TestIncidentAcknowledgementCannotReplayIntoLaterOccurrence(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "incident-generation-admin", "staff", []string{"settings.manage"})
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{"backup_failed": true}); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, admin, "POST", "/api/v1/staff/health/incidents/backup_failed/ack", "original-ack", `{"occurrences":1}`), 200)
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{}); err != nil {
		t.Fatal(err)
	}
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{"backup_failed": true}); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, admin, "POST", "/api/v1/staff/health/incidents/backup_failed/ack", "original-ack", `{"occurrences":1}`), 409)
}

func TestOperationalIncidentAcknowledgementDoesNotResolveCause(t *testing.T) {
	a := testApp(t)
	now := time.Date(2026, 11, 14, 12, 0, 0, 0, time.UTC)
	a.Engine.Now = func() time.Time { return now }
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{"backup_failed": true}); err != nil {
		t.Fatal(err)
	}
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{"backup_failed": true}); err != nil {
		t.Fatal(err)
	}
	items, err := a.readOperationalIncidents(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].Occurrences != 1 || items[0].ResolvedAt != "" {
		t.Fatalf("duplicated incident: %+v", items)
	}
	admin := fileActor(t, a, "incident-admin", "staff", []string{"settings.manage"})
	out := fileJSON(t, a, admin, "POST", "/api/v1/staff/health/incidents/backup_failed/ack", "ack-1", `{"occurrences":1}`)
	fileStatus(t, out, 200)
	items, err = a.readOperationalIncidents(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if items[0].AcknowledgedBy != "incident-admin" || items[0].AssigneeID != "incident-admin" || items[0].ResolvedAt != "" {
		t.Fatal("acknowledgement erased cause/owner")
	}
	now = now.Add(time.Hour)
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{}); err != nil {
		t.Fatal(err)
	}
	if err := a.syncOperationalIncidents(t.Context(), map[string]bool{"backup_failed": true}); err != nil {
		t.Fatal(err)
	}
	items, err = a.readOperationalIncidents(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if items[0].Occurrences != 2 || items[0].AcknowledgedBy != "" || items[0].ResolvedAt != "" {
		t.Fatal("recurrent cause inherited old acknowledgement")
	}
	var count int
	if err := a.Engine.DB.QueryRow("SELECT count(*) FROM audit WHERE action='operations.incident.ack'").Scan(&count); err != nil || count != 1 {
		t.Fatalf("missing ack audit: %d %v", count, err)
	}
}
