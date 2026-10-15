package documents

import (
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"time"
	_ "time/tzdata"
)

type Pack struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Reference   string    `json:"reference"`
	Version     string    `json:"version"`
	SourceURL   string    `json:"sourceUrl"`
	Checksum    string    `json:"checksum"`
	ValidatedBy *string   `json:"validatedBy"`
	ValidatedAt *string   `json:"validatedAt"`
	Active      bool      `json:"active"`
	CreatedAt   string    `json:"createdAt"`
	Body        PackInput `json:"body"`
}

const packCols = "id,name,reference,version,source_url,checksum,validated_by,validated_at,active,created_at,body"

func scanPack(row interface{ Scan(...any) error }) (Pack, error) {
	var p Pack
	var body string
	err := row.Scan(&p.ID, &p.Name, &p.Reference, &p.Version, &p.SourceURL, &p.Checksum, &p.ValidatedBy, &p.ValidatedAt, &p.Active, &p.CreatedAt, &body)
	if err == nil {
		err = json.Unmarshal([]byte(body), &p.Body)
	}
	return p, err
}
func (s *Service) packs(w http.ResponseWriter, r *http.Request) {
	rows, err := s.e.DB.QueryContext(r.Context(), "SELECT "+packCols+" FROM growth_packs ORDER BY created_at DESC LIMIT 200")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	out := []Pack{}
	for rows.Next() {
		p, err := scanPack(rows)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		out = append(out, p)
	}
	core.Handle(w, r, out, rows.Err())
}
func (s *Service) createPack(w http.ResponseWriter, r *http.Request) {
	var p PackInput
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err := p.Validate(false); err != nil {
		core.Fail(w, r, core.E("invalid_growth_pack", 422))
		return
	}
	s.command(w, r, "growth_pack.upload", p, func(tx *sql.Tx) (any, error) {
		id := core.ID()
		stamp := core.Time(s.e.Now())
		_, err := tx.ExecContext(r.Context(), "INSERT INTO growth_packs(id,name,reference,version,source_url,checksum,body,created_at) VALUES(?,?,?,?,?,?,?,?)", id, p.Name, p.Reference, p.Version, p.SourceURL, p.Checksum, core.JSON(p), stamp)
		return map[string]any{"id": id, "name": p.Name, "reference": p.Reference, "version": p.Version, "checksum": p.Checksum, "active": false, "validatedAt": nil}, err
	})
}
func (s *Service) validatePack(w http.ResponseWriter, r *http.Request) { s.changePack(w, r, false) }
func (s *Service) activatePack(w http.ResponseWriter, r *http.Request) { s.changePack(w, r, true) }
func (s *Service) changePack(w http.ResponseWriter, r *http.Request, activate bool) {
	var p struct {
		Checksum string `json:"checksum"`
	}
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	action := "growth_pack.validate"
	if activate {
		action = "growth_pack.activate"
	}
	s.command(w, r, action, p, func(tx *sql.Tx) (any, error) {
		pack, err := scanPack(tx.QueryRowContext(r.Context(), "SELECT "+packCols+" FROM growth_packs WHERE id=?", r.PathValue("id")))
		if err != nil {
			return nil, err
		}
		if p.Checksum != pack.Checksum {
			return nil, core.E("conflict", 409)
		}
		if err = pack.Body.Validate(true); err != nil {
			return nil, core.E("growth_golden_validation_failed", 422)
		}
		if activate {
			if pack.ValidatedAt == nil || pack.ValidatedBy == nil {
				return nil, core.E("validated_growth_pack_required", 409)
			}
			if _, err = tx.ExecContext(r.Context(), "UPDATE growth_packs SET active=0 WHERE reference=? AND active=1", pack.Reference); err != nil {
				return nil, err
			}
			_, err = tx.ExecContext(r.Context(), "UPDATE growth_packs SET active=1 WHERE id=?", pack.ID)
			pack.Active = true
		} else {
			stamp := core.Time(s.e.Now())
			actor := core.ActorFrom(r.Context()).ID
			_, err = tx.ExecContext(r.Context(), "UPDATE growth_packs SET validated_at=?,validated_by=? WHERE id=?", stamp, actor, pack.ID)
			pack.ValidatedAt = &stamp
			pack.ValidatedBy = &actor
		}
		return pack, err
	})
}

