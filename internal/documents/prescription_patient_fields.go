package documents

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// Patient identity fields a print template can place anywhere on the paper.
// They are optional static fields: a template prints only those it shows.
var prescriptionPatientFieldKeys = []string{"patientFileNumber", "patientName", "printDate", "patientWeight"}

type prescriptionPatientContext struct {
	RecordID  string `json:"recordId,omitempty"`
	PatientID string `json:"patientId,omitempty"`
	VisitID   string `json:"visitId,omitempty"`
}

func (l Layout) visiblePatientFieldKeys() []string {
	var keys []string
	for _, key := range prescriptionPatientFieldKeys {
		for _, field := range l.Fields {
			if field.Visible && field.Key == key {
				keys = append(keys, key)
				break
			}
		}
	}
	return keys
}

func printLanguage(acceptLanguage string) string {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(acceptLanguage)), "en") {
		return "en"
	}
	return "ar"
}

func printDateText(now time.Time, language string) string {
	zone, err := time.LoadLocation("Africa/Cairo")
	if err == nil {
		now = now.In(zone)
	}
	if language == "en" {
		return now.Format("02/01/2006")
	}
	return now.Format("2006/01/02")
}

type rowQuerier interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

// addPrescriptionPatientValues fills only the patient fields the layout shows.
func addPrescriptionPatientValues(ctx context.Context, q rowQuerier, l Layout, values map[string]string, patientID, visitID, acceptLanguage string, now time.Time) error {
	keys := l.visiblePatientFieldKeys()
	if len(keys) == 0 {
		return nil
	}
	language := printLanguage(acceptLanguage)
	for _, key := range keys {
		switch key {
		case "printDate":
			values[key] = printDateText(now, language)
		case "patientName":
			if patientID == "" {
				continue
			}
			var name string
			if err := q.QueryRowContext(ctx, "SELECT name FROM patients WHERE id=?", patientID).Scan(&name); err != nil {
				return docError(err)
			}
			values[key] = name
		case "patientFileNumber":
			if patientID == "" {
				continue
			}
			var number sql.NullString
			if err := q.QueryRowContext(ctx, "SELECT CAST(number AS TEXT) FROM patient_numbers WHERE patient_id=?", patientID).Scan(&number); err != nil && !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			values[key] = number.String
		case "patientWeight":
			if patientID == "" {
				continue
			}
			weight, err := prescriptionPatientWeight(ctx, q, patientID, visitID)
			if err != nil {
				return err
			}
			if weight != "" {
				unit := "كجم"
				if language == "en" {
					unit = "kg"
				}
				values[key] = weight + " " + unit
			}
		}
	}
	return nil
}

// The visit's weight is preferred; otherwise the patient's latest recorded weight.
func prescriptionPatientWeight(ctx context.Context, q rowQuerier, patientID, visitID string) (string, error) {
	var weight sql.NullFloat64
	query := `SELECT CAST(json_extract(observations,'$.weight.value') AS REAL) FROM visits
WHERE patient_id=? AND json_valid(observations) AND json_extract(observations,'$.weight.value') IS NOT NULL`
	args := []any{patientID}
	if visitID != "" {
		query += " ORDER BY id=? DESC, arrived_at DESC LIMIT 1"
		args = append(args, visitID)
	} else {
		query += " ORDER BY arrived_at DESC LIMIT 1"
	}
	if err := q.QueryRowContext(ctx, query, args...).Scan(&weight); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		return "", err
	}
	if !weight.Valid {
		return "", nil
	}
	return strconv.FormatFloat(weight.Float64, 'f', -1, 64), nil
}

// Resolve the clinical preview's patient through the same saved-record and
// visit checks used for requested-test previews.
func (s *Service) previewPatientValues(ctx context.Context, l Layout, c prescriptionPatientContext, values map[string]string, acceptLanguage string) error {
	if len(l.visiblePatientFieldKeys()) == 0 {
		return nil
	}
	a := core.ActorFrom(ctx)
	if a.Portal != "staff" || !core.CanAny(a, "clinical.read|records.read") {
		return core.E("forbidden", 403)
	}
	patient, visit := c.PatientID, c.VisitID
	if c.RecordID != "" {
		if err := s.e.DB.QueryRowContext(ctx, `SELECT patient_id,COALESCE(visit_id,'') FROM records r WHERE r.id=? AND r.kind='prescription' AND r.status='saved' AND `+core.ExternalSavedRecord, c.RecordID).Scan(&patient, &visit); err != nil {
			return docError(err)
		}
	} else if visit != "" {
		var exists int
		if err := s.e.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE id=? AND patient_id=?`, visit, patient).Scan(&exists); err != nil {
			return err
		}
		if exists != 1 {
			return core.E("not_found", 404)
		}
	}
	return addPrescriptionPatientValues(ctx, s.e.DB, l, values, patient, visit, acceptLanguage, s.e.Now())
}
