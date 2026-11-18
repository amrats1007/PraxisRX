package core

import (
	"context"
	"database/sql"
	"errors"
	"sort"
	"time"
)

// DataReorderResources mirrors the saved-position effects in operations. Call
// before the mutation and persist these targets with its command receipt.
// It returns changed neighbors as well as the moved record for actual reorders;
// callers retain their ordinary primary target for other command effects.
func DataReorderResources(ctx context.Context, tx *sql.Tx, action, resource string, payload any) ([]DataResource, error) {
	p := applicationMap(DecodeJSON([]byte(JSON(payload))))
	text := func(k string) string { s, _ := p[k].(string); return s }
	if action == "visit.queue" {
		if text("anchorVisitId") == "" {
			return nil, nil
		}
		return queueReorderResources(ctx, tx, resource, text("anchorVisitId"), text("operatingDay"), text("placement"))
	}
	id, day := resource, text("day")
	var requested *int64
	if value, ok := p["bookingOrder"].(float64); ok {
		n := int64(value)
		requested = &n
	}
	if action == "appointment.book" {
		id = ""
	}
	if action == "visit.arrive" {
		id = text("appointmentId")
	}
	if action == "visit.cancel" {
		if err := tx.QueryRowContext(ctx, `SELECT COALESCE(appointment_id,'') FROM visits WHERE id=?`, resource).Scan(&id); err != nil {
			return nil, resourceError(err)
		}
	}
	if action == "visit.arrive" || action == "visit.cancel" || action == "appointment.cancel" {
		return deactivatedBookingResources(ctx, tx, id)
	}
	if action == "appointment.restore" {
		return restoredBookingResources(ctx, tx, id)
	}
	if action == "visit.unarrive" {
		if err := tx.QueryRowContext(ctx, `SELECT COALESCE(appointment_id,'') FROM visits WHERE id=?`, resource).Scan(&id); err != nil {
			return nil, resourceError(err)
		}
		if id == "" {
			return nil, nil
		}
		return restoredBookingResources(ctx, tx, id)
	}
	if action != "appointment.book" && action != "appointment.update" && action != "appointment.reorder" {
		return nil, nil
	}
	if action == "appointment.update" {
		var status string
		if err := tx.QueryRowContext(ctx, `SELECT status FROM appointments WHERE id=?`, id).Scan(&status); err != nil {
			return nil, resourceError(err)
		}
		if status == "cancelled" {
			return nil, nil
		} // Inactive edits never reserve a rank.
	}
	var oldDay string
	var oldOrder int64
	var active bool
	err := tx.QueryRowContext(ctx, `SELECT booking_day,booking_order,active FROM appointment_booking_positions WHERE appointment_id=?`, id).Scan(&oldDay, &oldOrder, &active)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if action == "appointment.reorder" {
		if !exists || day != oldDay {
			return nil, E("appointment_day_mismatch", 409)
		}
		var targetDay string
		var rank int64
		if err := tx.QueryRowContext(ctx, `SELECT booking_day,booking_order FROM appointment_booking_positions WHERE appointment_id=?`, text("targetAppointmentId")).Scan(&targetDay, &rank); err != nil {
			return nil, resourceError(err)
		}
		if targetDay != day {
			return nil, E("appointment_day_mismatch", 409)
		}
		switch text("placement") {
		case "before":
			if oldOrder < rank {
				rank--
			}
		case "after":
			if oldOrder > rank {
				rank++
			}
		default:
			return nil, E("invalid_input", 400)
		}
		requested = &rank
	}
	// Omitted rank preserves a same-day booking or appends; neither shifts a
	// neighbor. Leaving a day also leaves that day's other positions intact.
	if day == "" || requested == nil {
		return nil, nil
	}
	rank := *requested
	if exists && active && oldDay == day && oldOrder == rank {
		return nil, nil
	}
	low, high := rank, int64(100000)
	if exists && active && oldDay == day {
		if rank < oldOrder {
			high = oldOrder - 1
		} else {
			low, high = oldOrder+1, rank
		}
	}
	out, err := bookingResourceRows(ctx, tx, `SELECT appointment_id FROM appointment_booking_positions WHERE active=1 AND booking_day=? AND appointment_id<>? AND booking_order>=? AND booking_order<=? ORDER BY booking_order,appointment_id`, day, id, low, high)
	if err == nil && action == "appointment.reorder" {
		out = append(out, DataResource{ApplicationID: "appointments", Type: "appointment", ID: id})
	}
	return out, err
}

func bookingResourceRows(ctx context.Context, tx *sql.Tx, query string, args ...any) ([]DataResource, error) {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DataResource{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, DataResource{ApplicationID: "appointments", Type: "appointment", ID: id})
	}
	return out, rows.Err()
}

