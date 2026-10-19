package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"time"
)

type FollowupTask struct {
	TaskID       string `json:"taskId"`
	PatientID    string `json:"patientId"`
	VisitID      string `json:"visitId"`
	RecordID     string `json:"recordId"`
	TargetDate   string `json:"targetDate"`
	Timeframe    string `json:"timeframe"`
	Instructions string `json:"instructions"`
	Version      int64  `json:"version"`
}
type followupSnapshot struct {
	Type         string `json:"type"`
	TargetDate   string `json:"targetDate"`
	Timeframe    string `json:"timeframe"`
	Instructions string `json:"instructions"`
	SignedBy     string `json:"signedBy"`
	SignedAt     string `json:"signedAt"`
}

func followupProjection(raw string) (followupSnapshot, error) {
	var body map[string]any
	if json.Unmarshal([]byte(raw), &body) != nil {
		return followupSnapshot{}, core.E("followup_source_required", 409)
	}
	date := textField(body, "targetDate")
	if date == "" {
		date = textField(body, "date")
	}
	value := followupSnapshot{Type: textField(body, "type"), TargetDate: date, Timeframe: textField(body, "timeframe"), Instructions: textField(body, "instructions")}
	if !required(value.Type) || !required(value.Instructions) || (!clinicalDate(value.TargetDate) && !required(value.Timeframe)) {
		return value, core.E("followup_source_required", 409)
	}
	return value, nil
}

// A recommendation revision family can have two independently created drafts.
// Causal signed descendants supersede ancestors even across unsigned bridges;
// among signed leaves the latest exact signature time, then ID, wins.
const followupFamilyCTE = `WITH RECURSIVE parents(id,source_id) AS(
 SELECT id,source_id FROM records WHERE id=?
 UNION SELECT r.id,r.source_id FROM records r JOIN parents p ON r.id=p.source_id
 ), family(id) AS(SELECT id FROM parents WHERE source_id IS NULL UNION SELECT r.id FROM records r JOIN family f ON r.source_id=f.id) `

func currentFollowupRecordTx(ctx context.Context, tx *sql.Tx, record string) (string, error) {
	candidates, err := rows(ctx, tx, followupFamilyCTE+`SELECT r.id,r.signed_at FROM records r WHERE r.id IN(SELECT id FROM family) AND r.status='signed'
 AND NOT EXISTS(WITH RECURSIVE descendants(id,status) AS(SELECT id,status FROM records WHERE source_id=r.id UNION SELECT child.id,child.status FROM records child JOIN descendants d ON child.source_id=d.id) SELECT 1 FROM descendants WHERE status='signed')`, record)
	if err != nil {
		return "", err
	}
	var current string
	var latest time.Time
	for _, candidate := range candidates {
		stamp, ok := candidate["signedAt"].(string)
		if !ok {
			return "", core.E("followup_source_required", 409)
		}
		parsed, err := parseTime(stamp)
		if err != nil {
			return "", core.E("followup_source_required", 409)
		}
		id := candidate["id"].(string)
		if current == "" || parsed.After(latest) || parsed.Equal(latest) && id > current {
			current, latest = id, parsed
		}
	}
	if current == "" {
		return "", core.E("followup_source_required", 409)
	}
	return current, nil
}

func (s *Service) cancelFollowupHistoryTx(ctx context.Context, tx *sql.Tx, task, newRecord, reason string) error {
	return s.followupDispositionHistoryTx(ctx, tx, task, newRecord, "task_cancelled", reason)
}

