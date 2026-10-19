package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func chatStoredStaff(ctx context.Context, q queryer, a core.Actor, clinical bool) (core.Actor, error) {
	current := core.Actor{ID: a.ID}
	var raw string
	var active, restricted int
	err := q.QueryRowContext(ctx, "SELECT portal,permissions,active,must_change FROM users WHERE id=?", a.ID).Scan(&current.Portal, &raw, &active, &restricted)
	if err != nil || a.Portal != "staff" || a.Restricted || !core.CanAny(a, "chat.use|chat.create") || current.Portal != "staff" || active != 1 || restricted != 0 || json.Unmarshal([]byte(raw), &current.Permissions) != nil || !core.CanAny(current, "chat.use|chat.create") {
		return current, core.E("forbidden", 403)
	}
	if clinical && (!a.Can("clinical.create") || !current.Can("clinical.create")) {
		return current, core.E("forbidden", 403)
	}
	return current, nil
}
func chatPatientScope(ctx context.Context, q queryer, a, current core.Actor, patient string) error {
	if !required(patient) {
		return core.E("invalid_input", 400)
	}
	if a.Can("patients.read") && current.Can("patients.read") {
		return visitPatient(ctx, q, patient, "")
	}
	var n int
	err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM chat_threads t JOIN chat_members m ON m.thread_id=t.id WHERE t.patient_id=? AND m.user_id=?`, patient, a.ID).Scan(&n)
	if err != nil {
		return err
	}
	if n == 0 {
		return core.E("forbidden", 403)
	}
	return nil
}
func (s *Service) familyRecipients(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	current, err := chatStoredStaff(r.Context(), tx, a, false)
	if err == nil {
		err = chatPatientScope(r.Context(), tx, a, current, r.URL.Query().Get("patientId"))
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out, err := pageRows(w, r, tx, `SELECT DISTINCT u.id,u.name,b.relationship,b.patient_id FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.patient_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.portal='guardian' AND u.active=1 ORDER BY u.name,u.id,b.relationship`, r.URL.Query().Get("patientId"))
	core.Handle(w, r, out, err)
}
func chatOriginal(ctx context.Context, q queryer, a core.Actor, id string) (string, string, error) {
	patient, err := threadAccess(ctx, q, a, id)
	if err != nil {
		return "", "", err
	}
	var guardian string
	if err = q.QueryRowContext(ctx, "SELECT COALESCE(guardian_id,'') FROM chat_threads WHERE id=?", id).Scan(&guardian); err != nil {
		return "", "", err
	}
	if guardian != "" {
		if err = binding(ctx, q, core.Actor{ID: guardian, Portal: "guardian"}, patient); err != nil {
			return "", "", err
		}
		var n int
		err = q.QueryRowContext(ctx, "SELECT COUNT(*) FROM chat_members WHERE thread_id=? AND user_id=?", id, guardian).Scan(&n)
		if err != nil {
			return "", "", err
		}
		if n != 1 {
			return "", "", core.E("not_found", 404)
		}
	}
	return patient, guardian, nil
}

// Original source metadata is immutable in the command receipt; a current
// membership never authorizes replay against a different child or guardian.
func chatReceiptAnchors(ctx context.Context, q queryer, a core.Actor, key, action, resource, patient, guardian string) error {
	var raw string
	err := q.QueryRowContext(ctx, "SELECT response FROM commands WHERE actor_id=? AND command_key=? AND action=? AND resource=?", a.ID, key, action, resource).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var receipt map[string]any
	if json.Unmarshal([]byte(raw), &receipt) != nil {
		return core.E("chat_review_required", 409)
	}
	if receipt["patientId"] != patient {
		return core.E("chat_review_required", 409)
	}
	if action == "chat.message" && receipt["guardianId"] != guardian {
		return core.E("chat_review_required", 409)
	}
	return nil
}
func chatCreateAuthority(ctx context.Context, q queryer, a core.Actor, key, patient, guardian string, members []string) error {
	if a.Portal == "staff" {
		current, err := chatStoredStaff(ctx, q, a, false)
		if err != nil {
			return err
		}
		if patient != "" {
			if err = chatPatientScope(ctx, q, a, current, patient); err != nil {
				return err
			}
		}
	} else {
		if guardian != "" && guardian != a.ID {
			return core.E("forbidden", 403)
		}
		guardian = a.ID
		if err := binding(ctx, q, a, patient); err != nil {
			return err
		}
	}
	if guardian != "" {
		if err := binding(ctx, q, core.Actor{ID: guardian, Portal: "guardian"}, patient); err != nil {
			return err
		}
	}
	for _, id := range members {
		var portal, raw string
		var active int
		err := q.QueryRowContext(ctx, "SELECT portal,permissions,active FROM users WHERE id=?", id).Scan(&portal, &raw, &active)
		if err != nil || active != 1 {
			return core.E("invalid_member", 400)
		}
		if portal == "guardian" {
			if id != guardian {
				return core.E("invalid_member", 400)
			}
			if err = binding(ctx, q, core.Actor{ID: id, Portal: portal}, patient); err != nil {
				return err
			}
		} else {
			var p []string
			if json.Unmarshal([]byte(raw), &p) != nil || !core.CanAny(core.Actor{Permissions: p}, "chat.use|chat.create") {
				return core.E("invalid_member", 400)
			}
		}
	}
	var raw string
	err := q.QueryRowContext(ctx, "SELECT response FROM commands WHERE actor_id=? AND command_key=? AND action='chat.create' AND resource=?", a.ID, key, patient).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var receipt struct {
		ID string `json:"id"`
	}
	if json.Unmarshal([]byte(raw), &receipt) != nil || receipt.ID == "" {
		return core.E("chat_review_required", 409)
	}
	original, contact, err := chatOriginal(ctx, q, a, receipt.ID)
	if err != nil {
		return err
	}
	if original != patient || contact != guardian {
		return core.E("chat_review_required", 409)
	}
	return nil
}

func (s *Service) familyThread(w http.ResponseWriter, r *http.Request) {
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	if _, err = threadAccess(r.Context(), tx, core.ActorFrom(r.Context()), r.PathValue("id")); err != nil {
		core.Fail(w, r, err)
		return
	}
	out, err := one(r.Context(), tx, "SELECT * FROM chat_threads WHERE id=?", r.PathValue("id"))
	if err == nil {
		out["members"], err = rows(r.Context(), tx, "SELECT u.id,u.name,u.portal FROM chat_members m JOIN users u ON u.id=m.user_id WHERE m.thread_id=? AND u.active=1 ORDER BY u.name,u.id", r.PathValue("id"))
	}
	core.Handle(w, r, out, err)
}
