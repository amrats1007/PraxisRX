package operations

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type ReceptionRow struct {
	Readiness              *ReceptionReadiness        `json:"readiness,omitempty"`
	AppointmentFunding     *clinic.AppointmentFunding `json:"appointmentFunding,omitempty"`
	ID                     string                     `json:"id"`
	Kind                   string                     `json:"kind"`
	PatientID              string                     `json:"patientId"`
	CanonicalPatientID     string                     `json:"canonicalPatientId"`
	PatientNumber          string                     `json:"patientNumber"`
	CanonicalPatientNumber string                     `json:"canonicalPatientNumber"`
	PatientName            string                     `json:"patientName"`
	NationalID             string                     `json:"nationalId,omitempty"`
	DOB                    string                     `json:"dob"`
	DOBEstimated           bool                       `json:"dobEstimated"`
	Gender                 string                     `json:"gender"`
	Phone                  string                     `json:"phone"`
	Address                string                     `json:"address,omitempty"`
	AppointmentID          string                     `json:"appointmentId,omitempty"`
	RegistrationOrigin     string                     `json:"registrationOrigin,omitempty"`
	BookingDay             string                     `json:"bookingDay,omitempty"`
	BookingOrder           *int64                     `json:"bookingOrder,omitempty"`
	VisitID                string                     `json:"visitId,omitempty"`
	Version                int64                      `json:"version"`
	Status                 string                     `json:"status"`
	Lifecycle              string                     `json:"lifecycle,omitempty"`
	ClosedAt               string                     `json:"closedAt,omitempty"`
	SlotAt                 string                     `json:"slotAt"`
	ArrivedAt              string                     `json:"arrivedAt,omitempty"`
	RoomEnteredAt          string                     `json:"roomEnteredAt,omitempty"`
	RoomExitedAt           string                     `json:"roomExitedAt,omitempty"`
	CancelledAt            string                     `json:"cancelledAt,omitempty"`
	OperatingDay           string                     `json:"operatingDay"`
	QueueOrder             *int64                     `json:"queueOrder,omitempty"`
	VisitType              string                     `json:"visitType"`
	VisitTypeNameAr        string                     `json:"visitTypeNameAr,omitempty"`
	VisitTypeNameEn        string                     `json:"visitTypeNameEn,omitempty"`
	Priority               string                     `json:"priority"`
	Source                 string                     `json:"source"`
	Notes                  string                     `json:"notes"`
	DoctorNote             string                     `json:"doctorNote"`
	CancellationReason     string                     `json:"cancellationReason,omitempty"`
	PaymentMode            string                     `json:"paymentMode,omitempty"`
	TransferType           string                     `json:"transferType,omitempty"`
	PaymentLabelAr         string                     `json:"paymentLabelAr,omitempty"`
	PaymentLabelEn         string                     `json:"paymentLabelEn,omitempty"`
}
type ReceptionCounts struct {
	Expected         int `json:"expected"`
	Waiting          int `json:"waiting"`
	InRoom           int `json:"inRoom"`
	PostConsultation int `json:"postConsultation"`
	Cancelled        int `json:"cancelled"`
	Previous         int `json:"previous"`
}
type ReceptionDay struct {
	Day       string          `json:"day"`
	ServerNow string          `json:"serverNow"`
	NextDayAt string          `json:"nextDayAt"`
	Rows      []ReceptionRow  `json:"rows"`
	Counts    ReceptionCounts `json:"counts"`
	Room      *ReceptionRow   `json:"room"`
	Rooms     []ReceptionRow  `json:"rooms"`
	HasMore   bool            `json:"hasMore"`
}
type receptionFilters struct {
	Status, VisitType, Priority, Source, Search, FromTime, ToTime, Payment, Preparation, Sort string
	AttendedOnly                                                                              bool
}