// Closing coordination with a reason does not create a booking or require a
// currently bookable source. Legacy generic followup tasks retain that closure
// path; owned coordination additionally records its immutable original history.
func (s *Service) followupDispositionHistoryTx(ctx context.Context, tx *sql.Tx, task, newRecord, event, reason string) error {
	var f FollowupTask
	var snapshotRaw string
	err := tx.QueryRowContext(ctx, `SELECT t.id,h.source_patient_id,h.source_visit_id,h.record_id,t.version,h.source_snapshot FROM tasks t JOIN task_booking_history h ON h.task_id=t.id AND h.event='created' WHERE t.id=?`, task).Scan(&f.TaskID, &f.PatientID, &f.VisitID, &f.RecordID, &f.Version, &snapshotRaw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var snapshot followupSnapshot
	if json.Unmarshal([]byte(snapshotRaw), &snapshot) != nil {
		return core.E("followup_source_required", 409)
	}
	return s.taskBookingHistoryTx(ctx, tx, f, event, "", "", newRecord, reason, snapshot)
}

// Current source and immutable origin validation is read-only and independent
// of the task's fresh version/status. A successful command changes those itself.
func (s *Service) followupSourceTx(ctx context.Context, tx *sql.Tx, id string) (FollowupTask, string, followupSnapshot, error) {
	var f FollowupTask
	var status, kind, body, originPatient, originVisit, originRecord, originBody string
	err := tx.QueryRowContext(ctx, `SELECT t.id,t.patient_id,coalesce(t.visit_id,''),coalesce(t.record_id,''),t.version,t.status,t.kind,t.body,h.source_patient_id,h.source_visit_id,h.record_id,h.source_snapshot
 FROM tasks t JOIN task_booking_history h ON h.task_id=t.id AND h.event='created' WHERE t.id=?`, id).Scan(&f.TaskID, &f.PatientID, &f.VisitID, &f.RecordID, &f.Version, &status, &kind, &body, &originPatient, &originVisit, &originRecord, &originBody)
	if errors.Is(err, sql.ErrNoRows) {
		return f, status, followupSnapshot{}, core.E("followup_source_required", 409)
	}
	if err != nil {
		return f, status, followupSnapshot{}, err
	}
	if kind != "followup" || f.PatientID != originPatient || f.VisitID != originVisit || f.RecordID != originRecord || f.VisitID == "" {
		return f, status, followupSnapshot{}, core.E("followup_source_required", 409)
	}
	var rp, rv, rkind, rstatus, rbody, signedBy, signedAt, visitPatient string
	var signer, exited, successors int
	err = tx.QueryRowContext(ctx, `SELECT r.patient_id,coalesce(r.visit_id,''),r.kind,r.status,r.body,coalesce(r.signed_by,''),coalesce(r.signed_at,''),v.patient_id,
 (SELECT COUNT(*) FROM users WHERE id=r.signed_by AND portal='staff'),
 (SELECT COUNT(*) FROM room_sessions WHERE visit_id=r.visit_id AND exited_at IS NOT NULL),
 (WITH RECURSIVE descendants(id,status) AS(SELECT id,status FROM records WHERE source_id=r.id UNION SELECT child.id,child.status FROM records child JOIN descendants d ON child.source_id=d.id) SELECT COUNT(*) FROM descendants WHERE status='signed')
 FROM records r JOIN visits v ON v.id=r.visit_id WHERE r.id=?`, f.RecordID).Scan(&rp, &rv, &rkind, &rstatus, &rbody, &signedBy, &signedAt, &visitPatient, &signer, &exited, &successors)
	if errors.Is(err, sql.ErrNoRows) {
		return f, status, followupSnapshot{}, core.E("followup_source_required", 409)
	}
	if err != nil {
		return f, status, followupSnapshot{}, err
	}
	if rp != f.PatientID || rv != f.VisitID || visitPatient != f.PatientID || rkind != "followup" || rstatus != "signed" || signedBy == "" || signedAt == "" || signer != 1 || exited == 0 || successors > 0 {
		return f, status, followupSnapshot{}, core.E("followup_source_required", 409)
	}
	current, err := currentFollowupRecordTx(ctx, tx, f.RecordID)
	if err != nil {
		return f, status, followupSnapshot{}, err
	}
	if current != f.RecordID {
		return f, status, followupSnapshot{}, core.E("followup_source_required", 409)
	}
	projection, err := followupProjection(rbody)
	if err != nil {
		return f, status, projection, err
	}
	projection.SignedBy, projection.SignedAt = signedBy, signedAt
	var original, taskBody followupSnapshot
	if json.Unmarshal([]byte(originBody), &original) != nil || json.Unmarshal([]byte(body), &taskBody) != nil || projection != original || taskBody != original {
		return f, status, projection, core.E("followup_source_required", 409)
	}
	f.TargetDate, f.Timeframe, f.Instructions = projection.TargetDate, projection.Timeframe, projection.Instructions
	return f, status, projection, nil
}

// AuthorizeTaskBookingTx rechecks current source and the submitted action's own
// trusted historical link before either mutation or cache. It never writes.
func (s *Service) AuthorizeTaskBookingTx(ctx context.Context, tx *sql.Tx, id string, submittedVersion int64) error {
	f, status, _, err := s.followupSourceTx(ctx, tx, id)
	if err != nil {
		return err
	}

	link, found, err := s.taskBookingLinkTx(ctx, tx, id, submittedVersion, "")
	if err != nil {
		return err
	}
	if !found {
		// Missing history for an already advanced version cannot authorize an old
		// receipt. A NEW current-version key after reopening remains eligible.
		if f.Version != submittedVersion {
			return core.E("task_booking_review_required", 409)
		}
		return nil
	}
	if link.Active != 1 || link.AppointmentStatus == "cancelled" || status != "completed" {
		return core.E("task_booking_review_required", 409)
	}

	return nil
}

type followupBookingLink struct {
	Task                                                 FollowupTask
	AppointmentID, AppointmentPatient, AppointmentStatus string
	Active                                               int
	Snapshot                                             followupSnapshot
}

// Link authority comes from the booked history tied to the submitted original
// task version, cross-checked against the created origin, current link and exact
// actual appointment. Arbitrary result JSON and cache bodies are never authority.
func (s *Service) taskBookingLinkTx(ctx context.Context, tx *sql.Tx, task string, version int64, appointment string) (followupBookingLink, bool, error) {
	var link followupBookingLink
	where, args := "h.task_id=? AND h.task_version=?", []any{task, version}
	linkedWhere, linkedArgs := "task_id=? AND task_version=?", []any{task, version}
	if appointment != "" {
		where, args = "h.appointment_id=?", []any{appointment}
		linkedWhere, linkedArgs = "appointment_id=?", []any{appointment}
	}
	var sourcePatient, sourceVisit, record, snapshot, origin string
	var lp, lv, lr, la, lpatient, lactor, hactor, actualPatient, actualActor string
	err := tx.QueryRowContext(ctx, `SELECT h.task_id,h.source_patient_id,h.source_visit_id,h.record_id,coalesce(t.version,0),h.appointment_id,h.appointment_patient_id,h.actor_id,h.source_snapshot,
 coalesce(o.source_patient_id,''),coalesce(o.source_visit_id,''),coalesce(o.record_id,''),coalesce(o.source_snapshot,''),
 coalesce(l.source_patient_id,''),coalesce(l.source_visit_id,''),coalesce(l.record_id,''),coalesce(l.appointment_id,''),coalesce(l.appointment_patient_id,''),coalesce(l.booking_actor_id,''),coalesce(l.active,-1),
 coalesce(a.patient_id,''),coalesce(a.actor_id,''),coalesce(a.status,'')
 FROM task_booking_history h LEFT JOIN task_booking_history o ON o.task_id=h.task_id AND o.event='created'
 LEFT JOIN tasks t ON t.id=h.task_id LEFT JOIN task_appointments l ON l.task_id=h.task_id AND l.task_version=h.task_version
 LEFT JOIN appointments a ON a.id=l.appointment_id WHERE h.event='booked' AND `+where, args...).Scan(
		&link.Task.TaskID, &link.Task.PatientID, &link.Task.VisitID, &link.Task.RecordID, &link.Task.Version, &link.AppointmentID, &link.AppointmentPatient, &hactor, &snapshot,
		&sourcePatient, &sourceVisit, &record, &origin, &lp, &lv, &lr, &la, &lpatient, &lactor, &link.Active, &actualPatient, &actualActor, &link.AppointmentStatus)
	if errors.Is(err, sql.ErrNoRows) {
		var dangling int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM task_appointments WHERE "+linkedWhere, linkedArgs...).Scan(&dangling); err != nil {
			return link, false, err
		}
		if dangling > 0 {
			return link, false, core.E("task_booking_review_required", 409)
		}
		return link, false, nil
	}
	if err != nil {
		return link, false, err
	}
	if link.Task.Version < 1 || link.Task.PatientID != sourcePatient || link.Task.VisitID != sourceVisit || link.Task.RecordID != record || snapshot != origin ||
		lp != sourcePatient || lv != sourceVisit || lr != record || la != link.AppointmentID || lpatient != link.AppointmentPatient || lactor != hactor || actualPatient != lpatient || actualActor != lactor || link.Active < 0 ||
		json.Unmarshal([]byte(snapshot), &link.Snapshot) != nil {
		return link, true, core.E("task_booking_review_required", 409)
	}
	sourceRoot, err := identity.CanonicalPatient(ctx, tx, sourcePatient)
	if err != nil {
		return link, true, core.E("task_booking_review_required", 409)
	}
	bookedRoot, err := identity.CanonicalPatient(ctx, tx, actualPatient)
	if err != nil || sourceRoot != bookedRoot {
		return link, true, core.E("task_booking_review_required", 409)
	}
	return link, true, nil
}

