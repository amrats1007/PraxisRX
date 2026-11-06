package core

// VisitDateExpression selects a visit's booked/registered day. Attendance and
// record timestamps remain separate. alias is a trusted, internal SQL alias.
func VisitDateExpression(alias string) string {
	v := alias + "."
	return `COALESCE((SELECT NULLIF(bp.booking_day,'') FROM appointment_booking_positions bp WHERE bp.appointment_id=` + v + `appointment_id),` +
		`(SELECT NULLIF(a.start_at,'') FROM appointments a WHERE a.id=` + v + `appointment_id),` +
		`NULLIF(` + v + `slot_at,''),NULLIF(` + v + `arrived_at,''),NULLIF(` + v + `created_at,''),'')`
}