func deactivatedBookingResources(ctx context.Context, tx *sql.Tx, id string) ([]DataResource, error) {
	if id == "" {
		return nil, nil
	}
	var day string
	err := tx.QueryRowContext(ctx, `SELECT booking_day FROM appointment_booking_positions WHERE appointment_id=? AND active=1`, id).Scan(&day)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT appointment_id,booking_order FROM appointment_booking_positions WHERE booking_day=? AND active=1 AND appointment_id<>? ORDER BY booking_order,appointment_id`, day, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DataResource{}
	var rank int64
	for rows.Next() {
		var other string
		var order int64
		if err = rows.Scan(&other, &order); err != nil {
			return nil, err
		}
		rank++
		if order != rank {
			out = append(out, DataResource{ApplicationID: "appointments", Type: "appointment", ID: other})
		}
	}
	return out, rows.Err()
}

func restoredBookingResources(ctx context.Context, tx *sql.Tx, id string) ([]DataResource, error) {
	var day, start string
	err := tx.QueryRowContext(ctx, `SELECT COALESCE(bp.booking_day,''),a.start_at FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.id=?`, id).Scan(&day, &start)
	if err != nil {
		return nil, resourceError(err)
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return nil, err
	}
	if day == "" {
		at, err := time.Parse(time.RFC3339, start)
		if err != nil {
			return nil, E("invalid_date", 409)
		}
		day = at.In(loc).Format("2006-01-02")
	}
	left, err := time.ParseInLocation("2006-01-02", day, loc)
	if err != nil {
		return nil, E("invalid_date", 409)
	}
	// Restoration first assigns ranks to previously unranked timed bookings;
	// all are appended, so already-ranked neighbors stay unchanged.
	return bookingResourceRows(ctx, tx, `SELECT a.id FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.status='scheduled' AND a.arrived_at IS NULL AND bp.appointment_id IS NULL AND NOT EXISTS(SELECT 1 FROM visits WHERE appointment_id=a.id) AND julianday(a.start_at)>=julianday(?) AND julianday(a.start_at)<julianday(?) ORDER BY julianday(a.start_at),a.id`, Time(left), Time(left.AddDate(0, 0, 1)))
}

const dataQueueCohortSQL = `(EXISTS(SELECT 1 FROM visit_lifecycle queue_lifecycle JOIN clinic_workday_state queue_workday ON queue_workday.active_id=queue_lifecycle.workday_id WHERE queue_lifecycle.visit_id=v.id AND queue_workday.singleton=1)
 OR (NOT EXISTS(SELECT 1 FROM visit_lifecycle queue_lifecycle WHERE queue_lifecycle.visit_id=v.id) AND (r.operating_day<=? OR (r.visit_id IS NULL AND julianday(v.arrived_at)<julianday(?)))))`

func queueReorderResources(ctx context.Context, tx *sql.Tx, id, anchor, day, placement string) ([]DataResource, error) {
	if placement != "before" && placement != "after" {
		return nil, E("invalid_input", 400)
	}
	var savedDay, next string
	err := tx.QueryRowContext(ctx, `SELECT w.day,w.next_day_at FROM clinic_workday_state s JOIN clinic_workdays w ON w.id=s.active_id WHERE s.singleton=1`).Scan(&savedDay, &next)
	if err == nil {
		if savedDay != day {
			return nil, E("visit_operating_day_mismatch", 409)
		}
	} else if errors.Is(err, sql.ErrNoRows) {
		loc, err := time.LoadLocation("Africa/Cairo")
		if err != nil {
			return nil, err
		}
		start, err := time.ParseInLocation("2006-01-02", day, loc)
		if err != nil {
			return nil, E("invalid_input", 400)
		}
		next = Time(start.AddDate(0, 0, 1))
	} else {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT v.id,v.queue_order FROM visits v LEFT JOIN visit_registration r ON r.visit_id=v.id WHERE `+OpenVisitSQL("v")+` AND v.status='waiting' AND `+dataQueueCohortSQL+` ORDER BY v.queue_order,julianday(v.slot_at),julianday(v.arrived_at),v.id`, day, next)
	if err != nil {
		return nil, err
	}
	type entry struct {
		id    string
		rank  int64
		index int
	}
	ordered := []entry{}
	var moved entry
	oldIndex, anchorIndex := -1, -1
	index := 0
	for rows.Next() {
		var e entry
		if err = rows.Scan(&e.id, &e.rank); err != nil {
			rows.Close()
			return nil, err
		}
		e.index = index
		index++
		if e.id == id {
			moved = e
			oldIndex = e.index
			continue
		}
		if e.id == anchor {
			anchorIndex = len(ordered)
		}
		ordered = append(ordered, e)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	if oldIndex < 0 || anchorIndex < 0 {
		return nil, E("conflict", 409)
	}
	targetIndex := anchorIndex
	if placement == "after" {
		targetIndex++
	}
	if targetIndex == oldIndex {
		return nil, nil
	}
	ordered = append(ordered, entry{})
	copy(ordered[targetIndex+1:], ordered[targetIndex:])
	ordered[targetIndex] = moved
	out := []DataResource{}
	for i, e := range ordered {
		if e.rank != int64(i+1) || e.index != i {
			out = append(out, DataResource{ApplicationID: "visits", Type: "visit", ID: e.id})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}
