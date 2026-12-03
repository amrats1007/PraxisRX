package documents

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode"
)

const guardianClinicalVisibility = `r.restricted=0 AND NOT EXISTS(WITH RECURSIVE ancestors(id,source_id,restricted) AS (SELECT p.id,p.source_id,p.restricted FROM records p WHERE p.id=r.source_id UNION SELECT p.id,p.source_id,p.restricted FROM records p JOIN ancestors x ON p.id=x.source_id) SELECT 1 FROM ancestors WHERE restricted=1) AND (r.kind<>'test_result' OR EXISTS(SELECT 1 FROM test_orders t WHERE t.id=json_extract(r.body,'$.testOrderId') AND t.patient_id=r.patient_id AND t.status='resulted' AND t.restricted=0))` + " AND " + core.ExternalGuardianRecord
const guardianRecordVisibility = `r.status='saved' AND ` + guardianClinicalVisibility
const guardianArtifactVisibility = `r.status IN ('saved','superseded') AND ` + guardianClinicalVisibility

func (s *Service) artifacts(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	guardian := strings.Contains(r.URL.Path, "/guardian/")
	if guardian && actor.Portal != "guardian" || !guardian && (actor.Portal != "staff" || !(actor.Can("records.read") || actor.Can("clinical.read"))) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	record, patient := r.URL.Query().Get("recordId"), r.URL.Query().Get("patientId")
	if record == "" && patient == "" {
		core.Fail(w, r, core.E("record_or_patient_required", 400))
		return
	}
	query := "SELECT a.id,a.patient_id,a.record_id,a.template_id,a.template_version,a.record_version,a.hash,a.created_at FROM print_artifacts a JOIN records r ON r.id=a.record_id WHERE a.patient_id=r.patient_id AND " + core.ExternalSavedRecord
	args := []any{}
	if record != "" {
		query += " AND a.record_id=?"
		args = append(args, record)
	}
	if patient != "" {
		if guardian {
			query += " AND a.patient_id=?"
		} else {
			root, err := identity.CanonicalPatient(r.Context(), s.e.DB, patient)
			if err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					err = core.E("not_found", 404)
				} else if errors.Is(err, identity.ErrIdentityCycle) {
					err = core.E("invalid_patient_identity", 409)
				}
				core.Fail(w, r, err)
				return
			}
			patient = root
			query += " AND a.patient_id IN (WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id) SELECT id FROM family)"
		}
		args = append(args, patient)
	}
	if guardian {
		query += " AND " + guardianArtifactVisibility + " AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=r.patient_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
		args = append(args, actor.ID)
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	args = append(args, limit+1, offset)
	rows, err := s.e.DB.QueryContext(r.Context(), query+" ORDER BY a.created_at DESC,a.id DESC LIMIT ? OFFSET ?", args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	out := []Artifact{}
	for rows.Next() {
		var a Artifact
		if err = rows.Scan(&a.ID, &a.PatientID, &a.RecordID, &a.TemplateID, &a.TemplateVersion, &a.RecordVersion, &a.Hash, &a.CreatedAt); err != nil {
			core.Fail(w, r, err)
			return
		}
		out = append(out, a)
	}
	if err = rows.Err(); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.ReplyPage(w, limit, offset, out)
}

func (s *Service) recordsExport(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	guardian := strings.Contains(r.URL.Path, "/guardian/")
	patient := r.URL.Query().Get("patientId")
	var sourceSequence int64
	if err := s.e.DB.QueryRowContext(r.Context(), "SELECT COALESCE(MAX(rowid),0) FROM outbox").Scan(&sourceSequence); err != nil {
		core.Fail(w, r, err)
		return
	}
	if guardian && actor.Portal != "guardian" || !guardian && (actor.Portal != "staff" || !actor.Can("clinical.read")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if patient == "" {
		core.Fail(w, r, core.E("patient_required", 400))
		return
	}
	zone, _ := time.LoadLocation("Africa/Cairo")
	from, err := time.ParseInLocation("2006-01-02", r.URL.Query().Get("from"), zone)
	if err != nil {
		core.Fail(w, r, core.E("date_range_required", 400))
		return
	}
	to, err := time.ParseInLocation("2006-01-02", r.URL.Query().Get("to"), zone)
	if err != nil || to.Before(from) || to.Sub(from) > 366*24*time.Hour {
		core.Fail(w, r, core.E("bounded_date_range_required", 400))
		return
	}
	var name, dob string
	var dobEstimated bool
	query := "SELECT name,dob,dob_estimated FROM patients WHERE id=?"
	args := []any{patient}
	if guardian {
		query += " AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.patient_id=patients.id AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
		args = append(args, actor.ID)
	}
	if err = s.e.DB.QueryRowContext(r.Context(), query, args...).Scan(&name, &dob, &dobEstimated); err != nil {
		core.Fail(w, r, docError(err))
		return
	}
	query = "SELECT r.kind,r.status,r.created_at,r.body FROM records r WHERE r.patient_id=?"
	args = []any{patient}
	if guardian {
		query += " AND " + guardianRecordVisibility + " AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.patient_id=r.patient_id AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
		args = append(args, actor.ID)
	} else {
		query = "WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id) SELECT r.kind,r.status,r.created_at,r.body FROM records r WHERE r.patient_id IN (SELECT id FROM family)"
	}
	query += " AND " + core.ExternalRecordIntegrity
	query += " AND substr(r.created_at,1,19)>=substr(?,1,19) AND substr(r.created_at,1,19)<substr(?,1,19) ORDER BY r.created_at,r.id LIMIT 10001"
	args = append(args, core.Time(from), core.Time(to.AddDate(0, 0, 1)))
	rows, err := s.e.DB.QueryContext(r.Context(), query, args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	data := [][]string{}
	count := 0
	for rows.Next() {
		var kind, status, stamp, raw string
		if err = rows.Scan(&kind, &status, &stamp, &raw); err != nil {
			core.Fail(w, r, err)
			return
		}
		count++
		var body map[string]any
		if err = json.Unmarshal([]byte(raw), &body); err != nil {
			core.Fail(w, r, core.E("invalid_record_body", 422))
			return
		}
		keys := []string{}
		for key := range body {
			if kind == "treatment_plan" && key == "document" {
				continue // Formatting of the same words as "instructions".
			}
			keys = append(keys, key)
		}
		sort.Strings(keys)
		if len(keys) == 0 {
			data = append(data, []string{stamp, kind, status, "", ""})
		}
		for _, key := range keys {
			value := structuredClinicalText(body[key])
			for _, chunk := range timelineChunks(value) {
				data = append(data, []string{stamp, kind, status, key, chunk})
			}
		}
		if count > 10000 || len(data) > 10000 {
			core.Fail(w, r, core.E("report_too_large_narrow_dates", 422))
			return
		}
	}
	if err = rows.Err(); err != nil {
		core.Fail(w, r, err)
		return
	}
	for _, row := range data {
		if stamp, e := time.Parse(time.RFC3339Nano, row[0]); e == nil {
			row[0] = stamp.In(zone).Format("2006-01-02" + core.DateTimeSeparator + "15:04")
		}
	}
	format := r.URL.Query().Get("format")
	b, media, err := Export(format, "التاريخ الطبي / Medical Timeline - "+name+" (DOB "+patientDOBText(dob, dobEstimated)+")", []string{"التاريخ / Date", "النوع / Kind", "الحالة / Status", "الحقل / Field", "النص المدخل / Entered Text"}, data)
	if err != nil {
		core.Fail(w, r, core.E("export_failed", 422))
		return
	}
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		if guardian {
			var allowed int
			if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.patient_id=? AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1", patient, actor.ID).Scan(&allowed); err != nil {
				return err
			}
			if allowed == 0 {
				return core.E("not_found", 404)
			}
			var currentSequence int64
			if err := tx.QueryRowContext(r.Context(), "SELECT COALESCE(MAX(rowid),0) FROM outbox").Scan(&currentSequence); err != nil {
				return err
			}
			if currentSequence != sourceSequence {
				return core.E("conflict", 409)
			}
		}
		return nil
	})
	var required core.PermissionRequirements
	if !guardian {
		required = core.PermissionRequirements{"clinical.read"}
	}
	if err := s.e.AuditAccess(ctx, actor, required, nil, "data.export", "medical-timeline:"+patient); err != nil {
		core.Fail(w, r, err)
		return
	}
	binary(w, media, "medical-timeline."+format, b)
}

