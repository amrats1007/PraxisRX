package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

// The clinic works either with separate doctor and reception workspaces or
// with one combined clinic workspace.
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

// WorkspaceGranted reports whether an account's role opens any application of
// a workspace ("doctor", "reception" or "clinic"). Call it after
// ApplyApplicationAccess. Accounts without role-managed applications keep the
// workspace of their legacy role and never receive the clinic workspace.
func WorkspaceGranted(a Actor, workspace string) bool {
	if a.ApplicationLevels == nil {
		switch workspace {
		case "doctor":
			return a.WorkspaceRole == "doctor"
		case "reception":
			return a.WorkspaceRole == "assistant"
		}
		return false
	}
	scopes := a.ApplicationScopes
	if scopes == nil {
		scopes = SeedApplicationScopes(a.ApplicationLevels)
	}
	for id, levels := range scopes {
		if scopeWorkspace(id) == workspace && ApplicationScopeLevel(levels) > 0 {
			return true
		}
	}
	return false
}

// WorkflowAllowsActor decides whether a staff account may sign in under a
// mode: the combined workflow admits accounts with the clinic workspace, the
// separate workflow accounts with the doctor or reception workspace. Accounts
// without any work workspace (administration-only accounts) are unaffected.
// Administrators can always sign in so a clinic can never lock itself out,
// and the guardian portal is independent of the staff workflow.
func WorkflowAllowsActor(mode string, a Actor) bool {
	if a.Portal != "staff" || a.WorkspaceRole == "admin" {
		return true
	}
	separate := WorkspaceGranted(a, "doctor") || WorkspaceGranted(a, "reception")
	clinic := WorkspaceGranted(a, ClinicWorkspace)
	if mode == WorkflowCombined {
		return clinic || !separate
	}
	return separate || !clinic
}
