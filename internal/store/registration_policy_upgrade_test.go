package store

import (
	"github.com/misktech/praxisrx/internal/core"
	"path/filepath"
	"testing"
)

func TestRegistrationPolicySplitPreservesValuesAndIndependentUpdates(t *testing.T) {
	path := filepath.Join(t.TempDir(), "policy.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	legacy := `{"sources":[{"id":"staff","nameAr":"استقبال","nameEn":"Reception","enabled":true}],"defaultRegistration":"staff","defaultBooking":"staff","policy":{"allowBookingWithUpcoming":true,"blockBookingWithOpenVisit":false,"maxAdvanceDays":45}}`
	if _, err = db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('registrationSources',?,7,'before')`, legacy); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`DELETE FROM data_migrations WHERE key='registration-policy-split-v1'`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO application_access VALUES('registration-sources',1,3,'admin','before')`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO access_roles(id,name_ar,name_en,version) VALUES('source-role','المصادر','Sources',1)`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO access_role_grants VALUES('source-role','registration-sources',3)`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO data_locks VALUES('registration-sources','setting-item','registrationSources','policy/disableBooking',1,2,'admin','before')`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { db.Close() }()
	var raw string
	var version int
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='registrationPolicy'`).Scan(&raw, &version); err != nil {
		t.Fatal("policy was not migrated", err)
	}
	value := core.DecodeJSON([]byte(raw)).(map[string]any)
	if value["allowBookingWithUpcoming"] != true || value["blockBookingWithOpenVisit"] != false || value["maxAdvanceDays"] != float64(45) {
		t.Fatal(value)
	}
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='registrationSources'`).Scan(&raw, &version); err != nil {
		t.Fatal(err)
	}
	source := core.DecodeJSON([]byte(raw)).(map[string]any)
	if _, ok := source["policy"]; ok || version != 8 || source["defaultBooking"] != "staff" {
		t.Fatal(source, version)
	}
	var closed, level int
	if err = db.QueryRow(`SELECT closed FROM application_access WHERE application_id='registration-policy'`).Scan(&closed); err != nil || closed != 1 {
		t.Fatal("closure not preserved", closed, err)
	}
	if err = db.QueryRow(`SELECT level FROM access_role_grants WHERE role_id='source-role' AND application_id='registration-policy'`).Scan(&level); err != nil || level != 3 {
		t.Fatal("role not preserved", level, err)
	}
	if err = db.QueryRow(`SELECT closed FROM data_locks WHERE application_id='registration-policy' AND resource_id='registrationPolicy' AND item_key='disableBooking'`).Scan(&closed); err != nil || closed != 1 {
		t.Fatal("policy field closure lost", closed, err)
	}
	if _, err = db.Exec(`UPDATE settings SET value='{"maxAdvanceDays":90}',version=2 WHERE key='registrationPolicy'`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`DELETE FROM access_role_grants WHERE role_id='source-role' AND application_id='registration-policy'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='registrationPolicy'`).Scan(&raw, &version); err != nil || raw != `{"maxAdvanceDays":90}` || version != 2 {
		t.Fatal("policy changed on reopen", raw, version, err)
	}
	if err = db.QueryRow(`SELECT COUNT(*) FROM access_role_grants WHERE role_id='source-role' AND application_id='registration-policy'`).Scan(&level); err != nil || level != 0 {
		t.Fatal("revocation undone", level, err)
	}
}

func TestRegistrationPolicySplitPreservesExistingStandaloneValue(t *testing.T) {
	path := filepath.Join(t.TempDir(), "already-split.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`DELETE FROM data_migrations WHERE key='registration-policy-split-v1'`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('registrationPolicy','{"maxAdvanceDays":90}',9,'newer')`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('registrationSources','{"sources":[],"policy":{"maxAdvanceDays":45}}',4,'older')`,
	} {
		if _, err = db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var raw string
	var version int
	if err = db.QueryRow(`SELECT value,version FROM settings WHERE key='registrationPolicy'`).Scan(&raw, &version); err != nil || raw != `{"maxAdvanceDays":90}` || version != 9 {
		t.Fatal(raw, version, err)
	}
}

func TestRegistrationPolicySplitPreservesConfiguredSystemRoles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "configured-roles.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`DELETE FROM data_migrations WHERE key='registration-policy-split-v1'`,
		`INSERT INTO system_roles(id,version) VALUES('assistant',3) ON CONFLICT(id) DO UPDATE SET version=3`,
		`INSERT OR IGNORE INTO system_role_customizations VALUES('assistant')`,
		`INSERT OR REPLACE INTO system_role_grants VALUES('assistant','registration-sources',3)`,
		`INSERT INTO system_roles(id,version) VALUES('doctor',8) ON CONFLICT(id) DO UPDATE SET version=8`,
		`INSERT OR IGNORE INTO system_role_customizations VALUES('doctor')`,
		`INSERT OR REPLACE INTO system_role_grants VALUES('doctor','registration-sources',3)`,
		`INSERT OR REPLACE INTO system_role_grants VALUES('doctor','registration-policy',0)`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES('custom-clerk','assistant','موظف','Clerk',4)`,
		`INSERT INTO custom_system_role_grants VALUES('custom-clerk','registration-sources',3)`,
	} {
		if _, err = db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { db.Close() }()
	for _, id := range []string{"assistant", "custom-clerk"} {
		role, err := core.ReadSystemRole(t.Context(), db, id)
		if err != nil || role.Levels["registration-policy"] != 3 {
			t.Fatal("role lost policy access", id, role.Levels, err)
		}
	}
	role, err := core.ReadSystemRole(t.Context(), db, "doctor")
	if err != nil || role.Levels["registration-policy"] != 0 || role.Version != 8 {
		t.Fatal("explicit independent denial changed", role, err)
	}
	for id, expected := range map[string]int64{"assistant": 4, "custom-clerk": 5} {
		role, err := core.ReadSystemRole(t.Context(), db, id)
		if err != nil || role.Version != expected {
			t.Fatal("role version not advanced", id, role.Version, err)
		}
	}
	if _, err = db.Exec(`UPDATE custom_system_role_grants SET level=0 WHERE role_id='custom-clerk' AND application_id='registration-policy'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	role, err = core.ReadSystemRole(t.Context(), db, "custom-clerk")
	if err != nil || role.Levels["registration-policy"] != 0 || role.Version != 5 {
		t.Fatal("independent role revocation changed on reopen", role, err)
	}
}
