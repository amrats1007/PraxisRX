package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

type VisitRegistrationInput struct {
	Version              int64   `json:"version"`
	VisitType            string  `json:"visitType"`
	Priority             string  `json:"priority"`
	Source               string  `json:"source"`
	Notes                string  `json:"notes"`
	DoctorNote           *string `json:"doctorNote,omitempty"`
	Reason               string  `json:"reason"`
	PriceAdjustmentMinor *int64  `json:"priceAdjustmentMinor,omitempty"`
	PaymentMode          *string `json:"paymentMode,omitempty"`
	TransferType         string  `json:"transferType,omitempty"`
}

func visitOperatingDay(ctx context.Context, q queryer, id string) (string, error) {
	var day, at string
	if err := q.QueryRowContext(ctx, `SELECT COALESCE((SELECT wd.day FROM visit_lifecycle vl JOIN clinic_workdays wd ON wd.id=vl.workday_id WHERE vl.visit_id=v.id),r.operating_day,''),v.arrived_at FROM visits v LEFT JOIN visit_registration r ON r.visit_id=v.id WHERE v.id=?`, id).Scan(&day, &at); err != nil {
		return "", err
	}
	if day != "" {
		return day, nil
	}
	parsed, err := timeValue(at)
	if err != nil {
		return "", err
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return "", err
	}
	return parsed.In(loc).Format("2006-01-02"), nil
}

