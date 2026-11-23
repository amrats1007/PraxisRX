package core_test

import (
	"database/sql"
	"errors"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func certificateActor(t *testing.T, db *sql.DB, levels map[string]int, permissions ...string) core.Actor {
	t.Helper()
	a := applicationActor(t, db, permissions...)
	if levels != nil {
		if _, err := db.Exec(`INSERT INTO account_application_access(user_id,role_id,version) VALUES(?,NULL,1)`, a.ID); err != nil {
			t.Fatal(err)
		}
		for id, level := range levels {
			if _, err := db.Exec(`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES(?,?,?)`, a.ID, id, level); err != nil {
				t.Fatal(err)
			}
		}
		if err := core.ApplyApplicationAccess(t.Context(), db, &a); err != nil {
			t.Fatal(err)
		}
	}
	return a
}

func requireCertificateError(t *testing.T, err error, code string) {
	t.Helper()
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != code {
		t.Fatalf("got %v, want %s", err, code)
	}
}

func TestCertificateRenewalRequiresExactSettingsManage(t *testing.T) {
	for _, test := range []struct {
		name        string
		permissions []string
		allowed     bool
	}{
		{"none", nil, false},
		{"read", []string{"settings.read"}, false},
		{"create", []string{"settings.create"}, false},
		{"delete", []string{"settings.delete"}, false},
		{"edit", []string{"settings.manage"}, true},
		{"administrator", []string{"*"}, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			e, db := engine(t)
			a := certificateActor(t, db, nil, test.permissions...)
			called := false
			_, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", map[string]any{"expectedRevision": "old"}, func(*sql.Tx) (any, error) {
				called = true
				return "renewed", nil
			})
			if test.allowed {
				if err != nil || !called {
					t.Fatalf("authorized renewal err=%v called=%v", err, called)
				}
			} else {
				requireCertificateError(t, err, "forbidden")
				if called {
					t.Fatal("unauthorized renewal mutated certificate")
				}
			}
		})
	}
}

func TestCertificateRenewalRequiresStaffActor(t *testing.T) {
	for _, portal := range []string{"guardian", "system"} {
		t.Run(portal, func(t *testing.T) {
			e, _ := engine(t)
			a := core.Actor{ID: "non-staff", Portal: portal, Permissions: []string{"*"}}
			_, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", nil, func(*sql.Tx) (any, error) {
				t.Fatal("non-staff actor renewed certificate")
				return nil, nil
			})
			requireCertificateError(t, err, "forbidden")
		})
	}
}

func TestCertificateRenewalReplayRequiresStaffActor(t *testing.T) {
	e, db := engine(t)
	a := certificateActor(t, db, nil, "*")
	calls := 0
	mutate := func(*sql.Tx) (any, error) { calls++; return true, nil }
	if _, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", nil, mutate); err != nil {
		t.Fatal(err)
	}
	a.Portal = "guardian"
	_, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", nil, mutate)
	requireCertificateError(t, err, "forbidden")
	if calls != 1 {
		t.Fatalf("non-staff replay mutated certificate: calls=%d", calls)
	}
}

func TestCertificateRenewalManagedHealthLevelDoesNotUseSiblingEdit(t *testing.T) {
	for _, level := range []int{0, 1, 2, 3, 5} {
		t.Run(core.JSON(level), func(t *testing.T) {
			e, db := engine(t)
			a := certificateActor(t, db, map[string]int{"system-health": level, "clinic": 3}, "*")
			called := false
			_, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", nil, func(*sql.Tx) (any, error) {
				called = true
				return true, nil
			})
			if level >= 3 {
				if err != nil || !called {
					t.Fatalf("health edit level denied err=%v called=%v", err, called)
				}
			} else {
				requireCertificateError(t, err, "forbidden")
				if called {
					t.Fatal("sibling settings.manage authorized certificate renewal")
				}
			}
		})
	}
}

func TestCertificateRenewalHealthProjectionDoesNotGrantCollectionWrites(t *testing.T) {
	_, db := engine(t)
	a := certificateActor(t, db, map[string]int{"system-health": 3}, "*")
	if !a.Can("settings.read") || !a.Can("settings.manage") || a.Can("settings.create") || a.Can("settings.delete") {
		t.Fatalf("health projection granted unrelated operations: %+v", a.Permissions)
	}
}

func TestCertificateRenewalRechecksCurrentActorBeforeFreshAndCachedMutation(t *testing.T) {
	for _, test := range []struct {
		name   string
		levels map[string]int
		revoke string
	}{
		{"legacy grant", nil, `UPDATE users SET permissions='["settings.read"]' WHERE id=?`},
		{"inactive", nil, `UPDATE users SET active=0 WHERE id=?`},
		{"restricted", nil, `UPDATE users SET must_change=1 WHERE id=?`},
		{"managed grant", map[string]int{"system-health": 3, "clinic": 3}, `UPDATE account_application_overrides SET level=1 WHERE user_id=? AND application_id='system-health'`},
	} {
		t.Run(test.name, func(t *testing.T) {
			e, db := engine(t)
			a := certificateActor(t, db, test.levels, "settings.manage")
			calls := 0
			mutate := func(*sql.Tx) (any, error) { calls++; return map[string]any{"revision": "new"}, nil }
			result, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", nil, mutate)
			if err != nil {
				t.Fatal(err)
			}
			replayed, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", nil, mutate)
			if err != nil || !reflect.DeepEqual(result, replayed) || calls != 1 {
				t.Fatalf("renewal was not replayed exactly once: result=%v replayed=%v calls=%d err=%v", result, replayed, calls, err)
			}
			if _, err = db.Exec(test.revoke, a.ID); err != nil {
				t.Fatal(err)
			}
			for _, key := range []string{"renew", "new-renew"} {
				_, err = e.Command(t.Context(), a, key, "certificate.renew", "server", nil, mutate)
				requireCertificateError(t, err, "forbidden")
			}
			if calls != 1 {
				t.Fatalf("revoked actor renewed certificate: calls=%d", calls)
			}
		})
	}
}

func TestCertificateRenewalDoesNotBroadenRequestSnapshot(t *testing.T) {
	e, db := engine(t)
	a := certificateActor(t, db, map[string]int{"system-health": 1, "clinic": 3}, "*")
	if _, err := db.Exec(`UPDATE account_application_overrides SET level=3 WHERE user_id=? AND application_id='system-health'`, a.ID); err != nil {
		t.Fatal(err)
	}
	_, err := e.Command(t.Context(), a, "renew", "certificate.renew", "server", nil, func(*sql.Tx) (any, error) {
		t.Fatal("in-flight viewer acquired certificate renewal authority")
		return nil, nil
	})
	requireCertificateError(t, err, "forbidden")
}
