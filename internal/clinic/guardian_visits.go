package clinic

import (
	"context"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Guardians see each linked patient's visits as the clinic recorded them:
// when, which visit type, and how the visit went. The chief complaint, staff
// notes, registration source and queue internals stay staff-only. Clinical
// content comes from the guardian records and tests reads, which apply record
// restrictions; the list only counts what those reads would show.
var guardianVisitColumns = "v.id,v.patient_id,v.visit_type,v.priority,v.slot_at,v.arrived_at,v.status,v.clinical_finalized_at,v.cancelled_at,v.created_at," +
	core.VisitDateExpression("v") + " AS visit_date," +
	core.VisitLifecycleFields("v") + "," +
	core.VisitTypeNamesSQL("v.visit_type", "visit_type") + "," +
	"p.name AS patient_name,bp.booking_day,bp.booking_order," +
	"(SELECT MIN(rs.entered_at) FROM room_sessions rs WHERE rs.visit_id=v.id) AS consultation_started_at," +
	// The workday rollover closes forgotten room sessions with no actor; only
	// an exit a staff member recorded marks the end of the consultation.
	"(SELECT MAX(rs.exited_at) FROM room_sessions rs WHERE rs.visit_id=v.id AND rs.exited_by IS NOT NULL) AS consultation_ended_at"

const guardianBoundPatients = "SELECT b.patient_id FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1"

func guardianFeature(a core.Actor, feature string) bool {
	return a.ApplicationLevels == nil || a.ApplicationLevels[feature] >= 1
}

func (s *Service) guardianVisits(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	a := core.ActorFrom(ctx)
	query := r.URL.Query()
	where, args := "v.patient_id IN ("+guardianBoundPatients+")", []any{a.ID}
	if patient := query.Get("patientId"); patient != "" {
		if err := binding(ctx, s.E.DB, a, patient); err != nil {
			core.Fail(w, r, err)
			return
		}
		where, args = "v.patient_id=?", []any{patient}
	}
	if id := query.Get("id"); id != "" {
		where += " AND v.id=?"
		args = append(args, id)
	}
	// Lifecycle (open or closed) follows the clinic's workday cut-off.
	if err := s.E.SyncWorkday(ctx); err != nil {
		core.Fail(w, r, err)
		return
	}
	out, err := pageRows(w, r, s.E.DB, "SELECT "+guardianVisitColumns+" FROM visits v JOIN patients p ON p.id=v.patient_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=v.appointment_id WHERE "+where+" ORDER BY visit_date DESC,COALESCE(NULLIF(v.arrived_at,''),NULLIF(v.slot_at,''),v.created_at) DESC,v.id DESC", args...)
	if err == nil {
		err = s.addGuardianVisitContents(ctx, a, out)
	}
	core.Handle(w, r, out, err)
}

// addGuardianVisitContents lists, per visit, the record kinds and resulted
// tests a guardian may open, so the list can say what each visit holds.
func (s *Service) addGuardianVisitContents(ctx context.Context, a core.Actor, visits []map[string]any) error {
	if len(visits) == 0 {
		return nil
	}
	ids := make([]any, 0, len(visits))
	byID := map[string]map[string]any{}
	for _, visit := range visits {
		id, _ := visit["id"].(string)
		ids = append(ids, id)
		byID[id] = visit
		visit["recordKinds"] = []string{}
		visit["testCount"] = 0
	}
	in := "(" + strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",") + ")"
	if guardianFeature(a, "guardian-records") {
		rows, err := s.E.DB.QueryContext(ctx, "SELECT visit_id,kind FROM records WHERE visit_id IN "+in+" AND "+visibleRecord+" AND "+externalRecordIntegrity+" AND kind<>'test_result' AND patient_id=(SELECT patient_id FROM visits WHERE visits.id=records.visit_id) GROUP BY visit_id,kind ORDER BY visit_id,MIN(created_at)", ids...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var visit, kind string
			if err := rows.Scan(&visit, &kind); err != nil {
				return err
			}
			if target := byID[visit]; target != nil {
				target["recordKinds"] = append(target["recordKinds"].([]string), kind)
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if err := rows.Close(); err != nil {
			return err
		}
		tests, err := s.E.DB.QueryContext(ctx, "SELECT visit_id,COUNT(*) FROM test_orders WHERE visit_id IN "+in+" AND "+visibleOrder+" AND patient_id=(SELECT patient_id FROM visits WHERE visits.id=test_orders.visit_id) GROUP BY visit_id", ids...)
		if err != nil {
			return err
		}
		defer tests.Close()
		for tests.Next() {
			var visit string
			var count int
			if err := tests.Scan(&visit, &count); err != nil {
				return err
			}
			if target := byID[visit]; target != nil {
				target["testCount"] = count
			}
		}
		return tests.Err()
	}
	return nil
}