// Registration is a sidecar; legacy reads derive the day without creating rows.
func registeredVisitRow(ctx context.Context, q queryer, id string) (map[string]any, error) {
	v, err := visitRow(ctx, q, id)
	if err != nil {
		return nil, err
	}
	reg, err := one(ctx, q, `SELECT COALESCE(r.source,a.source,'walk-in') AS source,COALESCE(r.notes,a.notes,'') AS notes FROM visits v LEFT JOIN visit_registration r ON r.visit_id=v.id LEFT JOIN appointments a ON a.id=v.appointment_id WHERE v.id=?`, id)
	if err != nil {
		return nil, err
	}
	day, err := visitOperatingDay(ctx, q, id)
	if err != nil {
		return nil, err
	}
	reg["operatingDay"] = day
	reg["doctorNote"] = v["doctorNote"]
	v["registration"] = reg
	return v, nil
}
func (s *Service) registration(w http.ResponseWriter, r *http.Request) {
	var in VisitRegistrationInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	ctx := receptionCommandAuthority(r.Context(), a, "queue.manage|visits.manage")
	result, err := s.e.Command(ctx, a, core.Key(r), "visit.registration", id, in, func(tx *sql.Tx) (any, error) {
		if err := s.requireRegistrationAction(ctx, tx, "visit.registration"); err != nil {
			return nil, err
		}
		if in.PriceAdjustmentMinor != nil {
			return nil, core.E("invalid_input", 400)
		}
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		if !req(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if strings.TrimSpace(in.Source) != in.Source || !req(in.Source) || utf8.RuneCountInString(in.Source) > 100 || len(in.Notes) > 10000 || len(in.Reason) > 10000 {
			return nil, core.E("invalid_input", 400)
		}
		old, err := registeredVisitRow(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		note := old["doctorNote"].(string)
		if in.DoctorNote != nil {
			note = *in.DoctorNote
		}
		if err = saveDoctorNote(ctx, tx, "visit", id, in.DoctorNote); err != nil {
			return nil, err
		}
		var entered int
		if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM room_sessions WHERE visit_id=?`, id).Scan(&entered); err != nil {
			return nil, err
		}
		if (old["status"] != "waiting" && old["status"] != "cancelled") || entered > 0 {
			return nil, core.E("visit_not_waiting", 409)
		}
		c, err := schedule(ctx, tx)
		if err != nil {
			return nil, err
		}
		retained, _ := old["visitType"].(string)
		_, _, _, err = retainedVisitPrice(c, in.VisitType, in.Priority, retained)
		if err != nil {
			return nil, err
		}
		policy, err := registrationPolicy(ctx, tx)
		if err != nil {
			return nil, err
		}
		if policy.DisableUrgent && in.Priority == "urgent" {
			return nil, core.E("registration_action_disabled", 409)
		}
		required := old["requirements"]
		if old["visitType"] != in.VisitType {
			required, err = s.requiredFields(ctx, tx, in.VisitType)
			if err != nil {
				return nil, err
			}
		}
		reg := old["registration"].(map[string]any)
		appointment, _ := old["appointmentId"].(string)
		if err = saveRegistrationPayment(ctx, tx, appointment, in.PaymentMode, in.TransferType); err != nil {
			return nil, err
		}
		payment, err := one(ctx, tx, `SELECT v.id`+visitPaymentFields+` FROM visits v WHERE v.id=?`, id)
		if err != nil {
			return nil, err
		}
		before := map[string]any{"visitType": old["visitType"], "priority": old["priority"], "requirements": old["requirements"], "registration": reg}
		after := map[string]any{"visitType": in.VisitType, "priority": in.Priority, "requirements": required, "source": in.Source, "notes": in.Notes, "doctorNote": note}
		for _, field := range []string{"paymentMode", "transferType", "paymentLabelAr", "paymentLabelEn"} {
			before[field], after[field] = old[field], payment[field]
		}
		if err = s.history(ctx, tx, old["patientId"].(string), map[string]any{"action": "visit_registration", "visitId": id, "reason": in.Reason, "before": before, "after": after}); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES(?,?,?,?) ON CONFLICT(visit_id) DO UPDATE SET source=excluded.source,notes=excluded.notes`, id, reg["operatingDay"], in.Source, in.Notes); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE visits SET visit_type=?,priority=?,requirements=?,version=version+1 WHERE id=?`, in.VisitType, in.Priority, core.JSON(required), id); err != nil {
			return nil, err
		}
		return registeredVisitRow(ctx, tx, id)
	})
	handleOperationCommandResult(w, r, "visit.registration", result, err)
}
func (s *Service) carryForward(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64  `json:"version"`
		Reason  string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "visit.carry_forward", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		if !req(in.Reason) || len(in.Reason) > 10000 {
			return nil, core.E("reason_required", 400)
		}
		old, err := registeredVisitRow(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if old["status"] != "waiting" {
			return nil, core.E("visit_not_waiting", 409)
		}
		day, err := s.queueDay(ctx, tx)
		if err != nil {
			return nil, err
		}
		reg := old["registration"].(map[string]any)
		if reg["operatingDay"].(string) >= day {
			return nil, core.E("visit_operating_day_mismatch", 409)
		}
		cohort, err := s.currentQueue(ctx, tx)
		if err != nil {
			return nil, err
		}
		var order int64 = 1
		for _, v := range cohort {
			if v["id"] == id {
				continue
			}
			if n := v["queueOrder"].(int64) + 1; n > order {
				order = n
			}
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES(?,?,?,?) ON CONFLICT(visit_id) DO UPDATE SET operating_day=excluded.operating_day`, id, day, reg["source"], reg["notes"]); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE visits SET queue_order=?,version=version+1 WHERE id=?`, order, id); err != nil {
			return nil, err
		}
		if err = s.history(ctx, tx, old["patientId"].(string), map[string]any{"action": "visit_carry_forward", "visitId": id, "oldOperatingDay": reg["operatingDay"], "operatingDay": day, "reason": in.Reason}); err != nil {
			return nil, err
		}
		if err = s.recordQueueOverride(ctx, tx, id, old["queueOrder"].(int64), order, in.Reason); err != nil {
			return nil, err
		}
		return registeredVisitRow(ctx, tx, id)
	})
}

// The status derives exclusively from the visit's saved requirements and actual intake.
func (s *Service) preparationStatus(ctx context.Context, q queryer, id string) (string, error) {
	status, _, err := s.preparationReadiness(ctx, q, id)
	return status, err
}

func (s *Service) preparationReadiness(ctx context.Context, q queryer, id string) (string, bool, error) {
	var required, body, complaint string
	if err := q.QueryRowContext(ctx, `SELECT requirements,observations,chief_complaint FROM visits WHERE id=?`, id).Scan(&required, &body, &complaint); err != nil {
		return "", false, err
	}
	var keys []string
	var values map[string]Measurement
	if json.Unmarshal([]byte(required), &keys) != nil || json.Unmarshal([]byte(body), &values) != nil {
		return "", false, core.E("invalid_intake", 409)
	}
	valid := s.validateMeasurements(values) == nil
	complete := valid && intakeRequirementsMet(keys, values, complaint, roomEntryIntakePolicy{})
	if complete {
		return "complete", true, nil
	}
	canEnterRoom := false
	if valid {
		policy, err := loadRoomEntryIntakePolicy(ctx, q)
		if err != nil {
			return "", false, err
		}
		canEnterRoom = intakeRequirementsMet(keys, values, complaint, policy)
	}
	if !req(complaint) && len(values) == 0 {
		return "not_started", canEnterRoom, nil
	}
	return "incomplete", canEnterRoom, nil
}

const preparationPermission = "queue.read|queue.manage|visits.manage|visits.intake|results.capture|payments.record|refunds.request|refunds.approve|refunds.execute|reports.read|clinical.read|clinical.write"

func (s *Service) preparation(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	a := core.ActorFrom(ctx)
	if err := s.e.SyncWorkday(ctx); err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.e.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	current, err := receptionStoredActor(ctx, tx, a.ID)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	// Intersect claimed and stored rights, including per-field projection rights.
	perms := []string{}
	for _, p := range strings.Split(core.ReadPermissionEntry(preparationPermission), "|") {
		if a.Can(p) && current.Can(p) {
			perms = append(perms, p)
		}
	}
	if a.Can("patients.read") && current.Can("patients.read") {
		perms = append(perms, "patients.read")
	}
	a.Permissions = perms
	if !canAny(a, core.ReadPermissionEntry(preparationPermission)) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	day, start, next, err := s.operatingWindow(ctx, tx)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	loc := start.Location()
	args := append(receptionCandidateArgs(day, start, next, false), r.PathValue("id"))
	rs, err := tx.QueryContext(ctx, receptionCandidates+` WHERE c.visit_id=? AND c.status IN ('waiting','in_room','post_consultation','cancelled')`, args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	var row ReceptionRow
	if rs.Next() {
		row, _, err = scanReceptionRow(rs, loc)
	} else {
		err = rs.Err()
		if err == nil {
			err = core.E("not_found", 404)
		}
	}
	rs.Close()
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = s.receptionFinanceTx(ctx, tx, a, &row); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = addReceptionNationalIDs(ctx, tx, a, []*ReceptionRow{&row}); err != nil {
		core.Fail(w, r, err)
		return
	}
	out := map[string]any{"visit": row}
	var roomEntries int
	if receptionQueueManage(a) || receptionPreparationRead(a) {
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM room_sessions WHERE visit_id=?", row.VisitID).Scan(&roomEntries); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	if receptionQueueManage(a) {
		out["registrationEditable"] = (row.Status == "waiting" || row.Status == "cancelled") && roomEntries == 0
		warnings, warningErr := s.roomEntryWarnings(ctx, tx, row.VisitID, row.Status)
		if warningErr != nil {
			core.Fail(w, r, warningErr)
			return
		}
		out["entryWarnings"] = warnings
	}
	if receptionPreparationRead(a) {
		v, err := visitRow(ctx, tx, row.VisitID)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		// Keep preparation and registration on the same closed projection,
		// including unsaved system definitions when configuration is absent.
		definitions, err := intakeFields(ctx, tx)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		out["intake"] = map[string]any{"version": v["version"], "chiefComplaint": v["chiefComplaint"], "observations": v["observations"], "observationHistory": v["observationHistory"], "requirements": v["requirements"], "fields": definitions, "clinicalCorrectionRequired": roomEntries > 0}
	}
	if row.Readiness.Payment != nil {
		out["payment"] = row.Readiness.Payment
	}
	if err = tx.Commit(); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, out)
}
