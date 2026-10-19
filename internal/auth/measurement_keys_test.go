package auth

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestMeasurementKeysGeneratedByServerAndStableOnReplay(t *testing.T) {
	f := fixture(t)
	actor := f.actor("measurement-admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	previous := `{"fields":[{"key":"chiefComplaint","required":true},{"key":"height","nameAr":"الطول","nameEn":"Height","unit":"cm","defaultPosture":"standing"}]}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,1,?)`, previous, core.Now()); err != nil {
		t.Fatal(err)
	}
	body := `{"version":1,"value":{"fields":[{"key":"chiefComplaint","required":true},{"key":"height","nameAr":"الطول","nameEn":"Height","unit":"cm","defaultPosture":"standing","linkedFields":[{"key":"","nameAr":"المصدر","nameEn":"Source","type":"text","required":false}]},{"key":"","nameAr":"ملاحظة","nameEn":"Note","type":"text","required":false}]}}`
	first := f.request(actor, "PUT", "/api/v1/staff/settings/vitals", "measurement-keys", body)
	wantStatus(t, first, 200)
	fields := data(t, first)["value"].(map[string]any)["fields"].([]any)
	key := fields[2].(map[string]any)["key"].(string)
	linkKey := fields[1].(map[string]any)["linkedFields"].([]any)[0].(map[string]any)["key"].(string)
	if key == "" || linkKey == "" || key == linkKey {
		t.Fatal(fields)
	}
	replay := f.request(actor, "PUT", "/api/v1/staff/settings/vitals", "measurement-keys", body)
	wantStatus(t, replay, 200)
	if core.JSON(data(t, replay)) != core.JSON(data(t, first)) {
		t.Fatal("replay assigned different identities")
	}
	var version int
	if err := f.db.QueryRow(`SELECT version FROM settings WHERE key='vitals'`).Scan(&version); err != nil || version != 2 {
		t.Fatal(version, err)
	}
	forged := `{"version":2,"value":{"fields":[{"key":"chiefComplaint","required":true},{"key":"userChosen","nameAr":"ملاحظة","nameEn":"Note","type":"text"}]}}`
	wantStatus(t, f.request(actor, "PUT", "/api/v1/staff/settings/vitals", "forged-measurement-key", forged), 400)
}