func (s *Service) FollowupTaskTx(ctx context.Context, tx *sql.Tx, id string, version int64) (FollowupTask, error) {
	f, status, _, err := s.followupSourceTx(ctx, tx, id)
	if err != nil {
		return f, err
	}
	if f.Version != version {
		return f, core.E("conflict", 409)
	}
	if status != "pending" {
		return f, core.E("task_booking_review_required", 409)
	}
	var active int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM task_appointments WHERE task_id=? AND active=1", id).Scan(&active); err != nil {
		return f, err
	}
	if active != 0 {
		return f, core.E("task_booking_review_required", 409)
	}
	return f, nil
}
func (s *Service) taskBookingHistoryTx(ctx context.Context, tx *sql.Tx, f FollowupTask, event, appointment, appointmentPatient, reviewRecord, reason string, snapshot followupSnapshot) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO task_booking_history(id,task_id,task_version,event,source_patient_id,source_visit_id,record_id,source_snapshot,appointment_id,appointment_patient_id,review_record_id,reason,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, core.ID(), f.TaskID, f.Version, event, f.PatientID, f.VisitID, f.RecordID, core.JSON(snapshot), nullable(appointment), appointmentPatient, reviewRecord, reason, core.ActorFrom(ctx).ID, s.stamp())
	return err
}
func (s *Service) CompleteTaskBookingTx(ctx context.Context, tx *sql.Tx, id, appointment string) error {
	f, status, snapshot, err := s.followupSourceTx(ctx, tx, id)
	if err != nil {
		return err
	}
	if status != "pending" {
		return core.E("task_booking_review_required", 409)
	}
	var patient, actor, portal, apStatus string
	err = tx.QueryRowContext(ctx, "SELECT a.patient_id,a.actor_id,u.portal,a.status FROM appointments a JOIN users u ON u.id=a.actor_id WHERE a.id=?", appointment).Scan(&patient, &actor, &portal, &apStatus)
	if err != nil {
		return err
	}
	if portal != "staff" || actor != core.ActorFrom(ctx).ID || apStatus != "scheduled" {
		return core.E("task_booking_review_required", 409)
	}
	sourceRoot, err := identity.CanonicalPatient(ctx, tx, f.PatientID)
	if err != nil {
		return err
	}
	bookedRoot, err := identity.CanonicalPatient(ctx, tx, patient)
	if err != nil {
		return err
	}
	if sourceRoot != bookedRoot {
		return core.E("task_booking_review_required", 409)
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO task_appointments(id,task_id,task_version,source_patient_id,source_visit_id,record_id,appointment_id,appointment_patient_id,booking_actor_id,active,created_at) VALUES(?,?,?,?,?,?,?,?,?,1,?)`, core.ID(), id, f.Version, f.PatientID, f.VisitID, f.RecordID, appointment, patient, actor, s.stamp())
	if err != nil {
		return err
	}
	if err = s.taskBookingHistoryTx(ctx, tx, f, "booked", appointment, patient, "", "", snapshot); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `UPDATE tasks SET status='completed',result=?,reason='',completed_by=?,completed_at=?,version=version+1 WHERE id=? AND version=? AND status='pending'`, core.JSON(map[string]string{"appointmentId": appointment}), actor, s.stamp(), id, f.Version)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return core.E("conflict", 409)
	}
	// Engine emits task.book. This same transaction also invalidates authorized
	// appointment and queue readers who do not have tasks.manage.
	_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), actor, "appointment.book", appointment, s.stamp())
	return err
}

// emitFollowupCoordination keeps one coordination per exact signed source. A
// signed replacement with an existing booking creates review, not a new booking.
func emitFollowupCoordination(ctx context.Context, tx *sql.Tx, e *core.Engine, a core.Actor, patient, visit, record string, body map[string]any) error {

	current, err := currentFollowupRecordTx(ctx, tx, record)
	if err != nil {
		return err
	}
	if current != record {
		return nil
	}
	snapshot, err := followupProjection(core.JSON(body))
	if err != nil {
		return err
	}
	if err = tx.QueryRowContext(ctx, "SELECT coalesce(signed_by,''),coalesce(signed_at,'') FROM records WHERE id=? AND status='signed'", record).Scan(&snapshot.SignedBy, &snapshot.SignedAt); err != nil {
		return err
	}
	if snapshot.SignedBy == "" || snapshot.SignedAt == "" {
		return core.E("followup_source_required", 409)
	}
	s := New(e)
	ctx = core.WithActor(ctx, a)
	pending, err := rows(ctx, tx, followupFamilyCTE+`SELECT id FROM tasks WHERE record_id IN(SELECT id FROM family) AND record_id<>? AND kind IN('followup','followup_review') AND status='pending'`, record, record)
	if err != nil {
		return err
	}
	for _, task := range pending {
		id := task["id"].(string)
		reason := "Superseded by current signed follow-up recommendation"
		if err = s.cancelFollowupHistoryTx(ctx, tx, id, record, reason); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE tasks SET status='cancelled',reason=?,completed_by=?,completed_at=?,version=version+1 WHERE id=? AND status='pending'", reason, a.ID, core.Time(e.Now()), id); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), a.ID, "task.cancel", id, core.Time(e.Now())); err != nil {
			return err
		}
	}
	histories, err := rows(ctx, tx, followupFamilyCTE+`SELECT task_id,task_version FROM task_booking_history WHERE event='booked' AND record_id IN(SELECT id FROM family) AND record_id<>?`, record, record)
	if err != nil {
		return err
	}
	linked := []map[string]any{}
	for _, history := range histories {
		link, found, err := s.taskBookingLinkTx(ctx, tx, history["taskId"].(string), history["taskVersion"].(int64), "")
		if err != nil {
			return err
		}
		if !found {
			return core.E("task_booking_review_required", 409)
		}
		if link.Active == 0 || link.AppointmentStatus == "cancelled" {
			continue
		}
		if link.Task.PatientID != patient || link.Task.VisitID != visit {
			return core.E("followup_source_required", 409)
		}
		linked = append(linked, map[string]any{"taskId": link.Task.TaskID, "appointmentId": link.AppointmentID, "appointmentPatientId": link.AppointmentPatient, "sourcePatientId": link.Task.PatientID, "sourceVisitId": link.Task.VisitID, "recordId": link.Task.RecordID, "taskVersion": history["taskVersion"], "sourceSnapshot": core.JSON(link.Snapshot)})
	}
	if len(linked) > 1 {
		return core.E("task_booking_review_required", 409)
	}

	if len(linked) > 0 {
		for _, old := range linked {
			f := FollowupTask{TaskID: old["taskId"].(string), PatientID: old["sourcePatientId"].(string), VisitID: old["sourceVisitId"].(string), RecordID: old["recordId"].(string), Version: old["taskVersion"].(int64)}
			var original followupSnapshot
			if json.Unmarshal([]byte(old["sourceSnapshot"].(string)), &original) != nil {
				return core.E("followup_source_required", 409)
			}
			if err = s.followupReviewTx(ctx, tx, f, old["appointmentId"].(string), old["appointmentPatientId"].(string), record, patient, visit, snapshot, "Signed follow-up recommendation replaced"); err != nil {
				return err
			}
			var exists int
			if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM task_booking_history WHERE task_id=? AND event='source_review' AND review_record_id=?", f.TaskID, record).Scan(&exists); err != nil {
				return err
			}
			if exists == 0 {
				if err = s.taskBookingHistoryTx(ctx, tx, f, "source_review", old["appointmentId"].(string), old["appointmentPatientId"].(string), record, "Signed follow-up recommendation replaced", original); err != nil {
					return err
				}
			}
		}
		return nil
	}
	title := "تنسيق موعد المتابعة"
	if explicit, ok := body["postTask"].(map[string]any); ok && textField(explicit, "kind") == "followup" && required(textField(explicit, "title")) {
		title = textField(explicit, "title")
	}
	id := core.ID()
	result, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO tasks(id,patient_id,visit_id,record_id,title,kind,body,created_at) VALUES(?,?,?,?,?,'followup',?,?)", id, patient, visit, record, title, core.JSON(snapshot), core.Time(e.Now()))
	if err != nil {
		return err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return err
	}
	// Existing legacy same-source tasks are normalized only by an explicit source
	// emission command. Reads never synthesize or silently mutate a task.
	if changed == 0 {
		if err = tx.QueryRowContext(ctx, "SELECT id FROM tasks WHERE record_id=? AND kind='followup'", record).Scan(&id); err != nil {
			return err
		}
	}
	var origin int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM task_booking_history WHERE task_id=? AND event='created'", id).Scan(&origin); err != nil {
		return err
	}
	if origin == 0 {
		var p, v, status string
		var version int64
		if err = tx.QueryRowContext(ctx, "SELECT patient_id,coalesce(visit_id,''),status,version FROM tasks WHERE id=?", id).Scan(&p, &v, &status, &version); err != nil {
			return err
		}
		if p != patient || v != visit {
			return core.E("followup_source_required", 409)
		}
		if status != "pending" {
			return nil
		}
		if _, err = tx.ExecContext(ctx, "UPDATE tasks SET body=? WHERE id=? AND status='pending'", core.JSON(snapshot), id); err != nil {
			return err
		}
		if err = s.taskBookingHistoryTx(ctx, tx, FollowupTask{TaskID: id, PatientID: patient, VisitID: visit, RecordID: record, Version: version}, "created", "", "", "", "", snapshot); err != nil {
			return err
		}
	}
	if changed == 1 {
		_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), a.ID, "task.create", id, core.Time(e.Now()))
	}
	return err
}
func (s *Service) followupReviewTx(ctx context.Context, tx *sql.Tx, old FollowupTask, appointment, appointmentPatient, newRecord, patient, visit string, snapshot followupSnapshot, reason string) error {
	record := newRecord
	if record == "" {
		record = old.RecordID
	}
	body := map[string]any{"previousTaskId": old.TaskID, "previousRecordId": old.RecordID, "appointmentId": appointment, "appointmentPatientId": appointmentPatient, "sourceRecordId": newRecord, "targetDate": snapshot.TargetDate, "timeframe": snapshot.Timeframe, "instructions": snapshot.Instructions, "reviewReason": reason}
	id := core.ID()
	result, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO tasks(id,patient_id,visit_id,record_id,title,kind,body,created_at) VALUES(?,?,?,?,'مراجعة تنسيق المتابعة','followup_review',?,?)`, id, patient, visit, record, core.JSON(body), s.stamp())
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n == 1 {
		_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), core.ActorFrom(ctx).ID, "task.create", id, s.stamp())
	}
	return err
}