func structuredClinicalText(value any) string {
	switch v := value.(type) {
	case map[string]any:
		keys := []string{}
		for key := range v {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		labels := map[string]string{"name": "الاسم / Name", "amount": "الكمية / Amount", "unit": "الوحدة / Unit", "schedule": "الجدول / Schedule", "duration": "المدة / Duration", "instructions": "التعليمات / Instructions", "result": "النتيجة / Result"}
		parts := []string{}
		for _, key := range keys {
			label := labels[key]
			if label == "" {
				label = key
			}
			parts = append(parts, label+": "+structuredClinicalText(v[key]))
		}
		return strings.Join(parts, "\n")
	case []any:
		parts := []string{}
		for _, item := range v {
			parts = append(parts, structuredClinicalText(item))
		}
		return strings.Join(parts, "\n\n")
	default:
		return clinicalText(value)
	}
}

// Preserve every input rune while breaking long clinical fields into repeatable
// table rows; large notes paginate rather than disappearing or clipping.
func timelineChunks(text string) []string {
	runes := []rune(text)
	out := []string{}
	for len(runes) > 200 {
		end := 200
		for end < len(runes) && unicode.Is(unicode.Mn, runes[end]) {
			end++
		}
		out = append(out, string(runes[:end]))
		runes = runes[end:]
	}
	out = append(out, string(runes))
	return out
}
