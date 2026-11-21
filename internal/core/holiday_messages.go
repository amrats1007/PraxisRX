package core

// Coarse date availability is readable by operational accounts without granting
// them access to the administrative schedule document.
const HolidayAvailabilityPermissions = "queue.read|queue.manage|visits.manage|visits.create|appointments.manage|appointments.create|appointments.review|clinical.read|clinical.write|clinical.create|settings.manage|settings.create"

func holidayErrorMessage(details any, lang int) string {
	values, ok := details.(map[string]any)
	if !ok {
		return ""
	}
	day, _ := values["day"].(string)
	action, _ := values["action"].(string)
	labels := map[string][2]string{
		"directVisit":      {"تسجيل زيارة مباشرة", "register a direct visit"},
		"receptionBooking": {"الحجز من الاستقبال", "create a reception booking"},
		"attendance":       {"تسجيل حضور الحجز", "record booking attendance"},
		"guardianRequest":  {"إرسال طلب حجز", "submit a booking request"},
		"followupBooking":  {"حجز متابعة الطبيب", "book a doctor follow-up"},
		"bookingApproval":  {"تأكيد طلب الحجز", "confirm a booking request"},
		"reschedule":       {"نقل الحجز", "reschedule the booking"},
	}
	label, ok := labels[action]
	if !ok || day == "" {
		return ""
	}
	if lang == 1 {
		return "Cannot " + label[1] + " on " + day + ": the clinic is on holiday."
	}
	return "لا يُسمح بـ" + label[0] + " بتاريخ " + day + " لأنه يوم أجازة للعيادة."
}