type GrowthPoint struct {
	PointID               string   `json:"pointId"`
	SourcePatientID       string   `json:"sourcePatientId"`
	SourcePatientNumber   string   `json:"sourcePatientNumber"`
	SourceDOB             string   `json:"sourceDob"`
	SourceDOBEstimated    bool     `json:"sourceDobEstimated"`
	VisitID               string   `json:"visitId"`
	MeasuredAt            string   `json:"measuredAt"`
	Metric                string   `json:"metric"`
	Value                 float64  `json:"value"`
	Unit                  string   `json:"unit"`
	AgeDays               float64  `json:"ageDays"`
	Axis                  string   `json:"axis"`
	LengthCm              *float64 `json:"lengthCm,omitempty"`
	Reference             string   `json:"reference"`
	PackID                string   `json:"packId,omitempty"`
	Z                     *float64 `json:"z,omitempty"`
	Percentile            *float64 `json:"percentile,omitempty"`
	PercentileUnavailable string   `json:"percentileUnavailable,omitempty"`
	Unavailable           string   `json:"unavailable,omitempty"`
}
type Observation struct {
	Value      float64 `json:"value"`
	Unit       string  `json:"unit"`
	MeasuredAt string  `json:"measuredAt"`
	Posture    string  `json:"posture"`
}

