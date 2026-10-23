package core_test

import (
	"database/sql"
	"fmt"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestHolidaySettingsApplicationsBelongOnlyToHours(t *testing.T) {
	for _, tc := range []struct {
		name, before, after string
		want                []string
	}{
		{"add", `{"visitTypes":[],"dailyLimits":[],"portalLimits":{}}`, `{"visitTypes":[],"dailyLimits":[],"portalLimits":{},"holidayCalendar":{"defaults":{"attendance":false},"entries":[]}}`, []string{"hours"}},
		{"change rule", `{"holidayCalendar":{"defaults":{"attendance":false}}}`, `{"holidayCalendar":{"defaults":{"attendance":true}}}`, []string{"hours"}},
		{"remove", `{"holidayCalendar":{"entries":[]},"visitTypes":[]}`, `{"visitTypes":[]}`, []string{"hours"}},
		{"remove with null", `{"holidayCalendar":{"entries":[]},"visitTypes":[]}`, `{"holidayCalendar":null,"visitTypes":[]}`, []string{"hours"}},
		{"same", `{"holidayCalendar":{"entries":[]},"visitTypes":[]}`, `{"holidayCalendar":{"entries":[]},"visitTypes":[]}`, nil},
		{"catalog only", `{"holidayCalendar":{"entries":[]},"visitTypes":[]}`, `{"holidayCalendar":{"entries":[]},"visitTypes":[{"id":"exam"}]}`, []string{"visit-types"}},
		{"capacity only", `{"holidayCalendar":{"entries":[]},"dailyLimits":[]}`, `{"holidayCalendar":{"entries":[]},"dailyLimits":[{"day":5}]}`, []string{"daily-capacity"}},
		{"portal capacity only", `{"holidayCalendar":{"entries":[]},"portalLimits":{}}`, `{"holidayCalendar":{"entries":[]},"portalLimits":{"daily":5}}`, []string{"portal-capacity"}},
		{"mixed", `{"holidayCalendar":{"entries":[]},"visitTypes":[]}`, `{"holidayCalendar":{"entries":[{"id":"new"}]},"visitTypes":[{"id":"exam"}]}`, []string{"hours", "visit-types"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := core.SettingsApplications("schedule", core.DecodeJSON([]byte(tc.before)), core.DecodeJSON([]byte(tc.after)))
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("holiday scopes=%v, want %v", got, tc.want)
			}
		})
	}
}

func TestHolidaySettingsScopedCommandRequiresItsActualHoursOperation(t *testing.T) {
	for _, tc := range []struct {
		name, before, after, permission string
		minimum                         int
	}{
		{"create", `{"visitTypes":[],"holidayCalendar":{"defaults":{"attendance":false},"entries":[]}}`, `{"visitTypes":[],"holidayCalendar":{"defaults":{"attendance":false},"entries":[{"id":"new","name":"New holiday"}]}}`, "settings.create", 2},
		{"edit", `{"visitTypes":[],"holidayCalendar":{"defaults":{"attendance":false},"entries":[]}}`, `{"visitTypes":[],"holidayCalendar":{"defaults":{"attendance":true},"entries":[]}}`, "settings.manage", 3},
		{"delete", `{"visitTypes":[],"holidayCalendar":{"entries":[{"id":"old","name":"Removed holiday"}]}}`, `{"visitTypes":[],"holidayCalendar":{"entries":[]}}`, "settings.delete", 5},
	} {
		for _, level := range []int{tc.minimum - 1, tc.minimum} {
			t.Run(fmt.Sprintf("%s/level%d", tc.name, level), func(t *testing.T) {
				e, db := engine(t)
				if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('holiday-editor','staff','holiday-editor','Holiday editor','hash','[]','now'); INSERT INTO account_application_access(user_id,role_id,version) VALUES('holiday-editor',NULL,1)`); err != nil {
					t.Fatal(err)
				}
				if _, err := db.Exec(`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('holiday-editor','hours',?)`, level); err != nil {
					t.Fatal(err)
				}
				if _, err := db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('schedule',?,11,'now')`, tc.before); err != nil {
					t.Fatal(err)
				}
				for _, sibling := range []string{"visit-types", "daily-capacity", "portal-capacity"} {
					if _, err := db.Exec(`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('holiday-editor',?,5)`, sibling); err != nil {
						t.Fatal(err)
					}
					if _, err := db.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES(?,1,1,'legacy','now')`, sibling); err != nil {
						t.Fatal(err)
					}
				}
				actor := core.Actor{ID: "holiday-editor", Portal: "staff"}
				if err := core.ApplyApplicationAccess(t.Context(), db, &actor); err != nil {
					t.Fatal(err)
				}
				ctx := core.WithPermissionResolver(t.Context(), func(*sql.Tx) (core.PermissionRequirements, error) {
					return core.PermissionRequirements{tc.permission}, nil
				})
				called := false
				_, err := e.Command(ctx, actor, "holiday-operation", "settings.update", "schedule", map[string]any{"value": core.DecodeJSON([]byte(tc.after))}, func(tx *sql.Tx) (any, error) {
					called = true
					_, saveErr := tx.Exec(`UPDATE settings SET value=?,version=12 WHERE key='schedule'`, tc.after)
					return true, saveErr
				})
				var raw string
				var version int
				if readErr := db.QueryRow(`SELECT value,version FROM settings WHERE key='schedule'`).Scan(&raw, &version); readErr != nil {
					t.Fatal(readErr)
				}
				if level < tc.minimum {
					if err == nil || called || version != 11 || raw != tc.before {
						t.Fatalf("insufficient hours operation admitted: err=%v called=%v version=%d raw=%s", err, called, version, raw)
					}
				} else if err != nil || !called || version != 12 || raw != tc.after {
					t.Fatalf("hours operation coupled to closed/denied siblings: err=%v called=%v version=%d raw=%s", err, called, version, raw)
				}
			})
		}
	}
}
