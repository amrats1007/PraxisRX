package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"math"
	"net/http"
	"time"
)

func textField(b map[string]any, k string) string { v, _ := b[k].(string); return v }
func positiveField(b map[string]any, k string) bool {
	v, ok := b[k].(float64)
	return ok && v > 0 && !math.IsNaN(v) && !math.IsInf(v, 0)
}
func clinicalDate(v string) bool { _, e := time.Parse("2006-01-02", v); return e == nil }
func validateFollowupDate(raw json.RawMessage, now time.Time) error {
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil {
		return core.E("invalid_clinical_body", 409)
	}
	date := textField(body, "targetDate")
	if date == "" {
		date = textField(body, "date")
	}
	// Legacy timeframe-only records remain readable and editable.
	if date == "" {
		return nil
	}
	if !clinicalDate(date) {
		return core.E("invalid_date", 400)
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return err
	}
	if date <= now.In(loc).Format("2006-01-02") {
		return core.E("followup_date_must_be_future", 400)
	}
	return nil
}
func validateProfile(p map[string]any) error {
	if p == nil {
		return core.E("invalid_profile", 400)
	}
	for _, pair := range [][2]string{{"allergyAssessment", "allergies"}, {"conditionAssessment", "chronicConditions"}} {
		state := textField(p, pair[0])
		list, ok := p[pair[1]].([]any)
		if !ok || (state != "unknown" && state != "none" && state != "recorded") || (state == "recorded" && len(list) == 0) || (state != "recorded" && len(list) > 0) {
			return core.E("explicit_assessment_required", 400)
		}
		for _, value := range list {
			item, ok := value.(map[string]any)
			if !ok || !required(textField(item, "name")) {
				return core.E("invalid_profile", 400)
			}
			if pair[1] == "chronicConditions" {
				switch textField(item, "status") {
				case "active", "resolved", "suspected", "unknown":
				default:
					return core.E("condition_status_required", 400)
				}
				if d := textField(item, "sinceDate"); d != "" && !clinicalDate(d) {
					return core.E("invalid_date", 400)
				}
			}
		}
	}
	return validateHistoryProfile(p)
}
func validateClinical(kind string, raw string) error {
	var b map[string]any
	if json.Unmarshal([]byte(raw), &b) != nil {
		return core.E("invalid_clinical_body", 409)
	}
	invalid := func() error { return core.E("clinical_fields_required", 409) }
	switch kind {
	case "treatment_plan":
		if !required(textField(b, "instructions")) {
			return invalid()
		}
	case "medical_examination", "diagnosis":
		if !validEncounter(kind, b) {
			return invalid()
		}
		if kind == "diagnosis" && (!required(textField(b, "diagnosisNameAr")) || !required(textField(b, "diagnosisNameEn"))) {
			return invalid()
		}
	case "longitudinal_history":
		p, _ := b["profile"].(map[string]any)
		if validateProfile(p) != nil {
			return invalid()
		}
	case "prescription":
		medicines, ok := b["medicines"].([]any)
		if !ok || len(medicines) == 0 {
			return invalid()
		}
		for _, value := range medicines {
			m, ok := value.(map[string]any)
			if !ok || !required(textField(m, "name")) {
				return invalid()
			}
			_, hasAmount := m["amount"]
			labelOnly := !hasAmount && required(textField(m, "medicineId")) && required(textField(m, "doseId")) && required(textField(m, "doseNameAr")) && required(textField(m, "doseNameEn")) && textField(m, "unit") == "" && textField(m, "schedule") == "" && textField(m, "duration") == "" && textField(m, "instructions") == ""
			if !labelOnly && (!positiveField(m, "amount") || !required(textField(m, "unit")) || !required(textField(m, "schedule"))) {
				return invalid()
			}
		}
	case "followup":
		date := textField(b, "targetDate")
		if date == "" {
			date = textField(b, "date")
		}
		if !required(textField(b, "type")) || (!clinicalDate(date) && !required(textField(b, "timeframe"))) {
			return invalid()
		}
	case "vaccination":
		if !positiveField(b, "doseAmount") || !required(textField(b, "doseUnit")) {
			return invalid()
		}
	case "vaccination_administration":
		if !validConfiguredVaccination(b) || !clinicalDate(textField(b, "administeredDate")) || !required(textField(b, "administeredAt")) {
			return invalid()
		}
	case "vaccination_recommendation":
		if _, configured := b["fields"]; configured {
			if !validConfiguredVaccination(b) {
				return invalid()
			}
			return nil
		}
		if !required(textField(b, "vaccineName")) || !positiveField(b, "doseAmount") || !required(textField(b, "doseUnit")) || !required(textField(b, "instructions")) || (!clinicalDate(textField(b, "targetDate")) && !required(textField(b, "timeframe"))) {
			return invalid()
		}
	case "vaccination_history":
		if _, configured := b["fields"]; configured {
			if !validConfiguredVaccination(b) {
				return invalid()
			}
			return nil
		}
		state := textField(b, "doseStatus")
		if !required(textField(b, "vaccineName")) || !clinicalDate(textField(b, "administeredDate")) || !required(textField(b, "evidenceNote")) || (state != "unknown" && state != "known") || (state == "known" && (!positiveField(b, "doseAmount") || !required(textField(b, "doseUnit")))) {
			return invalid()
		}
	}
	return nil
}
func (s *Service) registerTypedClinical(mux *http.ServeMux, mw core.Middleware) {
	s.registerVaccinationEncounters(mux, mw)
	for _, portal := range []string{"staff", "guardian"} {
		guardian := portal == "guardian"
		s.route(mux, mw, "GET", portal+"/clinical-profiles", "clinical.read", guardian, func(w http.ResponseWriter, r *http.Request) {
			patient := r.URL.Query().Get("patientId")
			if !required(patient) {
				core.Fail(w, r, core.E("patient_required", 400))
				return
			}
			where := "patient_id IN " + staffPatientFamily
			if guardian {
				if err := binding(r.Context(), s.E.DB, core.ActorFrom(r.Context()), patient); err != nil {
					core.Fail(w, r, err)
					return
				}
				where = "patient_id=? AND " + visibleRecord
			} else {
				root, err := staffFamilyRoot(r.Context(), s.E.DB, patient)
				if err != nil {
					core.Fail(w, r, err)
					return
				}
				patient = root
			}
			out, err := rows(r.Context(), s.E.DB, "SELECT "+recordCols+" FROM records WHERE "+where+" AND kind='longitudinal_history' AND status='saved' AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=records.id AND child.patient_id=records.patient_id AND child.kind=records.kind AND COALESCE(child.visit_id,'')=COALESCE(records.visit_id,'')) ORDER BY rowid DESC LIMIT 1", patient)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			if len(out) == 0 {
				core.Reply(w, 200, nil)
				return
			}
			if guardian {
				for _, key := range []string{"createdBy", "restricted", "restrictionReason"} {
					delete(out[0], key)
				}
			}
			core.Reply(w, 200, out[0])
		})
	}
	s.route(mux, mw, "POST", "staff/clinical-profiles", "clinical.write", false, func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			PatientID string         `json:"patientId"`
			VisitID   string         `json:"visitId"`
			Profile   map[string]any `json:"profile"`
			SourceID  string         `json:"sourceId"`
			Version   int64          `json:"version"`
			Reason    string         `json:"reason"`
			Section   *string        `json:"section"`
		}
		if e := core.Decode(r, &in); e != nil {
			core.Fail(w, r, e)
			return
		}
		s.command(w, r, "profile.create", in.PatientID, in, func(tx *sql.Tx) (any, error) {
			if in.SourceID != "" {
				if e := core.Version(tx, r.Context(), "records", in.SourceID, in.Version); e != nil {
					return nil, e
				}
				var n int
				if e := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM records WHERE id=? AND patient_id=? AND kind='longitudinal_history' AND status='saved' AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=records.id AND child.patient_id=records.patient_id AND child.kind=records.kind AND COALESCE(child.visit_id,'')=COALESCE(records.visit_id,''))", in.SourceID, in.PatientID).Scan(&n); e != nil {
					return nil, e
				}
				if n != 1 {
					return nil, core.E("invalid_profile_source", 409)
				}
				var successor bool
				if e := tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM records WHERE source_id=? AND patient_id=? AND kind='longitudinal_history' AND COALESCE(visit_id,'')=?)", in.SourceID, in.PatientID, in.VisitID).Scan(&successor); e != nil {
					return nil, e
				}
				if successor {
					return nil, core.E("conflict", 409)
				}
			}
			b := map[string]any{"profile": in.Profile}
			if in.Section != nil {
				b["historySection"] = *in.Section
			}
			if in.SourceID != "" {
				b["amendment"] = map[string]any{"sourceId": in.SourceID, "reason": in.Reason}
			}
			return s.insertRecord(r.Context(), tx, core.ActorFrom(r.Context()), recordInput{PatientID: in.PatientID, VisitID: in.VisitID, Kind: "longitudinal_history", Body: json.RawMessage(core.JSON(b))}, in.SourceID)
		})
	})
	for _, item := range []struct{ path, kind string }{{"vaccination-history", "vaccination_history"}, {"vaccination-recommendations", "vaccination_recommendation"}} {
		item := item
		s.route(mux, mw, "POST", "staff/"+item.path, "clinical.write", false, func(w http.ResponseWriter, r *http.Request) {
			var in map[string]any
			if e := core.Decode(r, &in); e != nil {
				core.Fail(w, r, e)
				return
			}
			patient, visit := textField(in, "patientId"), textField(in, "visitId")
			s.command(w, r, "record."+item.kind, patient, in, func(tx *sql.Tx) (any, error) {
				_, configured := in["answers"]
				if !configured && validateClinical(item.kind, core.JSON(in)) != nil {
					return nil, core.E("invalid_input", 400)
				}
				if item.kind == "vaccination_history" && !configured {
					loc, e := time.LoadLocation("Africa/Cairo")
					if e != nil {
						return nil, e
					}
					if textField(in, "administeredDate") > s.E.Now().In(loc).Format("2006-01-02") {
						return nil, core.E("future_history_date", 400)
					}
					switch textField(in, "source") {
					case "guardian_report", "document", "other_clinic":
					default:
						return nil, core.E("history_source_required", 400)
					}
				}
				if p := textField(in, "productId"); p != "" {
					var n int
					if e := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM stock_products WHERE id=?", p).Scan(&n); e != nil {
						return nil, e
					}
					if n == 0 {
						return nil, core.E("invalid_product", 400)
					}
				}
				return s.insertRecord(r.Context(), tx, core.ActorFrom(r.Context()), recordInput{patient, visit, item.kind, json.RawMessage(core.JSON(in))}, "")
			})
		})
	}
	s.route(mux, mw, "PUT", "staff/records/{id}", "clinical.write", false, s.updateRecord)
}
func preserveAdministration(ctx context.Context, tx *sql.Tx, id string, b map[string]any) error {
	var raw string
	if err := tx.QueryRowContext(ctx, "SELECT body FROM records WHERE id=?", id).Scan(&raw); err != nil {
		return err
	}
	var original map[string]any
	json.Unmarshal([]byte(raw), &original)
	// Historical coordination references remain immutable administration provenance.
	for _, key := range []string{"productId", "quantity", "containerId", "lotId", "lotNumber", "administeredAt", "doctorOrderId", "taskId", "intendedDoseAmount", "intendedDoseUnit", "stockDiscrepancyId"} {
		if v, ok := original[key]; ok {
			if supplied, present := b[key]; present && core.JSON(supplied) != core.JSON(v) {
				return core.E("administration_facts_immutable", 409)
			}
			b[key] = v
		}
	}
	return nil
}
func (s *Service) updateRecord(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64           `json:"version"`
		Body    json.RawMessage `json:"body"`
		Reason  string          `json:"reason"`
	}
	if e := core.Decode(r, &in); e != nil {
		core.Fail(w, r, e)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "record.update", id, in, func(tx *sql.Tx) (any, error) {
		if !validObject(in.Body) {
			return nil, core.E("invalid_input", 400)
		}
		if e := core.Version(tx, r.Context(), "records", id, in.Version); e != nil {
			return nil, e
		}
		var patient, visit, kind, status string
		if e := tx.QueryRowContext(r.Context(), "SELECT patient_id,COALESCE(visit_id,''),kind,status FROM records WHERE id=?", id).Scan(&patient, &visit, &kind, &status); e != nil {
			return nil, e
		}
		if status != "saved" || kind == "external_test_result" || kind == "test_result" {
			return nil, core.E("record_revision_not_allowed", 409)
		}
		var childExists bool
		if e := tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM records WHERE source_id=? AND patient_id=? AND kind=? AND COALESCE(visit_id,'')=?)", id, patient, kind, visit).Scan(&childExists); e != nil {
			return nil, e
		}
		if childExists {
			return nil, core.E("conflict", 409)
		}
		var b map[string]any
		json.Unmarshal(in.Body, &b)
		if kind == "vaccination" {
			if e := preserveAdministration(r.Context(), tx, id, b); e != nil {
				return nil, e
			}
		}
		revision := map[string]any{"sourceId": id}
		if required(in.Reason) {
			revision["reason"] = in.Reason
		}
		b["amendment"] = revision
		child, e := s.insertRecord(r.Context(), tx, core.ActorFrom(r.Context()), recordInput{patient, visit, kind, json.RawMessage(core.JSON(b))}, id)
		if e != nil {
			return nil, e
		}
		return child, nil
	})
}
