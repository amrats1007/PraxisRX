package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

// The clinic works either with separate doctor and reception workspaces or
// with one combined clinic workspace used by doctor-and-reception accounts.
const (
	WorkflowSeparate = "separate"
	WorkflowCombined = "combined"
)

type WorkflowSetting struct {
	Mode string `json:"mode"`
}

func ValidWorkflowMode(mode string) bool {
	return mode == WorkflowSeparate || mode == WorkflowCombined
}

// ReadWorkflowMode returns the clinic's workflow mode. Installations created
// before the setting existed have no row and keep the separate workspaces.
func ReadWorkflowMode(ctx context.Context, q AccessQueryer) (string, error) {
	var raw string
	err := q.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='workflow'`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return WorkflowSeparate, nil
	}
	if err != nil {
		return "", err
	}
	var s WorkflowSetting
	if json.Unmarshal([]byte(raw), &s) != nil || !ValidWorkflowMode(s.Mode) {
		return "", E("invalid_configuration", 409)
	}
	return s.Mode, nil
}

// EffectiveWorkspaceRole maps an account to doctor, assistant, clinician,
// admin or guardian. A custom role resolves to its base role.
func EffectiveWorkspaceRole(ctx context.Context, q AccessQueryer, userID string) (string, error) {
	id, err := ResolveSystemRoleID(ctx, q, userID)
	if err != nil {
		return "", err
	}
	switch id {
	case "doctor", "assistant", "clinician", "admin", "guardian":
		return id, nil
	}
	var base string
	if err = q.QueryRowContext(ctx, `SELECT base_role FROM system_role_definitions WHERE id=?`, id).Scan(&base); err != nil {
		return "", err
	}
	return base, nil
}

// WorkflowAllowsRole decides whether an account may sign in under a mode.
// Administrators can always sign in so a clinic can never lock itself out,
// and the guardian portal is independent of the staff workflow.
func WorkflowAllowsRole(mode, role string) bool {
	switch role {
	case "admin", "guardian":
		return true
	case "clinician":
		return mode == WorkflowCombined
	default:
		return mode != WorkflowCombined
	}
}
