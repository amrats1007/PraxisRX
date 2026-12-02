package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

type accountInput struct {
	Portal            string                  `json:"portal"`
	WorkspaceRole     string                  `json:"workspaceRole"`
	SystemRoleID      string                  `json:"systemRoleId,omitempty"`
	Username          string                  `json:"username"`
	Name              string                  `json:"name"`
	NameEn            string                  `json:"nameEn,omitempty"`
	Phone             string                  `json:"phone"`
	Email             string                  `json:"email,omitempty"`
	Identity          string                  `json:"identity"`
	Address           string                  `json:"address"`
	Password          string                  `json:"password"`
	Temporary         *bool                   `json:"temporary"`
	Permissions       []string                `json:"permissions"`
	ApplicationAccess *applicationAccessInput `json:"applicationAccess,omitempty"`
	// AllowSharedPhone confirms that a new guardian is a different person who
	// shares a phone number already on another guardian account.
	AllowSharedPhone bool `json:"allowSharedPhone,omitempty"`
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
	roleBased := b.Portal == "staff" && b.WorkspaceRole != "" && b.ApplicationAccess == nil && b.Permissions == nil
	if a.ApplicationLevels != nil && b.Portal == "staff" && b.ApplicationAccess == nil && !roleBased {
		core.Fail(w, r, core.E("application_access_required", 400))
		return
	}
	if guardianOnly {
		if b.ApplicationAccess != nil {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		if (b.Portal != "" && b.Portal != "guardian") || len(b.Permissions) > 0 || b.WorkspaceRole != "" || b.SystemRoleID != "" {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		b.Portal = "guardian"
	}
	if b.AllowSharedPhone && b.Portal != "guardian" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if b.Portal == "guardian" {
		b.Identity = identity.ASCIIDigits(b.Identity)
		b.Address = strings.TrimSpace(b.Address)
		b.Phone = strings.TrimSpace(b.Phone)
	}
	b.Username = strings.ToLower(strings.TrimSpace(b.Username))
	b.Name = strings.TrimSpace(b.Name)
	b.NameEn = strings.TrimSpace(b.NameEn)
	b.Email = strings.TrimSpace(b.Email)
	if len(b.NameEn) > 1000 || (b.Email != "" && !validEmail(b.Email)) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	// Staff need a name in either language; the primary name is never left blank.
	if b.Name == "" && b.Portal == "staff" {
		b.Name = b.NameEn
	}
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
	if b.NameEn != "" {
		payload["nameEn"] = b.NameEn
	}
	if b.Email != "" {
		payload["email"] = b.Email
	}
	if roleBased {
		payload["inheritSystemRole"] = true
	}
	if b.AllowSharedPhone {
		payload["allowSharedPhone"] = true
	}
	if b.WorkspaceRole != "" {
		payload["workspaceRole"] = b.WorkspaceRole
	}
	if b.SystemRoleID != "" {
		payload["systemRoleId"] = b.SystemRoleID
	}
	if b.ApplicationAccess != nil {
		payload["applicationAccess"] = b.ApplicationAccess
	}
	delivered := ""
	result, err := s.e.Command(r.Context(), a, core.Key(r), "user.create", b.Portal+":"+b.Username, payload, func(tx *sql.Tx) (any, error) {
		fresh, _, err := accountTarget(tx, a.ID)
		if err != nil {
			return nil, err
		}
		if a.ApplicationScope == "reception/guardian-portal" {
			fresh, err = core.ScopeActor(fresh, a.ApplicationScope)
			if err != nil {
				return nil, err
			}
		}
		a = fresh
		var inherited *core.SystemRole
		if b.Portal == "staff" && b.WorkspaceRole != "" {
			roleID := b.WorkspaceRole
			if b.SystemRoleID != "" {
				roleID = b.SystemRoleID
			}
			role, err := core.ReadSystemRole(r.Context(), tx, roleID)
			if err != nil {
				return nil, err
			}
			if role.BaseRole != b.WorkspaceRole {
				return nil, core.E("invalid_input", 400)
			}
			if role.Configured {
				if b.ApplicationAccess != nil || len(b.Permissions) > 0 {
					return nil, core.E("system_role_inherited", 403)
				}
				roleBased = true
			}
			if roleBased {
				inherited = &role
				if err := canDelegateSystemRole(a, role); err != nil {
					return nil, err
				}
			}
		}
		if !grants(a, b.Permissions) {
			return nil, core.E("forbidden", 403)
		}
		if err := core.RequireApplicationLevel(a, accountApplication(b.Portal, b.WorkspaceRole), 2); err != nil {
			return nil, err
		}
		if b.ApplicationAccess != nil {
			if b.Portal != "staff" {
				return nil, core.E("invalid_input", 400)
			}
			if _, err := s.checkProposedAccess(r.Context(), tx, a, *b.ApplicationAccess); err != nil {
				return nil, err
			}
		}
		if b.Portal == "guardian" {
			if err := rejectDuplicateGuardian(r.Context(), tx, b.Phone, b.Identity, b.AllowSharedPhone); err != nil {
				return nil, err
			}
		}
		username := b.Username
		if username == "" {
			if username, err = generatedGuardianUsername(tx, b.Phone); err != nil {
				return nil, err
			}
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
			delivered = temporaryPassword()
			password = delivered
			expires = core.Time(s.e.Now().Add(24 * time.Hour))
		}
		hash, err := HashPassword(password)
		if err != nil {
			return nil, err
		}
		id := core.ID()
		if _, err = tx.Exec("INSERT INTO users(id,portal,username,name,name_en,phone,email,identity,address,password_hash,permissions,must_change,temp_expires,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", id, b.Portal, username, b.Name, b.NameEn, b.Phone, b.Email, b.Identity, b.Address, hash, core.JSON(b.Permissions), temporary, expires, core.Time(s.e.Now())); err != nil {
			return nil, err
		}
		if err = saveWorkspaceRole(tx, id, b.WorkspaceRole); err != nil {
			return nil, err
		}
		if b.SystemRoleID != "" {
			if err = saveSystemRoleMembership(r.Context(), tx, id, b.SystemRoleID, b.WorkspaceRole); err != nil {
				return nil, err
			}
		}
		if inherited != nil && !inherited.Configured {
			if err = core.SaveAccountApplicationAccess(r.Context(), tx, id, "", inherited.Levels, 0); err != nil {
				return nil, err
			}
		}
		if b.ApplicationAccess != nil {
			if err = core.SaveAccountApplicationAccess(r.Context(), tx, id, b.ApplicationAccess.RoleID, b.ApplicationAccess.Overrides, b.ApplicationAccess.Version); err != nil {
				return nil, err
			}
		}
		if b.Portal == "staff" && b.WorkspaceRole == "" {
			resolved, err := core.ResolveSystemRoleID(r.Context(), tx, id)
			if err != nil {
				return nil, err
			}
			if err = core.RequireApplicationLevel(a, accountApplication("staff", resolved), 2); err != nil {
				return nil, err
			}
			role, err := core.ReadSystemRole(r.Context(), tx, resolved)
			if err != nil {
				return nil, err
			}
			if role.Configured {
				if b.ApplicationAccess != nil || len(b.Permissions) > 0 {
					return nil, core.E("system_role_inherited", 403)
				}
				if err = canDelegateSystemRole(a, role); err != nil {
					return nil, err
				}
			}
			if err = saveWorkspaceRole(tx, id, resolved); err != nil {
				return nil, err
			}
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

// rejectDuplicateGuardian keeps one portal account per guardian. The same
// identity number is never a second person; a shared phone may be, so it is
// accepted only once the caller confirms it. The matches go back to staff who
// may already search guardians, so they can open the existing account instead.
func rejectDuplicateGuardian(ctx context.Context, tx *sql.Tx, phone, id string, allowSharedPhone bool) error {
	matches, err := identity.GuardianMatches(ctx, tx, phone, id)
	if err != nil {
		return err
	}
	var byIdentity, byPhone []identity.GuardianMatch
	for _, m := range matches {
		if m.Field == "identity" {
			byIdentity = append(byIdentity, m)
		} else {
			byPhone = append(byPhone, m)
		}
	}
	if len(byIdentity) > 0 {
		return core.WithDetails(core.E("guardian_identity_exists", 409), map[string]any{"matches": byIdentity})
	}
	if len(byPhone) > 0 && !allowSharedPhone {
		return core.WithDetails(core.E("guardian_phone_exists", 409), map[string]any{"matches": byPhone})
	}
	return nil
}

// generatedGuardianUsername gives a guardian without a chosen username one
// they can type: their phone number ("01012345678"), with "-2", "-3"... when
// family members share it, and a random name only as a last resort.
func generatedGuardianUsername(tx *sql.Tx, phone string) (string, error) {
	if base := identity.GuardianPhoneUsername(phone); base != "" && validUsername(base) {
		for i := 1; i <= 9; i++ {
			candidate := base
			if i > 1 {
				candidate += "-" + strconv.Itoa(i)
			}
			var n int
			if err := tx.QueryRow("SELECT COUNT(*) FROM users WHERE portal='guardian' AND username=?", candidate).Scan(&n); err != nil {
				return "", err
			}
			if n == 0 {
				return candidate, nil
			}
		}
	}
	return "guardian." + strings.ToLower(randomToken()[:22]), nil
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

// Empty membership remains accepted only for legacy compatibility; effective
// membership is inferred before a system role's shared authority is applied.
func validWorkspaceRole(role string) bool {
	return role == "" || role == "doctor" || role == "assistant" || role == "clinician" || role == "admin"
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
	if err = core.ApplyApplicationAccess(context.Background(), tx, &a); err != nil {
		return a, false, err
	}
	return a, active == 1, nil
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

// setGuardianActive deactivates or reactivates a guardian portal account.
// Deactivating signs the guardian out everywhere; verified links stay recorded
// but the account cannot sign in until it is reactivated.
func (s *Service) setGuardianActive(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Active *bool  `json:"active"`
		Reason string `json:"reason"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if b.Active == nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	b.Reason = strings.TrimSpace(b.Reason)
	if b.Reason == "" || len(b.Reason) > 2000 {
		core.Fail(w, r, core.E("reason_required", 400))
		return
	}
	a := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	if id == a.ID {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), "guardian.active", id, map[string]any{"active": *b.Active, "reason": b.Reason}, func(tx *sql.Tx) (any, error) {
		target, _, err := accountTarget(tx, id)
		if err != nil {
			return nil, err
		}
		if target.Portal != "guardian" {
			return nil, core.E("forbidden", 403)
		}
		if _, err = tx.Exec("UPDATE users SET active=? WHERE id=?", *b.Active, id); err != nil {
			return nil, err
		}
		if !*b.Active {
			if _, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", id); err != nil {
				return nil, err
			}
		}
		return map[string]any{"id": id, "active": *b.Active, "reason": b.Reason}, nil
	})
	core.Handle(w, r, result, err)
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
		fresh, _, err := accountTarget(tx, a.ID)
		if err != nil {
			return nil, err
		}
		if a.ApplicationScope == "reception/guardian-portal" {
			fresh, err = core.ScopeActor(fresh, a.ApplicationScope)
			if err != nil {
				return nil, err
			}
		}
		a = fresh
		target, targetActive, err := accountTarget(tx, id)
		if err != nil {
			return nil, err
		}
		if (guardianOnly && target.Portal != "guardian") || !accessDominates(a, target) {
			return nil, core.E("forbidden", 403)
		}
		// A deactivated guardian account gets no new sign-in until it is
		// reactivated.
		if guardianOnly && !targetActive {
			return nil, core.E("guardian_inactive", 409)
		}
		delivered = temporaryPassword()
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
