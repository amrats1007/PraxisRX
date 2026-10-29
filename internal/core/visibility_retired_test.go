package core_test

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRetiredVisibilityCommandsCannotExecuteOrReplay(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('actor','staff','actor','Actor','hash','["*"]','now')`); err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"record.restrict", "test.restrict"} {
		for _, replay := range []bool{false, true} {
			t.Run(action+core.JSON(replay), func(t *testing.T) {
				key := action + core.JSON(replay)
				if replay {
					digest := sha256.Sum256([]byte("null"))
					if _, err := db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('actor',?,?,'private',?,'{"restricted":true}','old')`, key, action, hex.EncodeToString(digest[:])); err != nil {
						t.Fatal(err)
					}
					// Even a historical receipt with cached authorization is retired.
					if _, err := db.Exec(`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('actor',?,'[]')`, key); err != nil {
						t.Fatal(err)
					}
				}
				_, err := e.Command(context.Background(), core.Actor{ID: "actor", Portal: "staff", Permissions: []string{"*", "clinical.restrict"}}, key, action, "private", nil, func(*sql.Tx) (any, error) {
					t.Fatal("retired visibility action executed")
					return nil, nil
				})
				var typed *core.Error
				if !errors.As(err, &typed) || typed.Code != "clinical_visibility_retired" || typed.Status != 410 {
					t.Fatalf("retired visibility action returned %v", err)
				}
				if replay {
					var stored string
					if err := db.QueryRow(`SELECT response FROM commands WHERE actor_id='actor' AND command_key=?`, key).Scan(&stored); err != nil || stored != `{"restricted":true}` {
						t.Fatalf("historical receipt changed: %s err=%v", stored, err)
					}
				}
			})
		}
	}
}

func TestManagedClinicalAccessDoesNotGrantRetiredVisibilityPermission(t *testing.T) {
	_, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["clinical.restrict"]','now'); INSERT INTO account_application_access(user_id,role_id,version) VALUES('staff',NULL,1); INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('staff','clinical',5)`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"clinical.restrict"}}
	if err := core.ApplyApplicationAccess(context.Background(), db, &a); err != nil {
		t.Fatal(err)
	}
	if a.Can("clinical.restrict") || !a.Can("clinical.write") {
		t.Fatalf("wrong active clinical grants: %+v", a.Permissions)
	}
}
