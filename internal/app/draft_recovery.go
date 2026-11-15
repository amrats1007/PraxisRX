package app

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"sort"

	"github.com/misktech/praxisrx/internal/core"
)

func (a *App) draftRecoveryKey(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || actor.Restricted {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if err := a.Engine.CheckPermissions(r.Context(), actor, nil); err != nil {
		core.Fail(w, r, err)
		return
	}
	var master []byte
	var authority string
	err := a.Engine.WriteTransaction(r.Context(), func(tx *sql.Tx) error {
		var err error
		authority, err = draftRecoveryAuthority(r.Context(), tx, actor.ID)
		if err != nil {
			return err
		}
		var raw, blob string
		err = tx.QueryRowContext(r.Context(), "SELECT value FROM settings WHERE key='draftRecovery.keyBlob'").Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			master = make([]byte, 32)
			if _, err = rand.Read(master); err != nil {
				return err
			}
			blob, err = a.Vault.Put(master)
			if err != nil {
				return err
			}
			_, err = tx.ExecContext(r.Context(), "INSERT INTO settings(key,value,updated_at) VALUES('draftRecovery.keyBlob',?,?)", core.JSON(blob), core.Time(a.Engine.Now()))
			return err
		}
		if err != nil {
			return err
		}
		if json.Unmarshal([]byte(raw), &blob) != nil {
			return core.E("draft_recovery_unavailable", 503)
		}
		master, err = a.Vault.Get(blob)
		if err != nil || len(master) != 32 {
			return core.E("draft_recovery_unavailable", 503)
		}
		return nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer clear(master)
	mac := hmac.New(sha256.New, master)
	_, _ = mac.Write([]byte("praxisrx-draft-v1\x00" + actor.ID + "\x00" + authority))
	key := mac.Sum(nil)
	defer clear(key)
	id := sha256.Sum256(key)
	disclosure := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		current, err := draftRecoveryAuthority(r.Context(), tx, actor.ID)
		if err != nil {
			return err
		}
		if current != authority {
			return core.E("forbidden", 403)
		}
		return nil
	})
	if err = a.Engine.AuditAccess(disclosure, actor, nil, nil, "data.read", "draft-recovery-key"); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, http.StatusOK, map[string]any{"version": 1, "userId": actor.ID, "keyId": base64.RawURLEncoding.EncodeToString(id[:12]), "key": base64.RawURLEncoding.EncodeToString(key)})
}

// Use the full unscoped authority for key derivation, then compare it again in
// the same transaction that authorizes and audits disclosure.
func draftRecoveryAuthority(ctx context.Context, tx *sql.Tx, actorID string) (string, error) {
	current := core.Actor{ID: actorID, Portal: "staff"}
	var permissions string
	if err := tx.QueryRowContext(ctx, "SELECT permissions FROM users WHERE id=? AND active=1 AND must_change=0", actorID).Scan(&permissions); err != nil {
		return "", core.E("forbidden", 403)
	}
	if json.Unmarshal([]byte(permissions), &current.Permissions) != nil {
		return "", core.E("forbidden", 403)
	}
	if err := core.ApplyApplicationAccess(ctx, tx, &current); err != nil {
		return "", err
	}
	if !core.CanAny(current, "clinical.read|clinical.create|clinical.write|patients.read|patients.create|patients.register|visits.read|visits.create|visits.manage|visits.intake|appointments.read|appointments.create|appointments.manage|results.read|results.create|results.capture|payments.create|payments.record") {
		return "", core.E("forbidden", 403)
	}
	sort.Strings(current.Permissions)
	return core.JSON(struct {
		Permissions      []string
		Levels           map[string]int
		BaseLevels       map[string]int
		Scopes           map[string]map[string]int
		ScopesConfigured bool
	}{current.Permissions, current.ApplicationLevels, current.ApplicationBaseLevels, current.ApplicationScopes, current.ApplicationScopesConfigured}), nil
}
