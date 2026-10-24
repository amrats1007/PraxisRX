package auth

import (
	"testing"
)

func TestManagedMeasurementDefaultsDoNotHideExistingInvalidSetting(t *testing.T) {
	for _, raw := range []string{"null", "{"} {
		t.Run(raw, func(t *testing.T) {
			f := fixture(t)
			owner := f.actor("default-owner", "staff", []string{"*"})
			wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "create-editor", `{"portal":"staff","username":"measurement-editor","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"vitals":3}}}`), 200)
			login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"measurement-editor","password":"OriginalPassword123!"}`)
			wantStatus(t, login, 200)
			client := responseClient(t, login)
			if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,7,'retained')`, raw); err != nil {
				t.Fatal(err)
			}
			read := f.request(client, "GET", "/api/v1/staff/settings", "", "")
			wantStatus(t, read, 200)
			settings := data(t, read)
			if _, projected := settings["vitals"]; projected {
				t.Fatal("invalid stored definition was replaced by unsaved defaults", settings)
			}
			var stored string
			var version int
			if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='vitals'`).Scan(&stored, &version); err != nil || stored != raw || version != 7 {
				t.Fatal("read rewrote existing configuration", stored, version, err)
			}
		})
	}
}
