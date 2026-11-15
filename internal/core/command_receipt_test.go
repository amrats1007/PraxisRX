package core_test

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func receiptFixture(t *testing.T) (*core.Engine, *sql.DB, core.Actor, context.Context) {
	t.Helper()
	e, db := engine(t)
	actor := applicationActor(t, db, "patients.create", "patients.read")
	ctx := core.WithPermissionResolver(t.Context(), func(*sql.Tx) (core.PermissionRequirements, error) {
		return core.PermissionRequirements{"patients.create"}, nil
	})
	ctx = core.WithApplicationScopes(ctx, func(*sql.Tx) ([]string, error) { return []string{"patients"}, nil })
	_, err := e.Command(ctx, actor, "lost-reply", "patient.create", "receipt-patient", map[string]string{"name": "SYNTHETIC PRIVATE PATIENT"}, func(tx *sql.Tx) (any, error) {
		if _, err := tx.Exec(`INSERT INTO patients(id,name,created_at) VALUES('receipt-patient','SYNTHETIC PRIVATE PATIENT',?)`, core.Now()); err != nil {
			return nil, err
		}
		if err := e.GuardDataMutation(ctx, tx, core.DataResource{ApplicationID: "patients", Type: "patient", ID: "receipt-patient"}); err != nil {
			return nil, err
		}
		return map[string]string{"name": "SYNTHETIC PRIVATE PATIENT", "secret": "NEVER RETURN THIS CACHED RESPONSE"}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return e, db, actor, ctx
}

func TestCommandReceiptConfirmsCommittedLostReplyWithoutDisclosingOrReplayingBody(t *testing.T) {
	e, db, actor, ctx := receiptFixture(t)
	receipt, err := e.ReadCommandReceipt(ctx, actor, "lost-reply")
	if err != nil {
		t.Fatal(err)
	}
	if receipt.Status != "committed" || receipt.Action != "patient.create" || receipt.Resource != "receipt-patient" || receipt.RecordedAt == "" {
		t.Fatalf("receipt=%+v", receipt)
	}
	encoded := core.JSON(receipt)
	for _, sensitive := range []string{"SYNTHETIC PRIVATE PATIENT", "NEVER RETURN", "response", "payload", "committedAt"} {
		if strings.Contains(encoded, sensitive) {
			t.Fatalf("receipt disclosed %s", sensitive)
		}
	}
	_, err = e.Command(ctx, actor, "lost-reply", "patient.create", "receipt-patient", map[string]string{"name": "SYNTHETIC PRIVATE PATIENT"}, func(*sql.Tx) (any, error) { t.Fatal("receipt lookup caused a second mutation"); return nil, nil })
	if err != nil {
		t.Fatal(err)
	}
	var count int
	if err = db.QueryRow(`SELECT COUNT(*) FROM commands WHERE actor_id=? AND command_key='lost-reply'`, actor.ID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("receipt rows=%d err=%v", count, err)
	}
}

func TestCommandReceiptMissingAndAnotherActorRemainUnresolved(t *testing.T) {
	e, db, actor, _ := receiptFixture(t)
	for _, entry := range []struct {
		actor core.Actor
		key   string
	}{{actor, "not-yet-committed"}, {applicationActor(t, db, "patients.create"), "lost-reply"}} {
		receipt, err := e.ReadCommandReceipt(t.Context(), entry.actor, entry.key)
		if err != nil {
			t.Fatal(err)
		}
		if core.JSON(receipt) != `{"status":"unresolved"}` {
			t.Fatalf("missing receipt disclosed outcome or ownership: %s", core.JSON(receipt))
		}
	}
	_, err := e.Command(t.Context(), actor, "not-yet-committed", "test.future", "", nil, func(*sql.Tx) (any, error) { return "saved later", nil })
	if err != nil {
		t.Fatal(err)
	}
	if receipt, err := e.ReadCommandReceipt(t.Context(), actor, "not-yet-committed"); err != nil || receipt.Status != "committed" {
		t.Fatalf("unresolved was treated as permanent failure: %+v %v", receipt, err)
	}
}

func TestCommandReceiptDisclosureFailsWhenAuditCannotPersist(t *testing.T) {
	e, db, actor, ctx := receiptFixture(t)
	if _, err := db.Exec("CREATE TRIGGER fail_receipt_audit BEFORE INSERT ON audit WHEN NEW.action='data.read' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END"); err != nil {
		t.Fatal(err)
	}
	if receipt, err := e.ReadCommandReceipt(ctx, actor, "lost-reply"); err == nil || receipt != nil {
		t.Fatal("receipt disclosed without durable audit")
	}
}

func TestCommandReceiptRechecksSessionAndBothActorAuthorities(t *testing.T) {
	for _, change := range []string{"session", "disabled", "restricted", "stored permission", "snapshot permission", "application level"} {
		t.Run(change, func(t *testing.T) {
			e, db, actor, ctx := receiptFixture(t)
			switch change {
			case "session":
				ctx = core.WithCommandAuthorization(ctx, func(*sql.Tx) error { return core.E("unauthorized", 401) })
			case "disabled":
				_, _ = db.Exec(`UPDATE users SET active=0 WHERE id=?`, actor.ID)
			case "restricted":
				_, _ = db.Exec(`UPDATE users SET must_change=1 WHERE id=?`, actor.ID)
			case "stored permission":
				_, _ = db.Exec(`UPDATE users SET permissions='["patients.read"]' WHERE id=?`, actor.ID)
			case "snapshot permission":
				actor.Permissions = []string{"patients.read"}
			case "application level":
				actor.ApplicationLevels = map[string]int{"patients": 1}
			}
			receipt, err := e.ReadCommandReceipt(ctx, actor, "lost-reply")
			if err == nil || receipt != nil {
				t.Fatalf("stale authority returned metadata: %+v %v", receipt, err)
			}
		})
	}
}

func TestCommandReceiptRechecksSavedClosuresAndRefusesMissingAuthorityMetadata(t *testing.T) {
	for _, change := range []string{"application closed", "data closed", "legacy permission", "legacy scope", "legacy access", "corrupt metadata"} {
		t.Run(change, func(t *testing.T) {
			e, db, actor, ctx := receiptFixture(t)
			var query string
			switch change {
			case "application closed":
				query = `INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('patients',1,1,'actor','now')`
			case "data closed":
				query = `INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('patients','patient','receipt-patient',1,1)`
			case "legacy permission":
				query = `DELETE FROM command_permissions`
			case "legacy scope":
				query = `DELETE FROM command_applications`
			case "legacy access":
				query = `DELETE FROM command_access`
			case "corrupt metadata":
				query = `UPDATE command_access SET levels='{"patients":-1}'`
			}
			if _, err := db.Exec(query); err != nil {
				t.Fatal(err)
			}
			receipt, err := e.ReadCommandReceipt(ctx, actor, "lost-reply")
			if err == nil || receipt != nil {
				t.Fatalf("closed or unverifiable command disclosed: %+v %v", receipt, err)
			}
			var detail *core.DetailedError
			if errors.As(err, &detail) {
				t.Fatal("receipt denial disclosed stored resource details")
			}
		})
	}
}

func TestCommandReceiptRejectsMissingIdentityPortalAndUnboundedKeys(t *testing.T) {
	e, _, actor, _ := receiptFixture(t)
	for _, key := range []string{"", "   ", strings.Repeat("a", 129)} {
		if receipt, err := e.ReadCommandReceipt(t.Context(), actor, key); err == nil || receipt != nil {
			t.Fatal("unbounded/blank key accepted")
		}
	}
	for _, identity := range []core.Actor{{}, {ID: actor.ID, Portal: "guardian"}, {ID: actor.ID, Portal: "staff", Restricted: true}} {
		if receipt, err := e.ReadCommandReceipt(t.Context(), identity, "lost-reply"); err == nil || receipt != nil {
			t.Fatal("invalid identity accepted")
		}
	}
}