// RestoreBookingTaskTx reuses a cancelled booking's original trusted link. A
// replacement booking or changed clinical recommendation must be reviewed first.
func (s *Service) RestoreBookingTaskTx(ctx context.Context, tx *sql.Tx, appointment string) error {
	link, found, err := s.taskBookingLinkTx(ctx, tx, "", 0, appointment)
	if err != nil || !found {
		return err
	}
	f, status, snapshot, err := s.followupSourceTx(ctx, tx, link.Task.TaskID)
	if err != nil {
		return err
	}
	if link.Active != 0 || status != "pending" || snapshot != link.Snapshot {
		return core.E("task_booking_review_required", 409)
	}
	var active int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM task_appointments WHERE task_id=? AND active=1", f.TaskID).Scan(&active); err != nil {
		return err
	}
	if active != 0 {
		return core.E("task_booking_review_required", 409)
	}
	if _, err = tx.ExecContext(ctx, "UPDATE task_appointments SET active=1,cancelled_at=NULL,cancelled_reason='' WHERE appointment_id=? AND active=0", appointment); err != nil {
		return err
	}
	actor := core.ActorFrom(ctx).ID
	// Retain the original booked/cancelled task history unchanged. The explicit
	// restoration is an operational registry event, tied to the current task version.
	if _, err = tx.ExecContext(ctx, "INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES(?,?,?,?,?)", core.ID(), f.PatientID, core.JSON(map[string]any{"action": "task_booking_restore", "taskId": f.TaskID, "taskVersion": f.Version, "appointmentId": appointment, "sourceVisitId": f.VisitID, "recordId": f.RecordID}), actor, s.stamp()); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE tasks SET status='completed',result=?,reason='',completed_by=?,completed_at=?,version=version+1 WHERE id=? AND version=? AND status='pending'`, core.JSON(map[string]string{"appointmentId": appointment}), actor, s.stamp(), f.TaskID, f.Version); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), actor, "task.complete", f.TaskID, s.stamp())
	return err
}

func (s *Service) ReopenBookingTaskTx(ctx context.Context, tx *sql.Tx, appointment, reason string) error {

	link, found, err := s.taskBookingLinkTx(ctx, tx, "", 0, appointment)
	if err != nil {
		return err
	}
	if !found {
		return nil
	}
	if link.Active == 0 {
		return nil
	}
	f, apPatient, snapshot := link.Task, link.AppointmentPatient, link.Snapshot

	_, status, _, validErr := s.followupSourceTx(ctx, tx, f.TaskID)
	if validErr != nil {
		var domain *core.Error
		if !errors.As(validErr, &domain) {
			return validErr
		}
	}
	if _, err = tx.ExecContext(ctx, "UPDATE task_appointments SET active=0,cancelled_at=?,cancelled_reason=? WHERE appointment_id=? AND active=1", s.stamp(), reason, appointment); err != nil {
		return err
	}
	if err = s.taskBookingHistoryTx(ctx, tx, f, "cancelled", appointment, apPatient, "", reason, snapshot); err != nil {
		return err
	}
	if validErr == nil && status == "completed" {
		if _, err = tx.ExecContext(ctx, "UPDATE tasks SET status='pending',result='',reason='',completed_by=NULL,completed_at=NULL,version=version+1 WHERE id=? AND status='completed'", f.TaskID); err != nil {
			return err
		}
		f.Version++
		if err = s.taskBookingHistoryTx(ctx, tx, f, "reopened", appointment, apPatient, "", reason, snapshot); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", core.ID(), core.ActorFrom(ctx).ID, "task.reopen", f.TaskID, s.stamp())
		return err
	}
	// An existing successor review survives cancellation. Otherwise retain a
	// review on the original source; never resurrect an invalid recommendation.
	var existing int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM tasks WHERE kind='followup_review' AND status='pending' AND json_extract(body,'$.appointmentId')=?", appointment).Scan(&existing); err != nil {
		return err
	}
	if existing == 0 {
		if err = s.followupReviewTx(ctx, tx, f, appointment, apPatient, "", f.PatientID, f.VisitID, snapshot, reason); err != nil {
			return err
		}
	}
	return s.taskBookingHistoryTx(ctx, tx, f, "source_review", appointment, apPatient, "", reason, snapshot)
}
