package core_test

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRetiredTaskActionsCannotExecuteOrReplay(t *testing.T) {
	e, db := engine(t)
	for _, action := range []string{"task.book", "task.complete", "task.future"} {
		for _, replay := range []bool{false, true} {
			t.Run(action+core.JSON(replay), func(t *testing.T) {
				key := action + core.JSON(replay)
				if replay {
					// Historical receipts survive retirement, including their response.
					digest := sha256.Sum256([]byte("null"))
					if _, err := db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('actor',?,?, 'old-task',?,'{"id":"old-task"}','old')`, key, action, hex.EncodeToString(digest[:])); err != nil {
						t.Fatal(err)
					}
					for _, statement := range []string{`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('actor',?,'[]')`, `INSERT INTO command_applications(actor_id,command_key,applications) VALUES('actor',?,'[]')`} {
						if _, err := db.Exec(statement, key); err != nil {
							t.Fatal(err)
						}
					}
				}
				_, err := e.Command(context.Background(), core.Actor{ID: "actor", Permissions: []string{"*"}}, key, action, "old-task", nil, func(*sql.Tx) (any, error) {
					t.Fatal("retired task action executed")
					return nil, nil
				})
				var typed *core.Error
				if !errors.As(err, &typed) || typed.Code != "not_found" || typed.Status != 404 {
					t.Fatalf("retired action returned %v", err)
				}
			})
		}
	}
}

func TestApplicationAndPermissionCatalogsExcludeTasks(t *testing.T) {
	for _, app := range core.Applications() {
		if app.ID == "tasks" || app.ID == "task-rules" {
			t.Errorf("retired application remains: %s", app.ID)
		}
	}
	for _, permission := range append(core.ApplicationPermissions(), core.ReadPermissions...) {
		if strings.HasPrefix(permission, "tasks.") || strings.Contains(permission, "applications.tasks.") || strings.Contains(permission, "applications.task-rules.") {
			t.Errorf("retired permission remains: %s", permission)
		}
	}
}
