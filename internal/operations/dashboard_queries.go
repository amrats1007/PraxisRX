package operations

import "github.com/misktech/praxisrx/internal/core"

// Keep the room projection independent of queue paging.
func dashboardRoomsQuery() string {
	patientDetails := "p.dob AS patient_dob,p.dob_estimated AS patient_dob_estimated,p.gender AS patient_gender,p.address AS patient_address,"
	return "SELECT rs.visit_id,v.patient_id,p.name AS patient_name," + patientDetails + "v.visit_type," + visitTypeNamesSQL("v.visit_type") + ",v.priority,v.arrived_at,v.slot_at,v.created_at,COALESCE((SELECT origin FROM visit_registration_origins WHERE visit_id=v.id),'') AS registration_origin,rs.entered_at," + patientNumberFields + " FROM room_sessions rs INDEXED BY active_room_visit CROSS JOIN visits v ON v.id=rs.visit_id CROSS JOIN patients p ON p.id=v.patient_id WHERE rs.exited_at IS NULL AND " + core.OpenVisitSQL("v") + " ORDER BY v.created_at DESC,v.id DESC"
}
