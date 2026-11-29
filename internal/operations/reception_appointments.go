package operations

import (
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http"
	"strings"
	"time"
)

var receptionAppointmentKeys = []string{"appointmentId", "status", "visitType", "priority", "source", "search", "fromTime", "toTime", "payment", "preparation", "sort", "countsOnly"}

func receptionAppointmentQuery(r *http.Request) bool {
	for _, key := range receptionAppointmentKeys {
		if r.URL.Query().Has(key) {
			return true
		}
	}
	return false
}

// Only explicitly filtered staff callers opt into this projection. The existing
// guardian reader and absent-filter staff ordering remain unchanged.
func (s *Service) receptionAppointments(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	if !core.CanAny(a, core.ReadPermissionEntry("appointments.manage")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	q := r.URL.Query()
	if q.Has("countsOnly") && q.Get("countsOnly") != "true" && q.Get("countsOnly") != "false" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	countsOnly := q.Get("countsOnly") == "true"
	f := receptionFilters{Status: q.Get("status"), VisitType: q.Get("visitType"), Priority: q.Get("priority"), Source: q.Get("source"), Search: q.Get("search"), FromTime: q.Get("fromTime"), ToTime: q.Get("toTime"), Payment: q.Get("payment"), Preparation: q.Get("preparation"), Sort: q.Get("sort")}
	if q.Has("payment") && !receptionPaymentChoiceRead(a) || q.Has("preparation") && !receptionPreparationRead(a) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	validation := f
	if validation.Status == "scheduled" {
		validation.Status = "all"
	}
	if err := s.validateReceptionFilters(r.Context(), a, validation); err != nil {
		core.Fail(w, r, err)
		return
	}
	where, args := " WHERE 1=1", []any{}
	if appointment := q.Get("appointmentId"); appointment != "" {
		where += " AND a.id=?"
		args = append(args, appointment)
	}
	if patient := q.Get("patientId"); patient != "" {
		root, err := canonicalPatient(r.Context(), s.e.DB, patient)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		where += " AND a.patient_id IN " + staffPatientFamily
		args = append(args, root)
	}
	var start, next time.Time
	if day := q.Get("day"); day != "" {
		var err error
		start, err = clinicDay(day)
		if err == nil {
			next, err = nextClinicDay(start)
		}
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		// Same rows as booking_day=? OR (no position AND start_at in the civil day),
		// written as an IN so the booking-day and start_at expression indexes apply.
		// The substr bounds widen the day by two dates on each side, so they only
		// narrow the scan; the julianday range still decides membership exactly.
		where += ` AND a.id IN (SELECT appointment_id FROM appointment_booking_positions WHERE booking_day=?
 UNION SELECT legacy.id FROM appointments legacy WHERE substr(legacy.start_at,1,19)>=? AND substr(legacy.start_at,1,19)<?
 AND julianday(legacy.start_at)>=julianday(?) AND julianday(legacy.start_at)<julianday(?)
 AND NOT EXISTS(SELECT 1 FROM appointment_booking_positions bp_legacy WHERE bp_legacy.appointment_id=legacy.id))`
		args = append(args, day, start.UTC().AddDate(0, 0, -2).Format("2006-01-02"), next.UTC().AddDate(0, 0, 2).Format("2006-01-02"), core.Time(start), core.Time(next))
	}
	if f.FromTime != "" || f.ToTime != "" {
		if start.IsZero() {
			core.Fail(w, r, core.E("invalid_date", 400))
			return
		}
		spans := receptionAppointmentTimeSpans(start, next, f.FromTime, f.ToTime)
		if len(spans) == 0 {
			where += " AND 0=1"
		} else {
			parts := []string{}
			for _, span := range spans {
				parts = append(parts, "(julianday(a.start_at)>=julianday(?) AND julianday(a.start_at)<julianday(?))")
				args = append(args, core.Time(span[0]), core.Time(span[1]))
			}
			where += " AND (" + strings.Join(parts, " OR ") + ")"
		}
	}
	for _, filter := range []struct{ column, value string }{{"visit_type", f.VisitType}, {"priority", f.Priority}, {"source", f.Source}} {
		if filter.value != "" && filter.value != "all" {
			where += " AND a." + filter.column + "=?"
			args = append(args, filter.value)
		}
	}
	status := f.Status
	if countsOnly {
		status = "all"
	}
	switch status {
	case "scheduled":
		where += " AND a.status='scheduled' AND v.id IS NULL"
	case "cancelled":
		where += " AND a.status='cancelled' AND a.arrived_at IS NULL AND v.id IS NULL"
	case "expected":
		where += " AND a.status<>'cancelled' AND v.id IS NULL"
	case "arrived":
		where += " AND v.status IN ('waiting','in_room','post_consultation')"
	case "waiting", "in_room", "post_consultation":
		where += " AND v.status=?"
		args = append(args, f.Status)
	case "previous":
		loc, err := time.LoadLocation("Africa/Cairo")
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		today := s.e.Now().In(loc).Format("2006-01-02")
		todayStart, err := clinicDay(today)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		where += " AND v.status='waiting' AND ((reg.operating_day IS NOT NULL AND reg.operating_day<?) OR (reg.operating_day IS NULL AND julianday(v.arrived_at)<julianday(?)))"
		args = append(args, today, core.Time(todayStart))
	}
	if f.Search != "" {
		where += " AND instr(COALESCE(t.normalized_text,''),?)>0"
		args = append(args, identity.NormalizeSearch(f.Search))
	}
	// Missing operational values sort after present values; every tie ends in the
	// stable appointment ID. No read order issues a queue mutation.
	bookingOrder := "CASE WHEN bp.booking_day IS NULL THEN 1 ELSE 0 END,bp.booking_day,bp.booking_order,CASE WHEN julianday(a.start_at) IS NULL THEN 1 ELSE 0 END,julianday(a.start_at),a.id"
	ordering := map[string]string{"": bookingOrder, "slot": bookingOrder, "name": "p.name COLLATE NOCASE,a.id", "queue": bookingOrder, "arrival": "CASE WHEN julianday(COALESCE(v.arrived_at,a.arrived_at)) IS NULL THEN 1 ELSE 0 END,julianday(COALESCE(v.arrived_at,a.arrived_at))," + bookingOrder}[f.Sort]
	// f is the canonical root of each row's patient, resolved per row rather than
	// by materializing every patient family; a broken chain still yields NULL.
	detailsProjection := `SELECT a.*` + appointmentPaymentFields + `,bp.booking_day,bp.booking_order,p.name AS patient_name,p.dob,p.dob_estimated,f.id AS canonical_patient_id,
 COALESCE(f.gender,'unknown') AS gender,
 COALESCE(f.phone,'') AS phone,
 CAST((SELECT number FROM patient_numbers WHERE patient_id=p.id) AS TEXT) AS patient_number,
 CAST((SELECT number FROM patient_numbers WHERE patient_id=f.id) AS TEXT) AS canonical_patient_number,
 v.id AS visit_id,v.queue_order,COALESCE(v.arrived_at,a.arrived_at) AS reception_arrived_at,
 CASE WHEN v.id IS NOT NULL THEN v.status WHEN a.status<>'cancelled' THEN 'expected' ELSE a.status END AS operating_status,
 CASE WHEN v.status='cancelled' THEN v.cancelled_at WHEN a.status='cancelled' THEN (SELECT created_at FROM audit WHERE action='appointment.cancel' AND resource=a.id ORDER BY julianday(created_at) DESC,id DESC LIMIT 1) END AS cancelled_at,` + visitTypeNamesSQL("a.visit_type")
	joinProjection := ` FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN patients f ON f.id=(` + receptionCanonicalPatient + `)
 LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 LEFT JOIN visits v ON v.id=(SELECT linked.id FROM visits linked WHERE linked.appointment_id=a.id ORDER BY linked.created_at DESC,linked.id DESC LIMIT 1)
 LEFT JOIN visit_registration reg ON reg.visit_id=v.id LEFT JOIN patient_search_terms t ON t.patient_id=f.id`
	projection := detailsProjection + joinProjection
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	if countsOnly {
		counts, err := s.receptionBookingCounts(r, tx, a, f, joinProjection, where, args)
		if err == nil {
			err = tx.Commit()
		}
		core.Handle(w, r, counts, err)
		return
	}
	filterMoney := (f.Payment != "" && f.Payment != "all") || (f.Preparation != "" && f.Preparation != "all")
	var candidates []map[string]any
	if filterMoney {
		candidates, err = rows(r.Context(), tx, "SELECT a.id,v.id AS visit_id"+appointmentPaymentFields+joinProjection+where+" ORDER BY "+ordering, args...)
	} else {
		// Preserve SQL paging for ordinary views; enrich only the returned page.
		candidates, err = pageRows(w, r, tx, projection+where+" ORDER BY "+ordering, args...)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []map[string]any{}
	matched := 0
	for _, item := range candidates {
		row := ReceptionRow{AppointmentID: item["id"].(string)}
		row.VisitID, _ = item["visitId"].(string)
		row.PaymentMode, _ = item["paymentMode"].(string)
		row.TransferType, _ = item["transferType"].(string)
		row.PaymentLabelAr, _ = item["paymentLabelAr"].(string)
		row.PaymentLabelEn, _ = item["paymentLabelEn"].(string)
		if err = s.receptionFinanceTx(r.Context(), tx, a, &row); err != nil {
			core.Fail(w, r, err)
			return
		}
		if !receptionPaymentMatches(row, f.Payment) || !receptionPreparationMatches(row, f.Preparation) {
			continue
		}

		if !filterMoney || (matched >= offset && len(out) < limit) {
			if filterMoney {
				item, err = one(r.Context(), tx, projection+" WHERE a.id=?", row.AppointmentID)
				if err != nil {
					core.Fail(w, r, err)
					return
				}
			}
			if !receptionFinancialRead(a) {
				delete(item, "priceMinor")
			}
			if row.Readiness != nil {
				item["readiness"] = row.Readiness
			}
			if row.AppointmentFunding != nil {
				item["appointmentFunding"] = row.AppointmentFunding
			}
			out = append(out, item)
		}

		matched++
	}
	if err = addAppointmentDoctorNotes(r.Context(), tx, a, out); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = addAppointmentComplaints(r.Context(), tx, a, out); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = addPatientNationalIDs(r.Context(), tx, a, out); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = tx.Commit(); err != nil {
		core.Fail(w, r, err)
		return
	}
	if filterMoney {
		core.SetPageHeaders(w, limit, offset, matched > offset+len(out))
	}
	core.Reply(w, 200, out)
}

// Booking facets retain the day's other filters and exclude attended bookings,
// independently of the selected status and the list's pagination.
func (s *Service) receptionBookingCounts(r *http.Request, tx *sql.Tx, actor core.Actor, filters receptionFilters, joins, where string, args []any) (map[string]any, error) {
	where += " AND v.id IS NULL AND (a.status='scheduled' OR (a.status='cancelled' AND a.arrived_at IS NULL))"
	filterMoney := (filters.Payment != "" && filters.Payment != "all") || (filters.Preparation != "" && filters.Preparation != "all")
	if !filterMoney {
		return one(r.Context(), tx, "SELECT COUNT(CASE WHEN a.status='scheduled' THEN 1 END) AS scheduled,COUNT(CASE WHEN a.status='cancelled' THEN 1 END) AS cancelled"+joins+where, args...)
	}
	candidates, err := rows(r.Context(), tx, "SELECT a.id,a.status,v.id AS visit_id"+appointmentPaymentFields+joins+where, args...)
	if err != nil {
		return nil, err
	}
	counts := map[string]any{"scheduled": 0, "cancelled": 0}
	for _, item := range candidates {
		row := ReceptionRow{AppointmentID: item["id"].(string)}
		row.VisitID, _ = item["visitId"].(string)
		row.PaymentMode, _ = item["paymentMode"].(string)
		row.TransferType, _ = item["transferType"].(string)
		row.PaymentLabelAr, _ = item["paymentLabelAr"].(string)
		row.PaymentLabelEn, _ = item["paymentLabelEn"].(string)
		if err := s.receptionFinanceTx(r.Context(), tx, actor, &row); err != nil {
			return nil, err
		}
		if receptionPaymentMatches(row, filters.Payment) && receptionPreparationMatches(row, filters.Preparation) {
			status := item["status"].(string)
			counts[status] = counts[status].(int) + 1
		}
	}
	return counts, nil
}

// Scan exactly one validated Cairo civil day, bounded independently of database
// size. Group its actual UTC minutes; repeated and skipped DST clocks remain
// correct, including a range that matches two separate repeated-hour intervals.
func receptionAppointmentTimeSpans(start, next time.Time, from, to string) [][2]time.Time {
	spans := [][2]time.Time{}
	var active time.Time
	for cursor := start; cursor.Before(next); cursor = cursor.Add(time.Minute) {
		clock := cursor.In(start.Location()).Format("15:04")
		match := (from == "" || clock >= from) && (to == "" || clock <= to)
		if match && active.IsZero() {
			active = cursor
		}
		if !match && !active.IsZero() {
			spans = append(spans, [2]time.Time{active, cursor})
			active = time.Time{}
		}
	}
	if !active.IsZero() {
		spans = append(spans, [2]time.Time{active, next})
	}
	return spans
}
