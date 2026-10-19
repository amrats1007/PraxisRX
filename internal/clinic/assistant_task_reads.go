package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http"
	"strings"
	"time"
)

// This projection belongs to task owners. It contains only the released task's
// narrow coordination source; it never reads a general patient/clinical file.
const assistantTaskSelect = `SELECT t.*,p.name AS patient_name,` + identity.PatientNumberFields + `,h.source_patient_id,h.source_visit_id,h.record_id AS source_record_id,h.source_snapshot,
 r.signed_by AS review_signed_by,r.signed_at AS review_signed_at,r.body AS review_source_body,u.name AS doctor_name
 FROM tasks t JOIN patients p ON p.id=t.patient_id
 LEFT JOIN task_booking_history h ON h.task_id=t.id AND h.event='created' AND h.source_patient_id=t.patient_id AND h.source_visit_id=t.visit_id AND h.record_id=t.record_id
 LEFT JOIN records r ON t.kind='followup_review' AND r.id=t.record_id AND r.patient_id=t.patient_id AND r.visit_id=t.visit_id AND r.kind='followup' AND r.status='signed'
 LEFT JOIN users u ON u.id=COALESCE(json_extract(h.source_snapshot,'$.signedBy'),r.signed_by)`
const assistantDueDate = `COALESCE(json_extract(h.source_snapshot,'$.targetDate'),json_extract(t.body,'$.targetDate'),json_extract(t.body,'$.date'),'')`

