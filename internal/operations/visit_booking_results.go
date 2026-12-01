package operations

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// VisitBookingResults are the external test results a guardian reported with
// the booking request a visit was registered from. They appear on the visit
// once reception records the patient's arrival, read-only and apart from the
// clinic's own external result records.
type VisitBookingResults struct {
	VisitID      string                  `json:"visitId"`
	RequestID    string                  `json:"requestId"`
	GuardianName string                  `json:"guardianName"`
	SubmittedAt  string                  `json:"submittedAt"`
	TestResults  []BookingExternalResult `json:"testResults"`
}

func (s *Service) visitBookingResultRoutes(m *http.ServeMux, mw core.Middleware) {
	s.route(m, mw, "GET", "staff/visits/{id}/booking-test-results", "clinical.read|results.capture", s.visitBookingResults)
	s.route(m, mw, "GET", "staff/patients/{id}/booking-test-result-visits", "clinical.read|results.capture", s.bookingResultVisits)
	// Guardians read the results they sent themselves, for a bound patient.
	s.route(m, mw, "GET", "guardian/visits/{id}/booking-test-results", "", s.visitBookingResults)
	s.route(m, mw, "GET", "guardian/patients/{id}/booking-test-result-visits", "", s.bookingResultVisits)
}

// guardianSourceFilter limits intake sources to the guardian's own requests.
func guardianSourceFilter(a core.Actor) (string, []any) {
	if a.Portal != "guardian" {
		return "", nil
	}
	return " AND s.guardian_id=?", []any{a.ID}
}

// BookingResultVisit names a visit of the patient whose guardian booking
// request carried external test results, so history views can list a visit
// that has no other test data.
type BookingResultVisit struct {
	VisitID     string `json:"visitId"`
	SubmittedAt string `json:"submittedAt"`
}

func (s *Service) bookingResultVisits(w http.ResponseWriter, r *http.Request) {
	patient := r.PathValue("id")
	a := core.ActorFrom(r.Context())
	if a.Portal != "guardian" {
		if err := existsPatient(r.Context(), s.e.DB, patient); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	if a.Portal == "guardian" {
		if err := bound(r.Context(), s.e.DB, a, patient); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	filter, extra := guardianSourceFilter(a)
	rows, err := s.e.DB.QueryContext(r.Context(), `SELECT s.visit_id,s.submitted_at FROM visit_intake_sources s
 JOIN visits v ON v.id=s.visit_id JOIN booking_requests b ON b.id=s.request_id AND b.patient_id=v.patient_id
 WHERE v.patient_id=? AND EXISTS(SELECT 1 FROM booking_request_external_results e WHERE e.request_id=s.request_id)`+filter+`
 ORDER BY s.submitted_at DESC,s.visit_id`, append([]any{patient}, extra...)...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	out := []BookingResultVisit{}
	for rows.Next() {
		var row BookingResultVisit
		if err = rows.Scan(&row.VisitID, &row.SubmittedAt); err != nil {
			core.Fail(w, r, err)
			return
		}
		out = append(out, row)
	}
	if err = rows.Err(); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, out)
}

func (s *Service) visitBookingResults(w http.ResponseWriter, r *http.Request) {
	visit := r.PathValue("id")
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	var patient string
	err = tx.QueryRowContext(r.Context(), `SELECT patient_id FROM visits WHERE id=?`, visit).Scan(&patient)
	if errors.Is(err, sql.ErrNoRows) {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	if a.Portal == "guardian" {
		if err = bound(r.Context(), tx, a, patient); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	filter, extra := guardianSourceFilter(a)
	out := VisitBookingResults{VisitID: visit, TestResults: []BookingExternalResult{}}
	err = tx.QueryRowContext(r.Context(), `SELECT s.request_id,COALESCE(g.name,''),s.submitted_at FROM visit_intake_sources s
 JOIN visits v ON v.id=s.visit_id JOIN booking_requests b ON b.id=s.request_id AND b.patient_id=v.patient_id
 LEFT JOIN users g ON g.id=s.guardian_id WHERE s.visit_id=?`+filter, append([]any{visit}, extra...)...).Scan(&out.RequestID, &out.GuardianName, &out.SubmittedAt)
	if errors.Is(err, sql.ErrNoRows) {
		core.Reply(w, 200, out)
		return
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	rows := []BookingRequest{{ID: out.RequestID}}
	if err = loadBookingExternalResults(r.Context(), tx, rows); err != nil {
		core.Fail(w, r, err)
		return
	}
	out.TestResults = rows[0].TestResults
	core.Reply(w, 200, out)
}
