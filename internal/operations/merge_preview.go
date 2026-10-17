package operations

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func mergeClaimed(a core.Actor) bool {
	return a.Portal == "staff" && !a.Restricted && a.Can("patients.read") && a.Can("patients.merge")
}

// One coherent snapshot; original ownership is projected, never rewritten.
func mergeReview(ctx context.Context, q queryer, source, target string) (map[string]any, error) {
	if source == target || !req(target) {
		return nil, core.E("invalid_input", 400)
	}
	for _, id := range []string{source, target} {
		if err := existsPatient(ctx, q, id); err != nil {
			return nil, err
		}
		root, err := canonicalPatient(ctx, q, id)
		if err != nil {
			return nil, err
		}
		if root != id {
			return nil, core.E("merged_patient", 409)
		}
	}
	a, err := one(ctx, q, "SELECT id,name,dob,dob_estimated,gender,phone,address,temporary,identity_reason,version FROM patients WHERE id=?", source)
	if err != nil {
		return nil, err
	}
	b, err := one(ctx, q, "SELECT id,name,dob,dob_estimated,gender,phone,address,temporary,identity_reason,version FROM patients WHERE id=?", target)
	if err != nil {
		return nil, err
	}
	family := "(patient_id IN " + staffPatientFamily + " OR patient_id IN " + staffPatientFamily + ")"
	appointments, err := rows(ctx, q, "SELECT a.id,a.patient_id,a.start_at,a.end_at,a.visit_type,a.priority,a.status,a.version,"+bookingPositionFields+" FROM appointments a"+bookingPositionJoin+" WHERE "+family+" AND a.status='scheduled' ORDER BY COALESCE(bp.booking_day,a.start_at),bp.booking_order,a.id LIMIT 1001", source, target)
	if err != nil {
		return nil, err
	}
	visits, err := rows(ctx, q, "SELECT id,patient_id,status,queue_order,version FROM visits WHERE "+family+" AND status IN ('waiting','in_room') ORDER BY arrived_at,id LIMIT 1001", source, target)
	if err != nil {
		return nil, err
	}
	tasks, err := rows(ctx, q, "SELECT patient_id,kind,status,COUNT(*) AS count FROM tasks WHERE "+family+" AND status IN ('pending','review') GROUP BY patient_id,kind,status ORDER BY patient_id,kind,status", source, target)
	if err != nil {
		return nil, err
	}
	bindings, err := rows(ctx, q, "SELECT b.id AS binding_id,u.name AS contact_name,b.relationship FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.patient_id=? AND b.revoked_at IS NULL ORDER BY b.id LIMIT 1001", source)
	if err != nil {
		return nil, err
	}
	conflicts := []string{}
	if len(visits) > 1 {
		conflicts = append(conflicts, "two_open_visits")
	}
	if len(appointments) > 1000 || len(bindings) > 1000 || len(visits) > 1000 {
		conflicts = append(conflicts, "merge_preview_too_large")
	}
	out := map[string]any{"source": a, "target": b, "activeAppointments": appointments, "openVisits": visits, "pendingTaskCounts": tasks, "bindingDecisions": bindings, "conflicts": conflicts}
	raw, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	hash := sha256.Sum256(raw)
	out["reviewToken"] = hex.EncodeToString(hash[:])
	return out, nil
}
func (s *Service) mergePreview(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	if !mergeClaimed(a) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	current, err := receptionStoredActor(r.Context(), tx, a.ID)
	if err != nil || !mergeClaimed(current) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	out, err := mergeReview(r.Context(), tx, r.PathValue("id"), r.URL.Query().Get("targetId"))
	core.Handle(w, r, out, err)
}
func mergeOpenCheck(ctx context.Context, q queryer, source, target string) error {
	var n int
	err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE (patient_id IN "+staffPatientFamily+" OR patient_id IN "+staffPatientFamily+") AND status IN ('waiting','in_room')", source, target).Scan(&n)
	if err != nil {
		return err
	}
	if n > 1 {
		return core.E("merge_two_open_visits", 409)
	}
	return nil
}