func (s *Service) receptionDay(w http.ResponseWriter, r *http.Request) {
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	q := r.URL.Query()
	f := receptionFilters{Status: q.Get("status"), VisitType: q.Get("visitType"), Priority: q.Get("priority"), Source: q.Get("source"), Search: q.Get("search"), FromTime: q.Get("fromTime"), ToTime: q.Get("toTime"), Payment: q.Get("payment"), Preparation: q.Get("preparation"), Sort: q.Get("sort")}
	if q.Has("attendedOnly") {
		f.AttendedOnly, err = strconv.ParseBool(q.Get("attendedOnly"))
		if err != nil {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
	}
	// An explicit filter requires its permission, including explicit "all".
	a := core.ActorFrom(r.Context())
	if q.Has("payment") && !receptionPaymentChoiceRead(a) || q.Has("preparation") && !receptionPreparationRead(a) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	out, err := s.readReceptionDay(r.Context(), a, q.Get("day"), limit, offset, f)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	core.SetPageHeaders(w, limit, offset, out.HasMore)
	core.Reply(w, 200, out)
}
func (s *Service) validateReceptionFilters(ctx context.Context, a core.Actor, f receptionFilters) error {
	invalid := core.E("invalid_input", 400)
	for _, item := range []struct {
		value   string
		choices []string
	}{
		{f.Status, []string{"", "all", "expected", "arrived", "waiting", "in_room", "post_consultation", "cancelled", "previous"}},
		{f.Priority, []string{"", "all", "normal", "urgent"}},
		{f.Sort, []string{"", "queue", "slot", "arrival", "name"}},
	} {
		if !receptionChoice(item.value, item.choices...) {
			return invalid
		}
	}
	if f.Payment != "" && !receptionPaymentChoiceRead(a) || f.Preparation != "" && !receptionPreparationRead(a) {
		return core.E("forbidden", 403)
	}
	if !receptionChoice(f.Payment, "", "all", "paid", "unpaid", "settled", "outstanding", "transfer_pending") || !receptionChoice(f.Preparation, "", "all", "needs_preparation", "not_started", "incomplete", "complete") {
		return invalid
	}
	if f.Source != "" && (strings.TrimSpace(f.Source) != f.Source || utf8.RuneCountInString(f.Source) > 100) {
		return invalid
	}
	if utf8.RuneCountInString(f.Search) > 200 {
		return invalid
	}
	for _, value := range []string{f.FromTime, f.ToTime} {
		if value != "" {
			parsed, err := time.Parse("15:04", value)
			if err != nil || parsed.Format("15:04") != value {
				return invalid
			}
		}
	}
	if f.FromTime != "" && f.ToTime != "" && f.FromTime > f.ToTime {
		return invalid
	}
	if f.VisitType != "" && f.VisitType != "all" {
		c, err := schedule(ctx, s.e.DB)
		if err != nil {
			return err
		}
		if _, ok := c.Type(f.VisitType); !ok {
			return invalid
		}
	}
	return nil
}

// Projection deliberately selects operational fields only. No complaint, measurements,
// financial amounts, or fabricated readiness are loaded by this reader.
const receptionCanonicalPatient = `CASE WHEN p.canonical_id IS NULL THEN p.id ELSE (
 WITH RECURSIVE chain(id,canonical_id) AS (SELECT p.id,p.canonical_id
 UNION SELECT parent.id,parent.canonical_id FROM patients parent JOIN chain ON parent.id=chain.canonical_id)
 SELECT id FROM chain WHERE canonical_id IS NULL LIMIT 1) END`

var receptionCandidates = `WITH candidates AS (
 SELECT 'appointment:'||a.id AS id,'expected' AS kind,a.patient_id,` + receptionCanonicalPatient + ` AS canonical_patient_id,p.name AS patient_name,p.dob,p.dob_estimated,a.id AS appointment_id,'' AS visit_id,a.version,'expected' AS status,a.start_at AS slot_at,'' AS arrived_at,? AS operating_day,NULL AS queue_order,a.visit_type,a.priority,a.source,a.notes,0 AS occupied,'' AS registration_origin,COALESCE(bp.booking_day,'') AS booking_day,bp.booking_order,'' AS cancellation_reason
 FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE a.status<>'cancelled' AND NOT EXISTS(SELECT 1 FROM visits v WHERE v.appointment_id=a.id)
 AND a.id IN ` + bookingDayAppointmentIDsSQL + `
 UNION ALL
 SELECT CASE WHEN v.appointment_id IS NULL THEN 'visit:'||v.id ELSE 'appointment:'||v.appointment_id END,'visit',v.patient_id,` + receptionCanonicalPatient + `,p.name,p.dob,p.dob_estimated,COALESCE(v.appointment_id,''),v.id,v.version,v.status,v.slot_at,v.arrived_at,COALESCE((SELECT wd.day FROM visit_lifecycle vl JOIN clinic_workdays wd ON wd.id=vl.workday_id WHERE vl.visit_id=v.id),reg.operating_day,''),v.queue_order,v.visit_type,v.priority,COALESCE(reg.source,a.source,'walk-in'),COALESCE(reg.notes,a.notes,''),EXISTS(SELECT 1 FROM room_sessions rs WHERE rs.visit_id=v.id AND rs.exited_at IS NULL),COALESCE(origin.origin,''),COALESCE(bp.booking_day,''),bp.booking_order,CASE WHEN v.status='cancelled' THEN v.cancellation_reason ELSE '' END
 FROM visits v JOIN patients p ON p.id=v.patient_id LEFT JOIN appointments a ON a.id=v.appointment_id LEFT JOIN visit_registration reg ON reg.visit_id=v.id LEFT JOIN visit_registration_origins origin ON origin.visit_id=v.id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=v.appointment_id
 WHERE v.id IN ` + core.OperationalVisitIDsSQL + ` AND NOT EXISTS(SELECT 1 FROM visit_lifecycle vl WHERE vl.visit_id=v.id AND vl.lifecycle='closed') AND (v.status IN ('waiting','in_room') OR (
 v.status='post_consultation' AND (
 reg.operating_day=? OR (
 reg.visit_id IS NULL AND substr(v.arrived_at,1,19)>=substr(?,1,19) AND substr(v.arrived_at,1,19)<substr(?,1,19)
 ) OR EXISTS(
 SELECT 1 FROM room_sessions rs WHERE rs.visit_id=v.id AND julianday(rs.exited_at)>=julianday(?) AND julianday(rs.exited_at)<julianday(?)
 )))
 OR (v.status='cancelled' AND julianday(COALESCE(NULLIF(v.cancelled_at,''),NULLIF(reg.operating_day,'')||'T12:00:00+03:00',v.arrived_at))>=julianday(?) AND julianday(COALESCE(NULLIF(v.cancelled_at,''),NULLIF(reg.operating_day,'')||'T12:00:00+03:00',v.arrived_at))<julianday(?))
 OR (? AND (reg.operating_day=? OR (reg.visit_id IS NULL AND julianday(v.arrived_at)>=julianday(?) AND julianday(v.arrived_at)<julianday(?))))
 OR EXISTS(SELECT 1 FROM visit_lifecycle vl WHERE vl.visit_id=v.id AND vl.lifecycle='open'))
)
 SELECT c.*,CAST((SELECT number FROM patient_numbers WHERE patient_id=c.patient_id) AS TEXT),
 COALESCE(CAST((SELECT number FROM patient_numbers WHERE patient_id=c.canonical_patient_id) AS TEXT),''),
 COALESCE((SELECT payment_mode FROM appointment_payment_choices WHERE appointment_id=c.appointment_id),''),
 COALESCE((SELECT transfer_type FROM appointment_payment_choices WHERE appointment_id=c.appointment_id),''),
 COALESCE((SELECT payment_label_ar FROM appointment_payment_choices WHERE appointment_id=c.appointment_id),''),
 COALESCE((SELECT payment_label_en FROM appointment_payment_choices WHERE appointment_id=c.appointment_id),''),
 COALESCE((SELECT gender FROM patients WHERE id=CASE WHEN c.occupied=1 THEN c.patient_id ELSE c.canonical_patient_id END),'unknown'),
 COALESCE((SELECT phone FROM patients WHERE id=c.canonical_patient_id),''),
 CASE WHEN c.occupied=1 THEN COALESCE((SELECT address FROM patients WHERE id=c.patient_id),'') ELSE '' END,
 CASE WHEN c.visit_id<>'' THEN COALESCE((SELECT note FROM visit_doctor_notes WHERE visit_id=c.visit_id),'') ELSE COALESCE((SELECT note FROM appointment_doctor_notes WHERE appointment_id=c.appointment_id),'') END AS doctor_note,
 COALESCE((SELECT entered_at FROM room_sessions WHERE visit_id=c.visit_id AND (c.status<>'in_room' OR exited_at IS NULL) ORDER BY julianday(entered_at) DESC,id DESC LIMIT 1),'') AS room_entered_at,
 CASE WHEN c.status='post_consultation' THEN COALESCE((SELECT exited_at FROM room_sessions WHERE visit_id=c.visit_id AND exited_at IS NOT NULL ORDER BY julianday(exited_at) DESC,id DESC LIMIT 1),'') ELSE '' END AS room_exited_at,
 CASE WHEN c.status='cancelled' THEN COALESCE((SELECT cancelled_at FROM visits WHERE id=c.visit_id),'') ELSE '' END AS cancelled_at,
 CASE WHEN c.kind='visit' THEN COALESCE((SELECT vl.lifecycle FROM visit_lifecycle vl WHERE vl.visit_id=c.visit_id),'open') ELSE '' END AS lifecycle,
 COALESCE((SELECT vl.closed_at FROM visit_lifecycle vl WHERE vl.visit_id=c.visit_id),'') AS closed_at,` + visitTypeNamesSQL("c.visit_type") + `
 FROM candidates c LEFT JOIN patient_search_terms t ON t.patient_id=c.canonical_patient_id`

func receptionCandidateArgs(day string, start, next time.Time, includeSelectedDay bool) []any {
	return []any{day, day, core.Time(start), core.Time(next), day, core.Time(start), core.Time(next), core.Time(start), core.Time(next), core.Time(start), core.Time(next), includeSelectedDay, day, core.Time(start), core.Time(next)}
}

func scanReceptionRow(rs *sql.Rows, loc *time.Location) (ReceptionRow, bool, error) {
	var row ReceptionRow
	var canonical sql.NullString
	var order, bookingOrder sql.NullInt64
	var occupied bool
	err := rs.Scan(&row.ID, &row.Kind, &row.PatientID, &canonical, &row.PatientName, &row.DOB, &row.DOBEstimated, &row.AppointmentID, &row.VisitID, &row.Version, &row.Status, &row.SlotAt, &row.ArrivedAt, &row.OperatingDay, &order, &row.VisitType, &row.Priority, &row.Source, &row.Notes, &occupied, &row.RegistrationOrigin, &row.BookingDay, &bookingOrder, &row.CancellationReason, &row.PatientNumber, &row.CanonicalPatientNumber, &row.PaymentMode, &row.TransferType, &row.PaymentLabelAr, &row.PaymentLabelEn, &row.Gender, &row.Phone, &row.Address, &row.DoctorNote, &row.RoomEnteredAt, &row.RoomExitedAt, &row.CancelledAt, &row.Lifecycle, &row.ClosedAt, &row.VisitTypeNameAr, &row.VisitTypeNameEn)
	if err != nil {
		return row, false, err
	}
	if !canonical.Valid {
		return row, false, core.E("invalid_patient_identity", 409)
	}
	row.CanonicalPatientID = canonical.String
	if order.Valid {
		row.QueueOrder = &order.Int64
	}
	if bookingOrder.Valid {
		row.BookingOrder = &bookingOrder.Int64
	}
	if row.OperatingDay == "" {
		at, err := timeValue(row.ArrivedAt)
		if err != nil {
			return row, false, err
		}
		row.OperatingDay = at.In(loc).Format("2006-01-02")
	}
	return row, occupied, nil
}
func receptionStatusMatches(row ReceptionRow, day, status string) bool {
	switch status {
	case "", "all":
		return true
	case "previous":
		return row.Status == "waiting" && row.OperatingDay < day
	case "arrived":
		return row.Kind == "visit"
	default:
		return row.Status == status
	}
}
func receptionMatches(row ReceptionRow, day string, loc *time.Location, f receptionFilters) (bool, error) {
	if row.Kind == "visit" && row.Status != "in_room" && row.OperatingDay > day {
		return false, nil
	}
	if !receptionStatusMatches(row, day, f.Status) {
		return false, nil
	}
	if f.FromTime != "" || f.ToTime != "" {
		value := row.SlotAt
		if value == "" {
			value = row.ArrivedAt
		}
		if value == "" {
			return false, nil
		}
		slot, err := timeValue(value)
		if err != nil {
			return false, err
		}
		clock := slot.In(loc).Format("15:04")
		if f.FromTime != "" && clock < f.FromTime || f.ToTime != "" && clock > f.ToTime {
			return false, nil
		}
	}
	return true, nil
}
func receptionPreparationMatches(row ReceptionRow, filter string) bool {
	if filter == "" || filter == "all" {
		return true
	}
	if row.Readiness == nil {
		return false
	}
	status := row.Readiness.PreparationStatus
	if filter == "needs_preparation" {
		return status == "not_started" || status == "incomplete"
	}
	return status == filter
}
func (s *Service) readReceptionDay(ctx context.Context, a core.Actor, day string, limit, offset int, f receptionFilters) (ReceptionDay, error) {
	out := ReceptionDay{Rows: []ReceptionRow{}, Rooms: []ReceptionRow{}}
	if !receptionQueueRead(a) && !(a.Portal == "staff" && core.CanAny(a, core.ReadPermissionEntry("visits.intake"))) {
		return out, core.E("forbidden", 403)
	}
	if limit < 1 || limit > 500 || offset < 0 || offset > 10000000 {
		return out, core.E("invalid_page", 400)
	}
	if err := s.validateReceptionFilters(ctx, a, f); err != nil {
		return out, err
	}
	if err := s.e.SyncWorkday(ctx); err != nil {
		return out, err
	}
	tx, err := s.e.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return out, err
	}
	now := s.e.Now()
	today, start, next, err := s.operatingWindow(ctx, tx)
	if err != nil {
		return out, err
	}
	out.Day = today
	out.ServerNow = core.Time(now)
	out.NextDayAt = core.Time(next)
	if day != "" {
		out.Day = day
	}
	if out.Day != today {
		start, err = clinicDay(out.Day)
		if err != nil {
			return out, err
		}
		next, err = nextClinicDay(start)
		if err != nil {
			return out, err
		}
	}
	selectedDate := out.Day != today
	args := receptionCandidateArgs(out.Day, start, next, selectedDate)
	where := " WHERE 1=1"
	if selectedDate {
		where += " AND (c.kind='expected' OR c.operating_day=? OR (c.operating_day='' AND julianday(c.arrived_at)>=julianday(?) AND julianday(c.arrived_at)<julianday(?)))"
		args = append(args, out.Day, core.Time(start), core.Time(next))
	}
	if f.AttendedOnly || !receptionQueueRead(a) {
		where += " AND c.kind='visit'"
	}
	for _, filter := range []struct{ column, value string }{{"visit_type", f.VisitType}, {"priority", f.Priority}, {"source", f.Source}} {
		if filter.value != "" && filter.value != "all" {
			where += " AND c." + filter.column + "=?"
			args = append(args, filter.value)
		}
	}
	if f.Search != "" {
		where += " AND instr(COALESCE(t.normalized_text,''),?)>0"
		args = append(args, identity.NormalizeSearch(f.Search))
	}
	ordering := map[string]string{"": "CASE WHEN c.queue_order IS NULL THEN 1 ELSE 0 END,c.queue_order,julianday(COALESCE(NULLIF(c.slot_at,''),NULLIF(c.arrived_at,''))),julianday(c.arrived_at),c.id", "queue": "CASE WHEN c.queue_order IS NULL THEN 1 ELSE 0 END,c.queue_order,julianday(COALESCE(NULLIF(c.slot_at,''),NULLIF(c.arrived_at,''))),julianday(c.arrived_at),c.id", "slot": "julianday(COALESCE(NULLIF(c.slot_at,''),NULLIF(c.arrived_at,''))),julianday(c.arrived_at),c.queue_order,c.id", "arrival": "CASE WHEN c.arrived_at='' THEN 1 ELSE 0 END,julianday(c.arrived_at),julianday(COALESCE(NULLIF(c.slot_at,''),NULLIF(c.arrived_at,''))),c.queue_order,c.id", "name": "c.patient_name COLLATE NOCASE,julianday(COALESCE(NULLIF(c.slot_at,''),NULLIF(c.arrived_at,''))),julianday(c.arrived_at),c.id"}[f.Sort]
	rs, err := tx.QueryContext(ctx, receptionCandidates+where+" ORDER BY "+ordering, args...)
	if err != nil {
		return out, err
	}

	filterMoney := (f.Payment != "" && f.Payment != "all") || (f.Preparation != "" && f.Preparation != "all")
	countFilters := f
	countFilters.Status = ""
	candidates := []ReceptionRow{}
	matched := 0
	collect := func(row ReceptionRow) {
		if row.Kind == "expected" {
			out.Counts.Expected++
		}
		if row.Status == "waiting" {
			out.Counts.Waiting++
			if row.OperatingDay < out.Day {
				out.Counts.Previous++
			}
		}
		if row.Status == "in_room" {
			out.Counts.InRoom++
		}
		if row.Status == "post_consultation" {
			out.Counts.PostConsultation++
		}
		if row.Status == "cancelled" {
			out.Counts.Cancelled++
		}
		// Status facets retain the other list filters; only matching rows page.
		if !receptionStatusMatches(row, out.Day, f.Status) {
			return
		}
		if matched >= offset && len(out.Rows) < limit {
			out.Rows = append(out.Rows, row)
		}
		matched++
	}
	for rs.Next() {
		row, _, scanErr := scanReceptionRow(rs, loc)
		if scanErr != nil {
			rs.Close()
			return out, scanErr
		}
		ok, matchErr := receptionMatches(row, out.Day, loc, countFilters)
		if matchErr != nil {
			rs.Close()
			return out, matchErr
		}
		if !ok {
			continue
		}
		if filterMoney {
			candidates = append(candidates, row)
		} else {
			collect(row)
		}
	}
	err = rs.Err()
	rs.Close()
	if err != nil {
		return out, err
	}
	if filterMoney {
		// Close the candidate cursor before transaction-owned finance queries.
		for _, row := range candidates {
			if err = s.receptionFinanceTx(ctx, tx, a, &row); err != nil {
				return out, err
			}
			if receptionPaymentMatches(row, f.Payment) && receptionPreparationMatches(row, f.Preparation) {
				collect(row)
			}
		}
	} else {
		// Status-independent counts cover operational matches; finance work covers only this page.
		for i := range out.Rows {
			if err = s.receptionFinanceTx(ctx, tx, a, &out.Rows[i]); err != nil {
				return out, err
			}
		}
	}
	out.HasMore = matched > offset+len(out.Rows)
	// Occupied room is independent from pagination, status/search filters, and booking day.
	// Match visitList's doctor-room order: newest visit first, with the same ID tie-breaker.
	rs, err = tx.QueryContext(ctx, receptionCandidates+" WHERE c.occupied=1 ORDER BY (SELECT v.created_at FROM visits v WHERE v.id=c.visit_id) DESC,c.visit_id DESC", receptionCandidateArgs(out.Day, start, next, false)...)
	if err != nil {
		return out, err
	}
	for rs.Next() {
		row, _, scanErr := scanReceptionRow(rs, loc)
		if scanErr != nil {
			rs.Close()
			return out, scanErr
		}
		out.Rooms = append(out.Rooms, row)
	}
	err = rs.Err()
	rs.Close()
	if err != nil {
		return out, err
	}
	for i := range out.Rooms {
		if err = s.receptionFinanceTx(ctx, tx, a, &out.Rooms[i]); err != nil {
			return out, err
		}
	}
	if len(out.Rooms) > 0 {
		out.Room = &out.Rooms[0]
	}
	identities := make([]*ReceptionRow, 0, len(out.Rows)+len(out.Rooms))
	for i := range out.Rows {
		identities = append(identities, &out.Rows[i])
	}
	for i := range out.Rooms {
		identities = append(identities, &out.Rooms[i])
	}
	if err = addReceptionNationalIDs(ctx, tx, a, identities); err != nil {
		return out, err
	}
	if err = tx.Commit(); err != nil {
		return out, err
	}
	return out, nil
}
