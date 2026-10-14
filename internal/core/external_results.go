package core

// These fixed predicates use the records alias r. A canonical merge never grants
// authority over an external result's original patient or visit.
// Ordinary records are exempt only when no external result actually links them.
const ExternalRecordIntegrity = `((r.kind<>'external_test_result' AND NOT EXISTS(SELECT 1 FROM external_results linked WHERE linked.record_id=r.id)) OR EXISTS(SELECT 1 FROM external_results x WHERE r.kind='external_test_result' AND x.record_id=r.id AND x.patient_id=r.patient_id AND COALESCE(x.visit_id,'')=COALESCE(r.visit_id,'') AND json_extract(r.body,'$.externalResultId')=x.id AND ((x.source_id IS NULL AND r.source_id IS NULL) OR EXISTS(SELECT 1 FROM external_results p WHERE p.id=x.source_id AND p.record_id=r.source_id AND p.patient_id=x.patient_id AND COALESCE(p.visit_id,'')=COALESCE(x.visit_id,''))) AND (x.visit_id IS NULL OR EXISTS(SELECT 1 FROM visits v WHERE v.id=x.visit_id AND v.patient_id=x.patient_id))))`

// Staff retain signed historical originals while a correction awaits review.
const ExternalSignedRecord = ExternalRecordIntegrity + ` AND ((r.kind<>'external_test_result' AND NOT EXISTS(SELECT 1 FROM external_results linked WHERE linked.record_id=r.id)) OR (r.status='signed' AND COALESCE(r.signed_by,'')<>'' AND COALESCE(r.signed_at,'')<>'' AND EXISTS(SELECT 1 FROM external_results x WHERE r.kind='external_test_result' AND x.record_id=r.id AND x.status IN ('reviewed_signed','superseded'))))`

// A single successor is enforced by the unique source link. Walk only the exact
// chain; a reviewed result elsewhere cannot qualify a draft or another branch.
const ExternalGuardianRecord = ExternalSignedRecord + ` AND ((r.kind<>'external_test_result' AND NOT EXISTS(SELECT 1 FROM external_results linked WHERE linked.record_id=r.id)) OR EXISTS(
 WITH RECURSIVE chain(id,source_id,patient_id,visit_id,record_id,status) AS (
 SELECT id,source_id,patient_id,visit_id,record_id,status FROM external_results WHERE record_id=r.id
 UNION SELECT x.id,x.source_id,x.patient_id,x.visit_id,x.record_id,x.status FROM external_results x JOIN chain c ON x.source_id=c.id OR c.source_id=x.id
 ) SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM chain c LEFT JOIN records cr ON cr.id=c.record_id WHERE c.patient_id<>r.patient_id OR COALESCE(c.visit_id,'')<>COALESCE(r.visit_id,'') OR cr.id IS NULL OR cr.patient_id<>c.patient_id OR COALESCE(cr.visit_id,'')<>COALESCE(c.visit_id,'') OR cr.kind<>'external_test_result' OR COALESCE(json_extract(cr.body,'$.externalResultId'),'')<>c.id OR cr.restricted<>0 OR (c.source_id IS NULL AND cr.source_id IS NOT NULL) OR (c.source_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM chain parent WHERE parent.id=c.source_id AND parent.record_id=cr.source_id)))
 AND (SELECT COUNT(*) FROM chain c WHERE NOT EXISTS(SELECT 1 FROM external_results child WHERE child.source_id=c.id))=1
 AND EXISTS(SELECT 1 FROM chain c JOIN records tip ON tip.id=c.record_id WHERE c.status='reviewed_signed' AND tip.status='signed' AND COALESCE(tip.signed_by,'')<>'' AND COALESCE(tip.signed_at,'')<>'' AND NOT EXISTS(SELECT 1 FROM external_results child WHERE child.source_id=c.id))
 ))`
