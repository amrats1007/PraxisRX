package auth

import (
	"context"
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

type workflowModeState struct {
	Mode     string         `json:"mode"`
	Accounts map[string]int `json:"accounts"`
}

// activeStaffRoles returns each active staff account's effective workspace role.
func activeStaffRoles(ctx context.Context, q core.AccessQueryer) (map[string]string, error) {
	rows, err := q.QueryContext(ctx, `SELECT id FROM users WHERE portal='staff' AND active=1`)
	if err != nil {
		return nil, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	if err = rows.Close(); err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, id := range ids {
		role, err := core.EffectiveWorkspaceRole(ctx, q, id)
		if err != nil {
			return nil, err
		}
		out[id] = role
	}
	return out, nil
}

// Role-managed accounts also need the workflow-mode application; legacy
// accounts are gated by settings.manage in the middleware.
func requireWorkflowAuthority(a core.Actor, level int) error {
	if a.ApplicationLevels != nil {
		return core.RequireApplicationLevel(a, "workflow-mode", level)
	}
	return nil
}

func (s *Service) workflowMode(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if err := requireWorkflowAuthority(core.ActorFrom(ctx), 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	mode, err := core.ReadWorkflowMode(ctx, s.e.DB)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	roles, err := activeStaffRoles(ctx, s.e.DB)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	counts := map[string]int{"doctor": 0, "assistant": 0, "clinician": 0, "admin": 0}
	for _, role := range roles {
		counts[role]++
	}
	core.Reply(w, 200, workflowModeState{Mode: mode, Accounts: counts})
}

// saveWorkflowMode switches the clinic's workflow. Accounts whose role does not
// belong to the new mode keep their data but lose their open sessions.
func (s *Service) saveWorkflowMode(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	if err := requireWorkflowAuthority(a, 3); err != nil {
		core.Fail(w, r, err)
		return
	}
	var b struct {
		Mode string `json:"mode"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !core.ValidWorkflowMode(b.Mode) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), "settings.workflow_mode", "workflow", b, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		roles, err := activeStaffRoles(ctx, tx)
		if err != nil {
			return nil, err
		}
		if !core.WorkflowAllowsRole(b.Mode, roles[a.ID]) {
			return nil, core.E("workflow_mode_self_lockout", 409)
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO settings(key,value,updated_at) VALUES('workflow',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`, core.JSON(core.WorkflowSetting{Mode: b.Mode}), core.Time(s.e.CommandTime(tx))); err != nil {
			return nil, err
		}
		disabled := 0
		for id, role := range roles {
			if core.WorkflowAllowsRole(b.Mode, role) {
				continue
			}
			disabled++
			if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, id); err != nil {
				return nil, err
			}
		}
		return map[string]any{"mode": b.Mode, "disabledAccounts": disabled}, nil
	})
	core.Handle(w, r, result, err)
}
