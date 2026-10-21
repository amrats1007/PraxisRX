package operations

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

const followupChains = `WITH RECURSIVE followup_chain(root_id,id) AS (
 SELECT id,id FROM records WHERE kind='followup' AND source_id IS NULL
 UNION SELECT c.root_id,r.id FROM records r JOIN followup_chain c ON r.source_id=c.id
 JOIN records parent ON parent.id=c.id WHERE r.kind='followup' AND r.patient_id=parent.patient_id
), families(root_id,id) AS (
 SELECT id,id FROM patients WHERE canonical_id IS NULL
 UNION SELECT f.root_id,p.id FROM patients p JOIN families f ON p.canonical_id=f.id
)`

// Reception receives the booking projection, never the clinical body or other
// sections of a patient's record. Draft follow-ups become actionable on save.
const followupRequestsSQL = followupChains + `, requests AS (
 SELECT r.id,c.root_id AS root_record_id,r.version AS record_version,
 'doctor_followup' AS source,f.root_id AS patient_id,r.patient_id AS source_patient_id,
 p.name AS patient_name,COALESCE(CAST(n.number AS TEXT),'') AS patient_number,
 COALESCE(r.visit_id,'') AS source_visit_id,r.created_at AS saved_at,
 COALESCE(u.name,'') AS doctor_name,
 trim(COALESCE(json_extract(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.targetDate'),json_extract(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.date'),'')) AS requested_date,
 trim(CASE WHEN json_type(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.type')='text' THEN json_extract(r.body,'$.type') ELSE '' END) AS visit_type,
 COALESCE(json_extract(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.typeNameAr'),'') AS visit_type_name_ar,
 COALESCE(json_extract(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.typeNameEn'),'') AS visit_type_name_en,
 CASE WHEN a.id IS NULL THEN 'pending' ELSE 'booked' END AS booking_status,
 COALESCE(a.id,'') AS appointment_id,COALESCE(a.status,'') AS appointment_status,
 COALESCE(bp.booking_day,'') AS booking_day,bp.booking_order,COALESCE(a.start_at,'') AS appointment_start_at,
 CASE WHEN a.id IS NOT NULL AND (link.requested_date<>trim(COALESCE(json_extract(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.targetDate'),json_extract(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.date'),'')) OR link.visit_type<>trim(COALESCE(json_extract(CASE WHEN json_valid(r.body) THEN r.body ELSE '{}' END,'$.type'),''))) THEN 1 ELSE 0 END AS followup_changed,
 COALESCE(t.normalized_text,'') AS search_text
 FROM followup_chain c JOIN records r ON r.id=c.id
 JOIN families f ON f.id=r.patient_id JOIN patients p ON p.id=f.root_id
 LEFT JOIN patient_numbers n ON n.patient_id=p.id
 LEFT JOIN users u ON u.id=r.created_by LEFT JOIN visits v ON v.id=r.visit_id
 LEFT JOIN patient_search_terms t ON t.patient_id=f.root_id
 LEFT JOIN appointments a ON a.id=(SELECT l.appointment_id FROM appointment_followup_requests l JOIN appointments reserved ON reserved.id=l.appointment_id WHERE l.root_record_id=c.root_id AND reserved.status<>'cancelled' ORDER BY l.created_at DESC,l.appointment_id DESC LIMIT 1)
 LEFT JOIN appointment_followup_requests link ON link.appointment_id=a.id
 LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE r.status IN ('draft','signed') AND (r.visit_id IS NULL OR v.status<>'cancelled')
 AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id AND child.kind='followup')
), ranked_requests AS (
 SELECT requests.*,ROW_NUMBER() OVER (PARTITION BY root_record_id ORDER BY saved_at DESC,id DESC) AS root_rank FROM requests
), valid_requests AS (
 SELECT * FROM ranked_requests WHERE root_rank=1 AND visit_type<>'' AND length(requested_date)=10
 AND requested_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
 AND date(requested_date,'+0 days')=requested_date
)`

