package auth

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestPortalMessagesAndSecurityAreIndependentApplications(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	const initialSecurity = `{"guardianPortalEnabled":true,"sessionMinutes":480,"guardianSessionMinutes":240,"remoteStaffEnabled":false,"remoteGuardianEnabled":false}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('security',?,1,'now')`, initialSecurity); err != nil {
		t.Fatal(err)
	}

	loginWith := func(username, overrides string) authClient {
		wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "create-"+username, `{"portal":"staff","username":"`+username+`","name":"`+username+`","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":`+overrides+`}}`), 200)
		login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"`+username+`","password":"OriginalPassword123!"}`)
		wantStatus(t, login, 200)
		return responseClient(t, login)
	}

	pmEditor := loginWith("pmeditor", `{"portal-messages":3}`)
	read := f.request(pmEditor, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	settings := data(t, read)
	projected, ok := settings["security"].(map[string]any)
	if !ok || len(projected) != 0 {
		t.Fatalf("expected empty portal-messages partition without sibling leak, got %s", read.Body.String())
	}
	if versions := settings["_versions"].(map[string]any); versions["security"] != float64(1) {
		t.Fatalf("missing shared security version: %s", read.Body.String())
	}
	if strings.Contains(read.Body.String(), "guardianPortalEnabled") || strings.Contains(read.Body.String(), "sessionMinutes") || strings.Contains(read.Body.String(), "guardianSessionMinutes") {
		t.Fatalf("portal-messages read leaked sibling security fields: %s", read.Body.String())
	}

	firstPolicy := map[string]any{"mode": "readOnly", "photos": false, "files": true, "voice": false, "workingHoursOnly": true}
	savedPM := f.request(pmEditor, "PUT", "/api/v1/staff/settings/security", "pm-save-1", core.JSON(map[string]any{
		"version": 1,
		"value":   map[string]any{"guardianMessages": firstPolicy},
	}))
	wantStatus(t, savedPM, 200)
	if strings.Contains(savedPM.Body.String(), "guardianPortalEnabled") || strings.Contains(savedPM.Body.String(), "sessionMinutes") {
		t.Fatalf("portal-messages save response leaked sibling fields: %s", savedPM.Body.String())
	}

	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='security'`).Scan(&raw, &version); err != nil || version != 2 {
		t.Fatalf("unexpected security version=%d err=%v", version, err)
	}
	var stored map[string]any
	if err := json.Unmarshal([]byte(raw), &stored); err != nil {
		t.Fatal(err)
	}
	if stored["guardianPortalEnabled"] != true || stored["sessionMinutes"] != float64(480) || stored["guardianSessionMinutes"] != float64(240) || stored["remoteStaffEnabled"] != false || stored["remoteGuardianEnabled"] != false {
		t.Fatalf("portal-messages save clobbered sibling security fields: %s", raw)
	}
	if gm, ok := stored["guardianMessages"].(map[string]any); !ok || gm["mode"] != "readOnly" {
		t.Fatalf("guardianMessages not persisted: %s", raw)
	}

	readAfter := f.request(pmEditor, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, readAfter, 200)
	if !strings.Contains(readAfter.Body.String(), `"guardianMessages"`) || strings.Contains(readAfter.Body.String(), "guardianPortalEnabled") || strings.Contains(readAfter.Body.String(), "sessionMinutes") {
		t.Fatalf("portal-messages read leaked sibling fields after save: %s", readAfter.Body.String())
	}

	wantStatus(t, f.request(pmEditor, "PUT", "/api/v1/staff/settings/security", "pm-sibling-portal", core.JSON(map[string]any{
		"version": 2,
		"value":   map[string]any{"guardianPortalEnabled": false, "guardianMessages": firstPolicy},
	})), 403)
	wantStatus(t, f.request(pmEditor, "PUT", "/api/v1/staff/settings/security", "pm-sibling-session", core.JSON(map[string]any{
		"version": 2,
		"value":   map[string]any{"sessionMinutes": 120, "guardianMessages": firstPolicy},
	})), 403)

	secEditor := loginWith("seceditor", `{"security":3}`)
	secRead := f.request(secEditor, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, secRead, 200)
	if !strings.Contains(secRead.Body.String(), "guardianPortalEnabled") || strings.Contains(secRead.Body.String(), "guardianMessages") || strings.Contains(secRead.Body.String(), "readOnly") {
		t.Fatalf("security read leaked guardianMessages: %s", secRead.Body.String())
	}

	savedSec := f.request(secEditor, "PUT", "/api/v1/staff/settings/security", "sec-save-1", core.JSON(map[string]any{
		"version": 2,
		"value": map[string]any{
			"guardianPortalEnabled":  false,
			"sessionMinutes":         480,
			"guardianSessionMinutes": 240,
			"remoteStaffEnabled":     false,
			"remoteGuardianEnabled":  false,
		},
	}))
	wantStatus(t, savedSec, 200)
	if strings.Contains(savedSec.Body.String(), "guardianMessages") || strings.Contains(savedSec.Body.String(), "readOnly") {
		t.Fatalf("security save response leaked guardianMessages: %s", savedSec.Body.String())
	}
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='security'`).Scan(&raw, &version); err != nil || version != 3 {
		t.Fatalf("unexpected security version after security save=%d err=%v", version, err)
	}
	stored = map[string]any{}
	if err := json.Unmarshal([]byte(raw), &stored); err != nil {
		t.Fatal(err)
	}
	if stored["guardianPortalEnabled"] != false {
		t.Fatalf("security update did not persist: %s", raw)
	}
	if gm, ok := stored["guardianMessages"].(map[string]any); !ok || gm["mode"] != "readOnly" {
		t.Fatalf("security save clobbered guardianMessages: %s", raw)
	}

	wantStatus(t, f.request(secEditor, "PUT", "/api/v1/staff/settings/security", "sec-sibling-gm", core.JSON(map[string]any{
		"version": 3,
		"value": map[string]any{
			"guardianPortalEnabled": false,
			"guardianMessages":      map[string]any{"mode": "disabled", "photos": true, "files": true, "voice": true, "workingHoursOnly": false},
		},
	})), 403)
}

func TestPortalMessagesCreateOnlyCanCreatePartitionOnceThenCannotEdit(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('security','{"guardianPortalEnabled":true,"sessionMinutes":480,"guardianSessionMinutes":240}',1,'now')`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "pm-creator", `{"portal":"staff","username":"pmcreator","name":"PM Creator","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"portal-messages":2}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"pmcreator","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	pmCreator := responseClient(t, login)

	wantStatus(t, f.request(pmCreator, "PUT", "/api/v1/staff/settings/security", "pm-first-create", core.JSON(map[string]any{
		"version": 1,
		"value": map[string]any{
			"guardianMessages": map[string]any{"mode": "enabled", "photos": true, "files": false, "voice": true, "workingHoursOnly": false},
		},
	})), 200)

	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='security'`).Scan(&raw, &version); err != nil || version != 2 {
		t.Fatalf("unexpected version=%d err=%v", version, err)
	}
	if !strings.Contains(raw, `"guardianPortalEnabled":true`) || !strings.Contains(raw, `"guardianMessages"`) {
		t.Fatalf("unexpected stored security setting after create: %s", raw)
	}

	wantStatus(t, f.request(pmCreator, "PUT", "/api/v1/staff/settings/security", "pm-second-edit", core.JSON(map[string]any{
		"version": 2,
		"value": map[string]any{
			"guardianMessages": map[string]any{"mode": "disabled", "photos": true, "files": false, "voice": true, "workingHoursOnly": false},
		},
	})), 403)
}
