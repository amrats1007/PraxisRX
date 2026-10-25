package operations

import (
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// Scheduling metadata for the two original families; clinical and financial
// records keep their independent access rules and are not projected here.
func (s *Service) mergeVisits(w http.ResponseWriter, r *http.Request) {
	if !mergeClaimed(core.ActorFrom(r.Context())) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	current, err := receptionStoredActor(r.Context(), tx, core.ActorFrom(r.Context()).ID)
	if err != nil || !mergeClaimed(current) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	source, target := r.PathValue("id"), r.URL.Query().Get("targetId")
	if source == target || !req(target) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	for _, id := range []string{source, target} {
		if err := existsPatient(r.Context(), tx, id); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	out, err := pageRows(w, r, tx, `WITH RECURSIVE
 source_family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN source_family f ON p.canonical_id=f.id),
 target_family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN target_family f ON p.canonical_id=f.id),
 timeline AS (
 SELECT v.id,'visit' AS kind,v.patient_id,CAST(n.number AS TEXT) AS patient_number,
 CASE WHEN v.patient_id IN (SELECT id FROM source_family) THEN 'source' ELSE 'target' END AS side,
 v.status,COALESCE(l.lifecycle,'open') AS lifecycle,v.visit_type,v.priority,v.slot_at,v.arrived_at,v.created_at,
 bp.booking_day,bp.booking_order,a.start_at AS appointment_start_at,v.queue_order,
 COALESCE(NULLIF(v.arrived_at,''),NULLIF(v.slot_at,''),v.created_at) AS sort_at
 FROM visits v LEFT JOIN patient_numbers n ON n.patient_id=v.patient_id
 LEFT JOIN visit_lifecycle l ON l.visit_id=v.id
 LEFT JOIN appointments a ON a.id=v.appointment_id
 LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE v.patient_id IN (SELECT id FROM source_family UNION SELECT id FROM target_family)
 UNION ALL
 SELECT a.id,'booking',a.patient_id,CAST(n.number AS TEXT),
 CASE WHEN a.patient_id IN (SELECT id FROM source_family) THEN 'source' ELSE 'target' END,
 a.status,NULL,a.visit_type,a.priority,a.start_at,NULL,a.created_at,
 bp.booking_day,bp.booking_order,a.start_at,NULL,COALESCE(NULLIF(bp.booking_day,''),NULLIF(a.start_at,''),a.created_at)
 FROM appointments a LEFT JOIN patient_numbers n ON n.patient_id=a.patient_id
 LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE a.patient_id IN (SELECT id FROM source_family UNION SELECT id FROM target_family)
 AND NOT EXISTS(SELECT 1 FROM visits v WHERE v.appointment_id=a.id)
 ) SELECT * FROM timeline ORDER BY sort_at DESC,booking_order,kind,id`, source, target)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	labels, err := rows(r.Context(), tx, `SELECT json_extract(t.value,'$.id') AS id,json_extract(t.value,'$.nameAr') AS name_ar,json_extract(t.value,'$.nameEn') AS name_en FROM settings s,json_each(s.value,'$.visitTypes') t WHERE s.key='schedule'`)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	byID := map[any]map[string]any{}
	for _, label := range labels {
		byID[label["id"]] = label
	}
	for _, entry := range out {
		if label := byID[entry["visitType"]]; label != nil {
			entry["visitTypeNameAr"], entry["visitTypeNameEn"] = label["nameAr"], label["nameEn"]
		}
	}
	core.Reply(w, 200, out)
}