func (s *Service) receptionFollowups(w http.ResponseWriter, r *http.Request) {
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	actor := core.ActorFrom(r.Context())
	current, err := receptionStoredActor(r.Context(), tx, actor.ID)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	allowed := false
	for _, permission := range []string{"appointments.read", "appointments.manage", "appointments.create", "appointments.delete", "appointments.review"} {
		if actor.Can(permission) && current.Can(permission) {
			allowed = true
			break
		}
	}
	if !allowed {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	status := r.URL.Query().Get("status")
	if status == "" {
		status = "pending"
	}
	where, args := "1=1", []any{}
	if status != "all" {
		if status != "pending" && status != "booked" {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		where += " AND booking_status=?"
		args = append(args, status)
	}
	if day := r.URL.Query().Get("day"); day != "" {
		if _, err = clinicDay(day); err != nil {
			core.Fail(w, r, err)
			return
		}
		where += " AND requested_date=?"
		args = append(args, day)
	}
	if search := identity.NormalizeSearch(r.URL.Query().Get("search")); search != "" {
		where += " AND (instr(search_text,?)>0 OR instr(patient_number,?)>0 OR instr(lower(patient_name),?)>0)"
		args = append(args, search, search, search)
	}
	out, err := pageRows(w, r, tx, followupRequestsSQL+` SELECT id,root_record_id,record_version,source,patient_id,source_patient_id,patient_name,patient_number,source_visit_id,saved_at,doctor_name,requested_date,visit_type,visit_type_name_ar,visit_type_name_en,booking_status,appointment_id,appointment_status,booking_day,booking_order,appointment_start_at,followup_changed FROM valid_requests WHERE `+where+` ORDER BY CASE WHEN booking_status='pending' THEN 0 ELSE 1 END,requested_date,saved_at,id`, args...)
	for _, row := range out {
		row["followupChanged"] = row["followupChanged"] == int64(1)
	}
	core.Handle(w, r, out, err)
}

func followupBookingSource(ctx context.Context, tx *sql.Tx, in appointmentInput) (map[string]any, error) {
	if in.FollowupRecordID == "" {
		if in.FollowupRecordVersion != 0 {
			return nil, core.E("invalid_input", 400)
		}
		return nil, nil
	}
	if in.FollowupRecordVersion <= 0 {
		return nil, core.E("invalid_input", 400)
	}
	var root string
	err := tx.QueryRowContext(ctx, followupChains+` SELECT root_id FROM followup_chain WHERE id=?`, in.FollowupRecordID).Scan(&root)
	if err == sql.ErrNoRows {
		return nil, core.E("invalid_input", 400)
	}
	if err != nil {
		return nil, err
	}
	row, err := one(ctx, tx, followupRequestsSQL+` SELECT * FROM valid_requests WHERE root_record_id=? ORDER BY saved_at DESC,id DESC LIMIT 1`, root)
	if err != nil {
		var domain *core.Error
		if errors.As(err, &domain) && domain.Code == "not_found" {
			return nil, core.E("conflict", 409)
		}
		return nil, err
	}
	patient, err := canonicalPatient(ctx, tx, in.PatientID)
	if err != nil {
		return nil, err
	}
	if row["patientId"] != patient {
		return nil, core.E("invalid_input", 400)
	}
	if row["id"] != in.FollowupRecordID || row["recordVersion"] != in.FollowupRecordVersion || row["bookingStatus"] != "pending" {
		return nil, core.E("conflict", 409)
	}
	return row, nil
}

func preventDuplicateFollowupRestore(ctx context.Context, tx *sql.Tx, appointment string) error {
	var duplicate bool
	err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM appointment_followup_requests original JOIN appointment_followup_requests other ON other.root_record_id=original.root_record_id JOIN appointments a ON a.id=other.appointment_id WHERE original.appointment_id=? AND other.appointment_id<>? AND a.status<>'cancelled')`, appointment, appointment).Scan(&duplicate)
	if err != nil {
		return err
	}
	if duplicate {
		return core.E("conflict", 409)
	}
	return nil
}
