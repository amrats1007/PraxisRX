package clinic

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

// Allowlist the visit table fields shared with linked guardians. Staff notes
// and intake measurements are outside this projection.
var guardianVisitColumns = "v.id,v.patient_id,v.visit_type,v.priority,v.slot_at,v.arrived_at,v.status,v.clinical_finalized_at,v.cancelled_at,v.created_at,v.queue_order,v.chief_complaint," +
	core.VisitDateExpression("v") + " AS visit_date," +
	core.VisitLifecycleFields("v") + "," +
	core.VisitTypeNamesSQL("v.visit_type", "visit_type") + "," +
	"p.name AS patient_name,bp.booking_day,bp.booking_order," +
	"COALESCE(reg.source,a.source,'') AS source,COALESCE(origin.origin,'') AS registration_origin," +
	"CASE WHEN origin.origin='booking' THEN a.created_at END AS booking_created_at," +
	"payment.payment_mode,payment.transfer_type,payment.payment_label_ar,payment.payment_label_en," +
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
		where += " AND v.patient_id=?"
		args = append(args, patient)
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
	out, err := pageRows(w, r, s.E.DB, "SELECT "+guardianVisitColumns+` FROM visits v
		JOIN patients p ON p.id=v.patient_id
		LEFT JOIN appointments a ON a.id=v.appointment_id AND a.patient_id=v.patient_id
		LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
		LEFT JOIN visit_registration reg ON reg.visit_id=v.id
		LEFT JOIN visit_registration_origins origin ON origin.visit_id=v.id
		LEFT JOIN appointment_payment_choices payment ON payment.appointment_id=a.id
		WHERE `+where+" ORDER BY visit_date DESC,COALESCE(NULLIF(v.arrived_at,''),NULLIF(v.slot_at,''),v.created_at) DESC,v.id DESC", args...)
	if err == nil {
		err = core.AddVisitRoomSessions(ctx, s.E.DB, out)
	}
	if err == nil {
		err = s.addGuardianVisitSourceNames(ctx, out)
	}
	if err == nil {
		err = s.addGuardianVisitContents(ctx, a, out)
	}
	core.Handle(w, r, out, err)
}

func (s *Service) addGuardianVisitSourceNames(ctx context.Context, visits []map[string]any) error {
	if len(visits) == 0 {
		return nil
	}
	var raw string
	if err := s.E.DB.QueryRowContext(ctx, `SELECT COALESCE((SELECT value FROM settings WHERE key='registrationSources'),'{}')`).Scan(&raw); err != nil {
		return err
	}
	var catalog config.RegistrationSources
	if json.Unmarshal([]byte(raw), &catalog) != nil {
		return nil
	}
	names := make(map[string]config.RegistrationSource, len(catalog.Sources))
	for _, source := range catalog.Sources {
		names[source.ID] = source
	}
	for _, visit := range visits {
		if source, found := names[visit["source"].(string)]; found {
			visit["sourceNameAr"] = source.NameAr
			visit["sourceNameEn"] = source.NameEn
		}
	}
	return nil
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