func (s *Service) growth(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || !actor.Can("clinical.read") {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	var dob, sex string
	var dobEstimated bool
	err := s.e.DB.QueryRowContext(r.Context(), "SELECT dob,gender,dob_estimated FROM patients WHERE id=? AND canonical_id IS NULL", r.PathValue("id")).Scan(&dob, &sex, &dobEstimated)
	if err != nil {
		core.Fail(w, r, docError(err))
		return
	}
	birth, err := time.Parse("2006-01-02", dob)
	if err != nil {
		core.Reply(w, 200, map[string]any{"enabled": false, "reason": "date_of_birth_required", "dob": dob, "dobEstimated": dobEstimated, "points": []GrowthPoint{}})
		return
	}
	packs := map[string]Pack{}
	rows, err := s.e.DB.QueryContext(r.Context(), "SELECT "+packCols+" FROM growth_packs WHERE active=1 AND validated_at IS NOT NULL AND validated_by IS NOT NULL")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for rows.Next() {
		p, e := scanPack(rows)
		if e != nil {
			rows.Close()
			core.Fail(w, r, e)
			return
		}
		if p.Body.Validate(true) == nil {
			packs[p.Reference] = p
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	enabledMetrics := map[string]bool{"weight": true, "height": true, "weightForLength": true}
	var setting string
	if err = s.e.DB.QueryRowContext(r.Context(), "SELECT value FROM settings WHERE key='growth.optionalMetrics'").Scan(&setting); err == nil {
		var optional []string
		if json.Unmarshal([]byte(setting), &optional) == nil {
			for _, m := range optional {
				if m == "headCircumference" || m == "bmi" {
					enabledMetrics[m] = true
				}
			}
		}
	}
	capabilities := map[string]any{}
	references := []map[string]any{}
	cdcBMICurves := false
	secondBirthdayDays := birth.AddDate(2, 0, 0).Sub(birth).Hours() / 24
	for _, reference := range []string{"WHO", "CDC"} {
		p, ok := packs[reference]
		if !ok {
			continue
		}
		tables := []LMSTable{}
		for _, table := range p.Body.Data.Tables {
			if table.Sex == sex && enabledMetrics[table.Metric] {
				if reference == "CDC" && table.Metric == "bmi" {
					cdcBMICurves = true
				}
				if table.Axis == "" {
					table.Axis = "ageDays"
				}
				tables = append(tables, table)
			}
		}
		if len(tables) == 0 {
			continue
		}
		item := map[string]any{"packId": p.ID, "name": p.Name, "reference": reference, "version": p.Version, "sourceUrl": p.SourceURL, "checksum": p.Checksum, "tables": tables, "ageMinDays": 0.0}
		if reference == "WHO" {
			item["ageMaxDaysExclusive"] = secondBirthdayDays
		} else {
			item["ageMinDays"] = secondBirthdayDays
		}
		references = append(references, item)
	}
	// Legacy clients apply global bands to every table. Keep that shared set
	// inside every enabled method's domain; metric-aware clients may use the
	// more complete per-metric sets without plotting unsupported BMI curves.
	bands := growthBands(cdcBMICurves)
	bandsByMetric := map[string]any{}
	for _, metric := range []string{"weight", "height", "weightForLength", "headCircumference", "bmi"} {
		bandsByMetric[metric] = growthBands(metric == "bmi")
	}
	for _, metric := range []string{"weight", "height", "weightForLength", "headCircumference", "bmi"} {
		refs := []string{}
		domains := []map[string]any{}
		for ref, p := range packs {
			for _, t := range p.Body.Data.Tables {
				if t.Metric == metric && t.Sex == sex {
					refs = append(refs, ref)
					axis := "ageDays"
					if metric == "weightForLength" {
						axis = "lengthCm"
					}
					domains = append(domains, map[string]any{"reference": ref, "axis": axis, "min": t.domain(t.Rows[0]), "max": t.domain(t.Rows[len(t.Rows)-1]), "unit": t.Unit, "posture": t.Posture, "packId": p.ID})
				}
			}
		}
		capability := map[string]any{"enabled": enabledMetrics[metric] && len(refs) > 0, "approvedReferences": refs, "domains": domains, "whoPercentileZMin": -3, "whoPercentileZMax": 3}
		if metric == "bmi" {
			capability["cdcMethod"] = "cdc-2000-lms"
			capability["maximumSupportedPercentile"] = 97
			capability["extendedBMISupported"] = false
			capability["unsupportedAboveMaximumReason"] = "cdc_extended_bmi_reference_required"
		}
		capabilities[metric] = capability
	}
	visits, err := s.e.DB.QueryContext(r.Context(), "SELECT v.id,v.arrived_at,v.observations,v.patient_id,p.dob,p.dob_estimated,CAST(n.number AS TEXT) FROM visits v JOIN patients p ON p.id=v.patient_id JOIN patient_numbers n ON n.patient_id=v.patient_id WHERE v.patient_id IN (WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id) SELECT id FROM family) AND v.cancelled_at IS NULL ORDER BY v.arrived_at,v.id LIMIT 5001", r.PathValue("id"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer visits.Close()
	points := []GrowthPoint{}
	n := 0
	for visits.Next() {
		n++
		if n > 5000 {
			core.Fail(w, r, core.E("growth_history_too_large", 422))
			return
		}
		var id, at, body, sourcePatient, sourceDOB, sourceNumber string
		var sourceDOBEstimated bool
		if err = visits.Scan(&id, &at, &body, &sourcePatient, &sourceDOB, &sourceDOBEstimated, &sourceNumber); err != nil {
			core.Fail(w, r, err)
			return
		}
		var obs map[string]json.RawMessage
		if json.Unmarshal([]byte(body), &obs) != nil {
			continue
		}
		for _, metric := range []string{"weight", "height", "weightForLength", "headCircumference", "bmi"} {
			observationKey := metric
			if metric == "weightForLength" {
				observationKey = "weight"
			}
			raw, ok := obs[observationKey]
			if !ok {
				continue
			}
			var o Observation
			if json.Unmarshal(raw, &o) != nil || !finite(o.Value) || o.Value <= 0 {
				continue
			}
			stamp := o.MeasuredAt
			if stamp == "" {
				stamp = at
			}
			measured, e := time.Parse(time.RFC3339Nano, stamp)
			if e != nil {
				continue
			} // Cairo civil DOB and measurement day determine chronological reference age.
			zone, e := time.LoadLocation("Africa/Cairo")
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			civil := measured.In(zone)
			day := time.Date(civil.Year(), civil.Month(), civil.Day(), 0, 0, 0, 0, time.UTC)
			age := day.Sub(birth).Hours() / 24
			point := GrowthPoint{VisitID: id, MeasuredAt: stamp, Metric: metric, Value: o.Value, Unit: o.Unit, AgeDays: age, Axis: "ageDays", Reference: ReferenceFor(birth, day)}
			point.PointID, point.SourcePatientID, point.SourceDOB = id+":"+metric, sourcePatient, sourceDOB
			point.SourcePatientNumber = sourceNumber
			point.SourceDOBEstimated = sourceDOBEstimated
			if metric == "weightForLength" {
				point.Axis = "lengthCm"
			}
			pack, found := packs[point.Reference]
			switch {
			case age < 0:
				point.Unavailable = "measurement_before_birth"
			case metric == "weightForLength" && point.Reference != "WHO":
				point.Unavailable = "not_applicable_after_second_birthday"
			case metric == "bmi" && point.Reference != "CDC":
				point.Unavailable = "not_applicable_before_second_birthday"
			case !enabledMetrics[metric]:
				point.Unavailable = "optional_metric_disabled"
			case sex != "male" && sex != "female":
				point.Unavailable = "reference_sex_required"
			case !found:
				point.Unavailable = "validated_reference_pack_required"
			default:
				posture := "none"
				axis := age
				if metric == "weightForLength" {
					point.Axis = "lengthCm"
					var length Observation
					posture = ""
					if raw, ok := obs["height"]; ok && json.Unmarshal(raw, &length) == nil {
						posture = length.Posture
					}
					if posture == "" {
						if raw, ok := obs["posture"]; ok {
							json.Unmarshal(raw, &posture)
						}
					}
					lengthAt := length.MeasuredAt
					if lengthAt == "" {
						lengthAt = at
					}
					lengthTime, e := time.Parse(time.RFC3339Nano, lengthAt)
					if e != nil || length.Unit != "cm" || !finite(length.Value) || length.Value <= 0 || posture != "recumbent" || lengthTime.In(zone).Format("2006-01-02") != civil.Format("2006-01-02") {
						point.Unavailable = "matching_recumbent_length_required"
						break
					}
					axis = length.Value
					point.LengthCm = &axis
				}
				if metric == "height" {
					posture = o.Posture
					if posture == "" {
						if p, ok := obs["posture"]; ok {
							json.Unmarshal(p, &posture)
						}
					}
				}
				point.Unavailable = "metric_unit_posture_or_age_outside_domain"
				for _, table := range pack.Body.Data.Tables {
					if table.Sex == sex && table.Metric == metric && table.Unit == o.Unit && table.Posture == posture {
						z, e := table.Z(point.Reference, axis, o.Value)
						if e == nil {
							point.Z = &z
							point.Percentile, point.PercentileUnavailable = growthPercentile(point.Reference, z)
							point.PackID = pack.ID
							point.Unavailable = ""
						} else if e.Error() == "cdc_extended_bmi_reference_required" {
							point.PackID = pack.ID
							point.Unavailable = "cdc_extended_bmi_reference_required"
						}
						break
					}
				}
			}
			points = append(points, point)
		}
	}
	if err = visits.Err(); err != nil {
		core.Fail(w, r, err)
		return
	}
	reason := ""
	if len(packs) == 0 {
		reason = "validated_reference_pack_required"
	}
	zone, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	now := s.e.Now().In(zone)
	currentDay := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	core.Reply(w, 200, map[string]any{"enabled": len(packs) > 0, "reason": reason, "dob": dob, "dobEstimated": dobEstimated, "sex": sex, "ageBasis": "chronological", "capabilities": capabilities, "references": references, "bands": bands, "bandsByMetric": bandsByMetric, "bandsRestrictedForCDCBMI": cdcBMICurves, "points": points, "correctionPath": "/api/v1/staff/visits/{id}/observations", "currentReference": ReferenceFor(birth, currentDay), "optionalMetricsSetting": "growth.optionalMetrics", "referencePolicy": strings.Join([]string{"WHO before exact second birthday", "CDC thereafter", "no extrapolation"}, "; ")})
}
