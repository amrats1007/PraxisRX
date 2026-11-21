package auth

import (
	"context"
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"time"
)

type OfflineRecoveryRequest struct {
	CommandKey       string
	Username         string
	OperatorID       string
	Reason           string
	Activate         bool
	ActivationReason string
}

type OfflineRecoveryCredentials struct {
	UserID            string `json:"userId"`
	Username          string `json:"username"`
	TemporaryPassword string `json:"temporaryPassword"`
	ExpiresAt         string `json:"expiresAt"`
	Activated         bool   `json:"activated"`
}

// RecoverAdministrator is an offline maintenance boundary, never an HTTP handler.
// authorize must verify both actual elevated OS-administrator status (including
// development mode) and custody of this clinic's recovery envelope through
// Backup.AuthorizeRecovery. The running clinic must be stopped by the caller.
func RecoverAdministrator(ctx context.Context, e *core.Engine, in OfflineRecoveryRequest, authorize func(context.Context) error) (OfflineRecoveryCredentials, error) {
	empty := OfflineRecoveryCredentials{}
	if authorize == nil {
		return empty, core.E("offline_recovery_unauthorized", 403)
	}
	if err := authorize(ctx); err != nil {
		return empty, err
	}
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	in.OperatorID = strings.TrimSpace(in.OperatorID)
	in.Reason = strings.TrimSpace(in.Reason)
	in.ActivationReason = strings.TrimSpace(in.ActivationReason)
	if e == nil || !validUsername(in.Username) || in.OperatorID == "" || len(in.OperatorID) > 256 {
		return empty, core.E("invalid_input", 400)
	}
	if in.Reason == "" || len(in.Reason) > 2000 {
		return empty, core.E("credential_reason_required", 400)
	}
	if in.Activate && (in.ActivationReason == "" || len(in.ActivationReason) > 2000) {
		return empty, core.E("activation_reason_required", 400)
	}
	if !in.Activate && in.ActivationReason != "" {
		return empty, core.E("invalid_input", 400)
	}
	actor := core.Actor{ID: "offline:" + in.OperatorID, Name: in.OperatorID, Portal: "maintenance"}
	delivered := empty
	_, err := e.Command(ctx, actor, in.CommandKey, "administrator.recover", "staff:"+in.Username, map[string]any{"username": in.Username, "reason": in.Reason, "activate": in.Activate, "activationReason": in.ActivationReason}, func(tx *sql.Tx) (any, error) {
		var id, username string
		if err := tx.QueryRowContext(ctx, "SELECT id,username FROM users WHERE portal='staff' AND username=?", in.Username).Scan(&id, &username); errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		} else if err != nil {
			return nil, err
		}
		target, active, err := accountTarget(tx, id)
		if err != nil {
			return nil, err
		}
		if !target.Can("users.manage") || !target.Can("settings.manage") {
			return nil, core.E("administrator_required", 403)
		}
		if !active && !in.Activate {
			return nil, core.E("account_disabled", 409)
		}
		password := temporaryPassword()
		hash, err := HashPassword(password)
		if err != nil {
			return nil, err
		}
		expires := core.Time(e.Now().Add(24 * time.Hour))
		activated := !active && in.Activate
		if _, err = tx.ExecContext(ctx, "UPDATE users SET password_hash=?,must_change=1,temp_expires=?,active=? WHERE id=?", hash, expires, active || in.Activate, id); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=?", id); err != nil {
			return nil, err
		}
		reason := in.Reason
		if activated {
			reason += "\nActivation: " + in.ActivationReason
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO credential_deliveries(id,user_id,actor_id,reason,created_at) VALUES(?,?,?,?,?)", core.ID(), id, actor.ID, reason, core.Time(e.Now())); err != nil {
			return nil, err
		}
		delivered = OfflineRecoveryCredentials{UserID: id, Username: username, TemporaryPassword: password, ExpiresAt: expires, Activated: activated}
		// The cached response is metadata only. A retry cannot retrieve or invent a secret.
		return map[string]any{"userId": id, "username": username, "expiresAt": expires, "activated": activated}, nil
	})
	if err != nil {
		return empty, err
	}
	if delivered.TemporaryPassword == "" {
		return empty, core.E("temporary_credential_reissue_required", 409)
	}
	return delivered, nil
}
