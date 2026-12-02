package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// workflowAccounts counts active staff accounts by the workflow modes they can
// sign in under. Administrators sign in under both and are counted apart.
type workflowAccounts struct {
	Administrators int `json:"administrators"`
	Staff          int `json:"staff"`
	Separate       int `json:"separate"`
	Combined       int `json:"combined"`
}

type workflowModeState struct {
	Mode     string           `json:"mode"`
	Accounts workflowAccounts `json:"accounts"`
}

// activeStaffAccounts loads every active staff account with its applied
// application access, the same view sign-in uses.
func activeStaffAccounts(ctx context.Context, q core.AccessQueryer) ([]core.Actor, error) {
	rows, err := q.QueryContext(ctx, `SELECT u.id,u.portal,u.permissions,COALESCE(w.workspace_role,'') FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.portal='staff' AND u.active=1`)
	if err != nil {
		return nil, err
	}
	var out []core.Actor
	for rows.Next() {
		var a core.Actor
		var raw string
		if err = rows.Scan(&a.ID, &a.Portal, &raw, &a.WorkspaceRole); err != nil {
			rows.Close()
			return nil, err
		}
		if err = json.Unmarshal([]byte(raw), &a.Permissions); err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, a)
	}
	if err = rows.Close(); err != nil {
		return nil, err
	}
	for i := range out {
		if err = core.ApplyApplicationAccess(ctx, q, &out[i]); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func countWorkflowAccounts(accounts []core.Actor) workflowAccounts {
	var c workflowAccounts
	for _, a := range accounts {
		if a.WorkspaceRole == "admin" {
			c.Administrators++
			continue
		}
		c.Staff++
		if core.WorkflowAllowsActor(core.WorkflowSeparate, a) {
			c.Separate++
		}
		if core.WorkflowAllowsActor(core.WorkflowCombined, a) {
			c.Combined++
		}
	}
	return c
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
	accounts, err := activeStaffAccounts(ctx, s.e.DB)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, workflowModeState{Mode: mode, Accounts: countWorkflowAccounts(accounts)})
}

// saveWorkflowMode switches the clinic's workflow. Accounts without a
// workspace of the new mode keep their data but lose their open sessions.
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
		accounts, err := activeStaffAccounts(ctx, tx)
		if err != nil {
			return nil, err
		}
		for _, account := range accounts {
			if account.ID == a.ID && !core.WorkflowAllowsActor(b.Mode, account) {
				return nil, core.E("workflow_mode_self_lockout", 409)
			}
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO settings(key,value,updated_at) VALUES('workflow',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`, core.JSON(core.WorkflowSetting{Mode: b.Mode}), core.Time(s.e.CommandTime(tx))); err != nil {
			return nil, err
		}
		disabled := 0
		for _, account := range accounts {
			if core.WorkflowAllowsActor(b.Mode, account) {
				continue
			}
			disabled++
			if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, account.ID); err != nil {
				return nil, err
			}
		}
		return map[string]any{"mode": b.Mode, "disabledAccounts": disabled}, nil
	})
	core.Handle(w, r, result, err)
}
