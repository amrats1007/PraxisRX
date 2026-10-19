package auth

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

type accountInput struct {
	Portal        string   `json:"portal"`
	WorkspaceRole string   `json:"workspaceRole"`
	Username      string   `json:"username"`
	Name          string   `json:"name"`
	Phone         string   `json:"phone"`
	Identity      string   `json:"identity"`
	Address       string   `json:"address"`
	Password      string   `json:"password"`
	Temporary     *bool    `json:"temporary"`
	Permissions   []string `json:"permissions"`
}

func (s *Service) createUser(w http.ResponseWriter, r *http.Request) { s.createAccount(w, r, false) }
func (s *Service) createGuardianAccount(w http.ResponseWriter, r *http.Request) {
	s.createAccount(w, r, true)
}
func (s *Service) createAccount(w http.ResponseWriter, r *http.Request, guardianOnly bool) {
	var b accountInput
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	if guardianOnly {
		if (b.Portal != "" && b.Portal != "guardian") || len(b.Permissions) > 0 || b.WorkspaceRole != "" {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		b.Portal = "guardian"
	}
	b.Username = strings.ToLower(strings.TrimSpace(b.Username))
	b.Name = strings.TrimSpace(b.Name)
	temporary := b.Portal == "guardian"
	if b.Temporary != nil {
		temporary = *b.Temporary
	}
	if b.Permissions == nil {
		b.Permissions = []string{}
	}
	if !validWorkspaceRole(b.WorkspaceRole) || (b.Portal == "guardian" && b.WorkspaceRole != "") {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if (b.Portal != "staff" && b.Portal != "guardian") || (b.Username == "" && !guardianOnly) || (b.Username != "" && !validUsername(b.Username)) || b.Name == "" || !grants(a, b.Permissions) || (b.Portal == "guardian" && (len(b.Permissions) > 0 || !validPhone(b.Phone) || strings.TrimSpace(b.Identity) == "" || strings.TrimSpace(b.Address) == "")) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if temporary && b.Password != "" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	// Every supplied field participates in idempotency, including keyed credentials.
	// Generated identifiers and temporary credentials exist only in the fresh callback.
	payload := map[string]any{"portal": b.Portal, "username": b.Username, "name": b.Name, "phone": b.Phone, "identity": b.Identity, "address": b.Address, "temporary": temporary, "permissions": b.Permissions, "passwordFingerprint": s.opt.SecretFingerprint(b.Password)}
	if b.WorkspaceRole != "" {
		payload["workspaceRole"] = b.WorkspaceRole
	}
	delivered := ""
	result, err := s.e.Command(r.Context(), a, core.Key(r), "user.create", b.Portal+":"+b.Username, payload, func(tx *sql.Tx) (any, error) {
		username := b.Username
		if username == "" {
			username = "guardian." + strings.ToLower(randomToken()[:22])
		}
		var n int
		if err := tx.QueryRow("SELECT COUNT(*) FROM users WHERE portal=? AND username=?", b.Portal, username).Scan(&n); err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, core.E("username_unavailable", 409)
		}
		password := b.Password
		var expires any
		if temporary {
			delivered = randomToken()
			password = delivered
			expires = core.Time(s.e.Now().Add(24 * time.Hour))
		}
		hash, err := HashPassword(password)
		if err != nil {
			return nil, err
		}
		id := core.ID()
		if _, err = tx.Exec("INSERT INTO users(id,portal,username,name,phone,identity,address,password_hash,permissions,must_change,temp_expires,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", id, b.Portal, username, b.Name, b.Phone, b.Identity, b.Address, hash, core.JSON(b.Permissions), temporary, expires, core.Time(s.e.Now())); err != nil {
			return nil, err
		}
		if err = saveWorkspaceRole(tx, id, b.WorkspaceRole); err != nil {
			return nil, err
		}
		if temporary {
			if err = s.recordCredentialDelivery(tx, a.ID, id, "Initial account credential"); err != nil {
				return nil, err
			}
		}
		return map[string]any{"user": map[string]any{"id": id, "username": username, "name": b.Name, "portal": b.Portal, "workspaceRole": b.WorkspaceRole}, "temporary": temporary}, nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if temporary && delivered == "" {
		core.Fail(w, r, core.E("temporary_credential_reissue_required", 409))
		return
	}
	out := result.(map[string]any)
	if delivered != "" {
		out["temporaryPassword"] = delivered
	}
	core.Reply(w, 200, out)
}

// Dominance applies to the target's existing grants, not just the proposed grants.
// A finite catalog never grants authority over a legacy wildcard account.
func dominates(a core.Actor, target core.Actor) bool {
	for _, p := range target.Permissions {
		if !retiredPermission(p) && !a.Can(p) {
			return false
		}
	}
	return true
}

// Workspace roles choose presentation only; grants remain the sole authority.
func validWorkspaceRole(role string) bool {
	return role == "" || role == "doctor" || role == "assistant" || role == "admin"
}
func saveWorkspaceRole(tx *sql.Tx, id, role string) error {
	if role == "" {
		_, err := tx.Exec("DELETE FROM staff_workspace_roles WHERE user_id=?", id)
		return err
	}
	_, err := tx.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET workspace_role=excluded.workspace_role", id, role)
	return err
}
func accountTarget(tx *sql.Tx, id string) (core.Actor, bool, error) {
	var a core.Actor
	var raw string
	var active int
	err := tx.QueryRow("SELECT u.id,u.name,u.portal,u.permissions,u.active,COALESCE(w.workspace_role,'') FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.id=?", id).Scan(&a.ID, &a.Name, &a.Portal, &raw, &active, &a.WorkspaceRole)
	if errors.Is(err, sql.ErrNoRows) {
		return a, false, core.E("not_found", 404)
	}
	if err != nil {
		return a, false, err
	}
	if err = json.Unmarshal([]byte(raw), &a.Permissions); err != nil {
		return a, false, err
	}
	return a, active == 1, nil
}
func (s *Service) access(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Permissions   []string `json:"permissions"`
		Active        bool     `json:"active"`
		WorkspaceRole *string  `json:"workspaceRole,omitempty"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	if b.WorkspaceRole != nil && !validWorkspaceRole(*b.WorkspaceRole) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	validGrants := grants(a, currentPermissions(b.Permissions))
	requested := core.Actor{Permissions: b.Permissions}
	if id == a.ID || (!validGrants && !requested.Can("*")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), "user.access", id, b, func(tx *sql.Tx) (any, error) {
		target, active, err := accountTarget(tx, id)
		if err != nil {
			return nil, err
		}
		if !dominates(a, target) {
			return nil, core.E("forbidden", 403)
		}
		for _, permission := range b.Permissions {
			if !retiredPermission(permission) {
				continue
			}
			preserved := false
			for _, existing := range target.Permissions {
				if existing == permission {
					preserved = true
					break
				}
			}
			if !preserved {
				return nil, core.E("forbidden", 403)
			}
		}
		// Role-only edits may retain identical legacy wildcard grants, but never
		// create, expand or copy wildcard authority to another account.
		if !validGrants && core.JSON(b.Permissions) != core.JSON(target.Permissions) {
			return nil, core.E("forbidden", 403)
		}
		if target.Portal == "guardian" && len(b.Permissions) > 0 {
			return nil, core.E("invalid_input", 400)
		}
		if target.Portal == "guardian" && b.WorkspaceRole != nil && *b.WorkspaceRole != "" {
			return nil, core.E("invalid_input", 400)
		}
		proposed := core.Actor{Permissions: b.Permissions}
		if target.Portal == "staff" && active && target.Can("users.manage") && target.Can("settings.manage") && (!b.Active || !proposed.Can("users.manage") || !proposed.Can("settings.manage")) {
			rows, err := tx.Query("SELECT permissions FROM users WHERE portal='staff' AND active=1 AND id<>?", id)
			if err != nil {
				return nil, err
			}
			remaining := false
			for rows.Next() {
				var raw string
				if err = rows.Scan(&raw); err != nil {
					rows.Close()
					return nil, err
				}
				var actor core.Actor
				if err = json.Unmarshal([]byte(raw), &actor.Permissions); err != nil {
					rows.Close()
					return nil, err
				}
				if actor.Can("users.manage") && actor.Can("settings.manage") {
					remaining = true
				}
			}
			err = rows.Err()
			rows.Close()
			if err != nil {
				return nil, err
			}
			if !remaining {
				return nil, core.E("last_administrator_required", 409)
			}
		}
		if _, err = tx.Exec("UPDATE users SET permissions=?,active=? WHERE id=?", core.JSON(b.Permissions), b.Active, id); err != nil {
			return nil, err
		}
		if b.WorkspaceRole != nil {
			if err = saveWorkspaceRole(tx, id, *b.WorkspaceRole); err != nil {
				return nil, err
			}
		}
		_, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", id)
		return map[string]bool{"updated": true}, err
	})
	core.Handle(w, r, result, err)
}
func (s *Service) recordCredentialDelivery(tx *sql.Tx, actorID, userID, reason string) error {
	_, err := tx.Exec("INSERT INTO credential_deliveries(id,user_id,actor_id,reason,created_at) VALUES(?,?,?,?,?)", core.ID(), userID, actorID, reason, core.Time(s.e.Now()))
	return err
}
func (s *Service) reissueTemporaryPassword(w http.ResponseWriter, r *http.Request) {
	s.reissueCredential(w, r, false)
}
func (s *Service) reissueGuardianPassword(w http.ResponseWriter, r *http.Request) {
	s.reissueCredential(w, r, true)
}
func (s *Service) reissueCredential(w http.ResponseWriter, r *http.Request, guardianOnly bool) {
	var b struct {
		Reason string `json:"reason"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	b.Reason = strings.TrimSpace(b.Reason)
	if b.Reason == "" || len(b.Reason) > 2000 {
		core.Fail(w, r, core.E("credential_reason_required", 400))
		return
	}
	a := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	if id == a.ID {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	delivered := ""
	result, err := s.e.Command(r.Context(), a, core.Key(r), "credential.reissue", id, map[string]any{"reason": b.Reason, "guardianOnly": guardianOnly}, func(tx *sql.Tx) (any, error) {
		target, _, err := accountTarget(tx, id)
		if err != nil {
			return nil, err
		}
		if (guardianOnly && target.Portal != "guardian") || !dominates(a, target) {
			return nil, core.E("forbidden", 403)
		}
		delivered = randomToken()
		hash, err := HashPassword(delivered)
		if err != nil {
			return nil, err
		}
		expires := core.Time(s.e.Now().Add(24 * time.Hour))
		if _, err = tx.Exec("UPDATE users SET password_hash=?,must_change=1,temp_expires=? WHERE id=?", hash, expires, id); err != nil {
			return nil, err
		}
		if _, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", id); err != nil {
			return nil, err
		}
		if err = s.recordCredentialDelivery(tx, a.ID, id, b.Reason); err != nil {
			return nil, err
		}
		var username string
		if err = tx.QueryRow("SELECT username FROM users WHERE id=?", id).Scan(&username); err != nil {
			return nil, err
		}
		return map[string]any{"user": map[string]any{"id": id, "username": username, "name": target.Name, "portal": target.Portal}, "temporary": true, "expiresAt": expires}, nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if delivered == "" {
		core.Fail(w, r, core.E("temporary_credential_reissue_required", 409))
		return
	}
	out := result.(map[string]any)
	out["temporaryPassword"] = delivered
	core.Reply(w, 200, out)
}
