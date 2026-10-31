package core_test

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRetiredBusinessCannotReplaySavedActivePermissionReceipts(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('actor','staff','actor','Staff','hash','["*"]','old')`); err != nil {
		t.Fatal(err)
	}
	actor := core.Actor{ID: "actor", Portal: "staff", Permissions: []string{"*"}}
	for _, action := range []string{"transfer.report", "stock.product.create", "vaccine.administer"} {
		digest := sha256.Sum256([]byte(core.JSON(nil)))
		if _, err := db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('actor',?,?,'archive',?,'{"id":"archived"}','old')`, action, action, hex.EncodeToString(digest[:])); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('actor',?,'["payments.create"]')`, action); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO command_applications(actor_id,command_key,applications) VALUES('actor',?,'["payments"]')`, action); err != nil {
			t.Fatal(err)
		}
		_, err := e.Command(t.Context(), actor, action, action, "archive", nil, func(*sql.Tx) (any, error) { t.Fatal("retired callback executed"); return nil, nil })
		var domain *core.Error
		if !errors.As(err, &domain) || domain.Status != 404 {
			t.Fatalf("retired cached action %s replayed: %v", action, err)
		}
	}
}
