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
var prescriptionPatientFieldKeys = []string{"patientFileNumber", "patientName", "printDate", "patientAge", "patientWeight"}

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

func cairoDay(now time.Time) time.Time {
	if zone, err := time.LoadLocation("Africa/Cairo"); err == nil {
		now = now.In(zone)
	}
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}

// patientAgeText matches the app's age wording: whole years and months, or
// days during the first month. An unusable birth date prints nothing.
func patientAgeText(dob string, day time.Time, language string) string {
	birth, err := time.Parse("2006-01-02", dob)
	if err != nil || birth.After(day) {
		return ""
	}
	total := (day.Year()-birth.Year())*12 + int(day.Month()) - int(birth.Month())
	if day.Day() < birth.Day() {
		total--
	}
	if total == 0 {
		return ageQuantity(int(day.Sub(birth).Hours()/24), "day", language)
	}
	var parts []string
	if years := total / 12; years > 0 {
		parts = append(parts, ageQuantity(years, "year", language))
	}
	if months := total % 12; months > 0 {
		parts = append(parts, ageQuantity(months, "month", language))
	}
	if language == "en" {
		return strings.Join(parts, " ")
	}
	return strings.Join(parts, " و")
}

var ageUnits = map[string][6]string{
	// Arabic one, two, few (3-10), other; English one, other.
	"day":   {"يوم واحد", "يومان", "%d أيام", "%d يوم", "%d day", "%d days"},
	"month": {"شهر واحد", "شهران", "%d أشهر", "%d شهر", "%d month", "%d months"},
	"year":  {"سنة واحدة", "سنتان", "%d سنوات", "%d سنة", "%d year", "%d years"},
}

func ageQuantity(count int, unit, language string) string {
	labels := ageUnits[unit]
	var pattern string
	switch {
	case language == "en" && count == 1:
		pattern = labels[4]
	case language == "en":
		pattern = labels[5]
	case count == 1:
		pattern = labels[0]
	case count == 2:
		pattern = labels[1]
	case count%100 >= 3 && count%100 <= 10:
		pattern = labels[2]
	default:
		pattern = labels[3]
	}
	return strings.ReplaceAll(pattern, "%d", strconv.Itoa(count))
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
		case "patientAge":
			if patientID == "" {
				continue
			}
			var dob string
			var estimated bool
			if err := q.QueryRowContext(ctx, "SELECT COALESCE(dob,''),COALESCE(dob_estimated,0) FROM patients WHERE id=?", patientID).Scan(&dob, &estimated); err != nil {
				return docError(err)
			}
			if age := patientAgeText(dob, cairoDay(now), language); age != "" {
				// Worded, not "≈": no print font has that glyph, and one
				// uncovered character fails the whole page.
				if estimated && language == "en" {
					age = "about " + age
				} else if estimated {
					age += " تقريبا"
				}
				values[key] = age
			}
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
