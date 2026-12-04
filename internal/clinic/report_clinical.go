package clinic

import (
	"context"
	"database/sql"
	"sort"
)

func reportClinicalActivity(ctx context.Context, tx *sql.Tx, out map[string]any, a, b string) error {
	clinical, err := rows(ctx, tx, `WITH candidates AS (
 SELECT r.id,r.visit_id,r.patient_id,r.kind,r.body FROM visits v JOIN records r ON r.visit_id=v.id
 WHERE r.status='saved' AND substr(v.arrived_at,1,19)>=substr(?,1,19) AND substr(v.arrived_at,1,19)<substr(?,1,19)
 UNION ALL
 SELECT r.id,r.visit_id,r.patient_id,r.kind,r.body FROM records r WHERE r.status='saved' AND `+periodCreated+`
   AND NOT EXISTS(SELECT 1 FROM visits v WHERE v.id=r.visit_id)
 ) SELECT r.id,r.visit_id,r.body FROM candidates r WHERE
 CASE WHEN json_valid(r.body) THEN
   json_type(r.body,'$.diagnosisId') IS NOT NULL OR json_type(r.body,'$.diagnosis') IS NOT NULL OR
   json_type(r.body,'$.diagnoses') IS NOT NULL OR json_type(r.body,'$.provisionalDiagnosis') IS NOT NULL OR
   json_type(r.body,'$.finalDiagnosis') IS NOT NULL
 END AND NOT EXISTS(SELECT 1 FROM records child WHERE child.source_id=r.id AND child.status='saved'
   AND child.patient_id=r.patient_id AND child.kind=r.kind AND COALESCE(child.visit_id,'')=COALESCE(r.visit_id,''))`, a, b, a, b)
	if err != nil {
		return err
	}
	diagnosisCounts := map[string]int{}
	diagnosisMetadata := map[string]diagnosisEntry{}
	seen := map[string]bool{}
	for _, record := range clinical {
		body, ok := record["body"].(map[string]any)
		if !ok {
			continue
		}
		identity := record["id"].(string)
		if visit, ok := record["visitId"].(string); ok {
			identity = visit
		}
		for _, entry := range diagnosisLabels(body) {
			key := entry.Stage + "\x00" + entry.Label
			diagnosisMetadata[key] = entry
			dedup := identity + "\x00" + key
			if !seen[dedup] {
				seen[dedup] = true
				diagnosisCounts[key]++
			}
		}
	}
	keys := []string{}
	for key := range diagnosisCounts {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	diagnoses := []map[string]any{}
	for _, key := range keys {
		for i := range key {
			if key[i] == 0 {
				metadata := diagnosisMetadata[key]
				diagnoses = append(diagnoses, map[string]any{"stage": key[:i], "label": key[i+1:], "labelAr": metadata.LabelAr, "labelEn": metadata.LabelEn, "count": diagnosisCounts[key]})
				break
			}
		}
	}
	out["diagnoses"] = diagnoses
	workload, err := rows(ctx, tx, `WITH finished AS (
 SELECT actor_id,COUNT(DISTINCT resource) AS total FROM audit WHERE action='visit.finish' AND `+periodCreated+` GROUP BY actor_id
 ), saved AS (
 SELECT created_by,COUNT(*) AS total FROM records WHERE `+periodCreated+` GROUP BY created_by
 ) SELECT u.id AS actor_id,u.name AS actor_name,COALESCE(f.total,0) AS finished_visits,COALESCE(s.total,0) AS saved_records
 FROM users u LEFT JOIN finished f ON f.actor_id=u.id LEFT JOIN saved s ON s.created_by=u.id
 WHERE u.portal='staff' AND (f.total>0 OR s.total>0) ORDER BY u.name,u.id`, a, b, a, b)
	if err != nil {
		return err
	}
	out["doctorWorkload"] = workload
	vaccinations, err := reportVaccinationRegistrations(ctx, tx, a, b)
	if err != nil {
		return err
	}
	out["vaccinations"] = vaccinations
	return nil
}

type diagnosisEntry struct{ Label, Stage, LabelAr, LabelEn string }

func diagnosisLabels(body map[string]any) []diagnosisEntry {
	out := []diagnosisEntry{}
	if required(textField(body, "diagnosisId")) {
		ar, en := textField(body, "diagnosisNameAr"), textField(body, "diagnosisNameEn")
		label := ar
		if label == "" {
			label = en
		} else if en != "" && en != ar {
			label += " / " + en
		}
		if required(label) {
			stage := textField(body, "diagnosisType")
			if stage == "" {
				stage = "assessment"
			}
			out = append(out, diagnosisEntry{Label: label, Stage: stage, LabelAr: ar, LabelEn: en})
		}
	}
	var extract func(any, string)
	extract = func(value any, stage string) {
		switch v := value.(type) {
		case string:
			if required(v) {
				out = append(out, diagnosisEntry{Label: v, Stage: stage})
			}
		case []any:
			for _, entry := range v {
				extract(entry, stage)
			}
		case map[string]any:
			if s, ok := v["stage"].(string); ok && required(s) {
				stage = s
			}
			label, _ := v["name"].(string)
			if label == "" {
				label, _ = v["label"].(string)
			}
			if label == "" {
				label, _ = v["text"].(string)
			}
			if required(label) {
				out = append(out, diagnosisEntry{Label: label, Stage: stage})
			}
		}
	}
	extract(body["diagnosis"], "assessment")
	extract(body["diagnoses"], "assessment")
	extract(body["provisionalDiagnosis"], "provisional")
	extract(body["finalDiagnosis"], "final")
	return out
}
