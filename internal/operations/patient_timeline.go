package operations

import (
	"database/sql"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Page the combined history before loading clinical details. Both the counts
// and the selected page use one snapshot of the original patient family.
func (s *Service) patientTimeline(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	context := r.URL.Query().Get("context")
	clinicalContext := context == "clinical"
	directoryContext := context == "directory"
	if directoryContext && !actor.Can("patients.read") {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if clinicalContext && !actor.Can("clinical.read") {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	appointmentID := r.URL.Query().Get("appointmentId")
	if context != "" && !clinicalContext && !directoryContext || r.URL.Query().Has("appointmentId") && (!clinicalContext || !req(appointmentID)) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	visitsAllowed := directoryContext || core.CanAny(actor, "clinical.read|visits.read")
	bookingsAllowed := directoryContext || clinicalContext || core.CanAny(actor, core.ReadPermissionEntry("appointments.manage"))
	kind := r.URL.Query().Get("kind")
	if kind == "" {
		kind = "all"
	}
	if !visitsAllowed && !bookingsAllowed || kind == "visit" && !visitsAllowed || kind == "appointment" && !bookingsAllowed {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if !receptionChoice(kind, "all", "visit", "appointment") || !req(r.URL.Query().Get("patientId")) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if visitsAllowed {
		if err = s.e.SyncWorkday(r.Context()); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	root, err := canonicalPatient(r.Context(), tx, r.URL.Query().Get("patientId"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	visitFlag, bookingFlag := 0, 0
	if visitsAllowed {
		visitFlag = 1
	}
	if bookingsAllowed {
		bookingFlag = 1
	}
	index := `WITH RECURSIVE family(id) AS (
 SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id
 ), timeline AS (
 SELECT v.id,'visit' AS kind,COALESCE(NULLIF(v.arrived_at,''),NULLIF(v.slot_at,''),v.created_at) AS sort_at,v.appointment_id
 FROM visits v WHERE ?=1 AND v.patient_id IN (SELECT id FROM family)
 UNION ALL
 SELECT a.id,'appointment',COALESCE(NULLIF(bp.booking_day,''),NULLIF(a.start_at,''),a.created_at),a.id
 FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE ?=1 AND a.patient_id IN (SELECT id FROM family)
 AND (?=0 OR NOT EXISTS(SELECT 1 FROM visits v WHERE v.appointment_id=a.id))
 ) `
	args := []any{root, visitFlag, bookingFlag, visitFlag}
	counts := map[string]int64{"all": 0, "visit": 0, "appointment": 0}
	groups, err := rows(r.Context(), tx, index+"SELECT kind,COUNT(*) AS count FROM timeline GROUP BY kind", args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for _, group := range groups {
		count := group["count"].(int64)
		counts[group["kind"].(string)] = count
		counts["all"] += count
	}
	selection := "SELECT id,kind FROM timeline"
	pageArgs := append([]any{}, args...)
	filters := []string{}
	if kind != "all" {
		filters = append(filters, "kind=?")
		pageArgs = append(pageArgs, kind)
	}
	if appointmentID != "" {
		filters = append(filters, "appointment_id=?")
		pageArgs = append(pageArgs, appointmentID)
	}
	if len(filters) > 0 {
		selection += " WHERE " + strings.Join(filters, " AND ")
	}
	pageArgs = append(pageArgs, limit+1, offset)
	selected, err := rows(r.Context(), tx, index+selection+" ORDER BY sort_at DESC,id,kind LIMIT ? OFFSET ?", pageArgs...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	more := len(selected) > limit
	if more {
		selected = selected[:limit]
	}
	visitIDs, bookingIDs := []any{}, []any{}
	for _, item := range selected {
		if item["kind"] == "visit" {
			visitIDs = append(visitIDs, item["id"])
		} else {
			bookingIDs = append(bookingIDs, item["id"])
		}
	}
	byID := map[string]map[string]any{}
	if len(visitIDs) > 0 {
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(visitIDs)), ",")
		visits, readErr := rows(r.Context(), tx, visitHistoryProjection+" WHERE v.id IN ("+placeholders+")", visitIDs...)
		if readErr == nil {
			readErr = core.AddVisitRoomSessions(r.Context(), tx, visits)
		}
		if readErr == nil {
			readErr = addPatientNationalIDs(r.Context(), tx, actor, visits)
		}
		if readErr != nil {
			core.Fail(w, r, readErr)
			return
		}
		projectVisits(visits, actor)
		for _, visit := range visits {
			visit["kind"] = "visit"
			byID["visit:"+visit["id"].(string)] = visit
		}
	}
	if len(bookingIDs) > 0 {
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(bookingIDs)), ",")
		bookings, readErr := rows(r.Context(), tx, "SELECT a.*,"+bookingPositionFields+","+visitTypeNamesSQL("a.visit_type")+" FROM appointments a"+bookingPositionJoin+" WHERE a.id IN ("+placeholders+")", bookingIDs...)
		if readErr == nil {
			readErr = addAppointmentDoctorNotes(r.Context(), tx, actor, bookings)
		}
		if readErr == nil {
			readErr = addAppointmentComplaints(r.Context(), tx, actor, bookings)
		}
		if readErr != nil {
			core.Fail(w, r, readErr)
			return
		}
		for _, booking := range bookings {
			if clinicalContext || !receptionFinancialRead(actor) {
				delete(booking, "priceMinor")
			}
			booking["kind"] = "appointment"
			byID["appointment:"+booking["id"].(string)] = booking
		}
	}
	items := []map[string]any{}
	for _, item := range selected {
		items = append(items, byID[item["kind"].(string)+":"+item["id"].(string)])
	}
	if err = tx.Commit(); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.SetPageHeaders(w, limit, offset, more)
	core.Reply(w, 200, map[string]any{"items": items, "counts": counts})
}