func taskReadAllowed(r *http.Request) error {
	a := core.ActorFrom(r.Context())
	if a.Portal != "staff" || !core.CanAny(a, core.ReadPermissionEntry("tasks.manage")) {
		return core.E("forbidden", 403)
	}
	return nil
}
func (s *Service) listAssistantTasks(w http.ResponseWriter, r *http.Request) {
	if err := taskReadAllowed(r); err != nil {
		core.Fail(w, r, err)
		return
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	where, args := "1=1", []any{}
	for _, field := range []string{"patientId", "visitId"} {
		if value := r.URL.Query().Get(field); value != "" {
			if field == "patientId" {
				root, err := staffFamilyRoot(r.Context(), s.E.DB, value)
				if err != nil {
					core.Fail(w, r, err)
					return
				}
				value = root
				where += " AND t.patient_id IN " + staffPatientFamily
			} else {
				where += " AND t.visit_id=?"
			}
			args = append(args, value)
		}
	}
	if status := r.URL.Query().Get("status"); status != "" {
		switch status {
		case "pending", "completed", "declined", "cancelled":
		default:
			core.Fail(w, r, core.E("invalid_task_status", 400))
			return
		}
		where += " AND t.status=?"
		args = append(args, status)
	}
	if kind := r.URL.Query().Get("kind"); kind != "" {
		if len(kind) > 100 || strings.TrimSpace(kind) != kind {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		where += " AND t.kind=?"
		args = append(args, kind)
	}
	if due := r.URL.Query().Get("due"); due != "" {
		loc, _ := time.LoadLocation("Africa/Cairo")
		today := s.E.Now().In(loc).Format("2006-01-02")
		switch due {
		case "overdue":
			where += " AND " + assistantDueDate + "<?"
		case "today":
			where += " AND " + assistantDueDate + "=?"
		case "upcoming":
			where += " AND " + assistantDueDate + ">?"
		default:
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		where += " AND " + assistantDueDate + " GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND strftime('%Y-%m-%d'," + assistantDueDate + ")=" + assistantDueDate
		args = append(args, today)
	}
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	args = append(args, limit+1, offset)
	out, err := rows(r.Context(), tx, assistantTaskSelect+" WHERE "+where+" ORDER BY t.created_at DESC,t.id DESC LIMIT ? OFFSET ?", args...)
	if err == nil {
		for _, task := range out {
			if err = s.projectAssistantTask(r.Context(), tx, task); err != nil {
				break
			}
		}
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	core.ReplyPage(w, limit, offset, out)
}
func (s *Service) projectAssistantTask(ctx context.Context, tx *sql.Tx, task map[string]any) error {
	source := map[string]any{}
	if raw, ok := task["sourceSnapshot"].(string); ok && raw != "" {
		json.Unmarshal([]byte(raw), &source)
		source["patientId"] = task["sourcePatientId"]
		source["visitId"] = task["sourceVisitId"]
		source["recordId"] = task["sourceRecordId"]
	} else if task["kind"] == "followup_review" && task["reviewSignedAt"] != nil {
		if raw, ok := task["reviewSourceBody"].(string); ok {
			var body map[string]any
			json.Unmarshal([]byte(raw), &body)
			for _, field := range []string{"type", "targetDate", "timeframe", "instructions"} {
				source[field] = body[field]
			}
			if source["targetDate"] == nil {
				source["targetDate"] = body["date"]
			}
			source["patientId"] = task["patientId"]
			source["visitId"] = task["visitId"]
			source["recordId"] = task["recordId"]
			source["signedBy"] = task["reviewSignedBy"]
			source["signedAt"] = task["reviewSignedAt"]
		}
	}
	if len(source) > 0 {
		source["doctorName"] = task["doctorName"]
		task["source"] = source
	}
	for _, field := range []string{"sourceSnapshot", "sourcePatientId", "sourceVisitId", "sourceRecordId", "reviewSignedBy", "reviewSignedAt", "reviewSourceBody", "doctorName"} {
		delete(task, field)
	}
	owner, err := s.assistantTaskHistoryOwner(ctx, tx, task)
	if err != nil {
		return err
	}
	task["historyTaskId"] = owner
	task["bookingEligible"] = false
	if task["kind"] == "followup" && task["status"] == "pending" {
		_, sourceErr := s.FollowupTaskTx(ctx, tx, task["id"].(string), task["version"].(int64))
		if sourceErr == nil {
			task["bookingEligible"] = true
		} else {
			var domain *core.Error
			if !errors.As(sourceErr, &domain) || domain.Status >= 500 {
				return sourceErr
			}
		}
	}
	links, err := rows(ctx, tx, `SELECT a.id,a.patient_id,a.start_at,a.end_at,a.status,a.version,bp.booking_day,bp.booking_order FROM task_appointments ta JOIN appointments a ON a.id=ta.appointment_id AND a.patient_id=ta.appointment_patient_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE ta.task_id=? AND ta.active=1`, owner)
	if err != nil {
		return err
	}
	if len(links) == 1 {
		task["activeAppointment"] = links[0]
	}
	return nil
}

// A review task may refer to its predecessor's booking. Only a real historical
// link with the same original source and canonical child can establish that.
func (s *Service) assistantTaskHistoryOwner(ctx context.Context, tx *sql.Tx, task map[string]any) (string, error) {
	owner := task["id"].(string)
	if task["kind"] != "followup_review" {
		return owner, nil
	}
	body, ok := task["body"].(map[string]any)
	if !ok {
		return owner, nil
	}
	previous, record, appointment := textField(body, "previousTaskId"), textField(body, "previousRecordId"), textField(body, "appointmentId")
	if previous == "" || record == "" || appointment == "" {
		return owner, nil
	}
	var patient, visit string
	err := tx.QueryRowContext(ctx, `SELECT ta.source_patient_id,ta.source_visit_id FROM task_appointments ta JOIN task_booking_history h ON h.task_id=ta.task_id AND h.event='created' AND h.record_id=ta.record_id AND h.source_patient_id=ta.source_patient_id AND h.source_visit_id=ta.source_visit_id WHERE ta.task_id=? AND ta.record_id=? AND ta.appointment_id=?`, previous, record, appointment).Scan(&patient, &visit)
	if errors.Is(err, sql.ErrNoRows) {
		return owner, nil
	}
	if err != nil {
		return "", err
	}
	if visit != task["visitId"] {
		return owner, nil
	}
	original, err := identity.CanonicalPatient(ctx, tx, patient)
	if err != nil {
		return "", err
	}
	current, err := identity.CanonicalPatient(ctx, tx, task["patientId"].(string))
	if err != nil {
		return "", err
	}
	if original != current {
		return owner, nil
	}
	return previous, nil
}
func (s *Service) assistantTaskDetail(w http.ResponseWriter, r *http.Request) {
	if err := taskReadAllowed(r); err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	task, err := one(r.Context(), tx, assistantTaskSelect+" WHERE t.id=?", r.PathValue("id"))
	if err == nil {
		err = s.projectAssistantTask(r.Context(), tx, task)
	}
	core.Handle(w, r, task, err)
}
func (s *Service) assistantTaskHistory(w http.ResponseWriter, r *http.Request) {
	if err := taskReadAllowed(r); err != nil {
		core.Fail(w, r, err)
		return
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	task, err := one(r.Context(), tx, "SELECT * FROM tasks WHERE id=?", r.PathValue("id"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	owner, err := s.assistantTaskHistoryOwner(r.Context(), tx, task)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out, err := rows(r.Context(), tx, `SELECT h.id,h.task_version,h.event,h.source_patient_id,h.source_visit_id,h.record_id,h.review_record_id,h.reason,h.created_at,h.appointment_id,a.status AS appointment_status,a.start_at AS appointment_start_at,bp.booking_day AS appointment_booking_day,bp.booking_order AS appointment_booking_order FROM task_booking_history h LEFT JOIN appointments a ON a.id=h.appointment_id AND a.patient_id=h.appointment_patient_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE h.task_id=? ORDER BY h.created_at DESC,h.id DESC LIMIT ? OFFSET ?`, owner, limit+1, offset)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	core.ReplyPage(w, limit, offset, out)
}
