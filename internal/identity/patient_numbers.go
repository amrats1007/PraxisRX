package identity

// PatientNumberFields projects public references from a patients table aliased
// as p. Both are decimal strings, preserving all digits in JavaScript. Original
// patient IDs and canonical family IDs remain separate authoritative anchors.
const PatientNumberFields = `CAST((SELECT number FROM patient_numbers WHERE patient_id=p.id) AS TEXT) AS patient_number,
 CAST((WITH RECURSIVE ancestors(id,canonical_id) AS (
 SELECT id,canonical_id FROM patients WHERE id=p.id
 UNION SELECT parent.id,parent.canonical_id FROM patients parent JOIN ancestors a ON parent.id=a.canonical_id
 ) SELECT n.number FROM ancestors a JOIN patient_numbers n ON n.patient_id=a.id WHERE a.canonical_id IS NULL) AS TEXT) AS canonical_patient_number`
