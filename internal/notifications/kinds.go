package notifications

// A Kind is one switch an administrator understands: a short, curated list of
// events that need someone else's attention. Every other outbox event only
// refreshes open screens and never becomes a notification.
type Kind struct {
	ID            string   `json:"id"`
	Portal        string   `json:"portal"`
	TitleAr       string   `json:"titleAr"`
	TitleEn       string   `json:"titleEn"`
	DescriptionAr string   `json:"descriptionAr"`
	DescriptionEn string   `json:"descriptionEn"`
	Default       bool     `json:"default"`
	Sources       []Source `json:"-"`
}

// A Source is one outbox action that raises its kind for the kind's portal.
type Source struct {
	Action  string
	TitleAr string
	TitleEn string
	// Accepts lists the recipient's projected actions that count as seeing the
	// event. An empty list accepts only the source action itself.
	Accepts []string
	// Requires is a permission expression the recipient must hold.
	Requires string
	// Primary admits only the outbox row written by the command itself, never
	// rows a command inserts for other bookings or automatic messages.
	Primary bool
	// AlsoFrom admits a non-primary row written in the same instant by the
	// named command (the swapped target appointment).
	AlsoFrom string
	// Requester admits only the account that asked for the refund.
	Requester bool
}

func (s Source) Accept(projected string) bool {
	if len(s.Accepts) == 0 {
		return projected == s.Action
	}
	for _, action := range s.Accepts {
		if action == projected {
			return true
		}
	}
	return false
}

func refundOutcomes() []Source {
	return []Source{
		{Action: "refund.approve", TitleAr: "تم اعتماد طلب الاسترداد", TitleEn: "Refund Approved", Requester: true},
		{Action: "refund.reject", TitleAr: "تم رفض طلب الاسترداد", TitleEn: "Refund Rejected", Requester: true},
		{Action: "refund.execute", TitleAr: "تم صرف الاسترداد", TitleEn: "Refund Paid Out", Requester: true},
	}
}

var kinds = []Kind{
	{ID: "staff.booking_requests", Portal: "staff", Default: true,
		TitleAr: "طلبات الحجز من أولياء الأمور", TitleEn: "Booking Requests from Guardians",
		DescriptionAr: "عندما يرسل ولي الأمر طلب حجز أو يعدّله أو يلغيه. تصل لمن يراجع طلبات الحجز.", DescriptionEn: "When a guardian sends, edits or cancels a booking request. Sent to booking reviewers.",
		Sources: []Source{
			{Action: "booking_request.create", TitleAr: "طلب حجز جديد", TitleEn: "New Booking Request", Accepts: []string{"booking_request.create", "booking_request.changed"}, Requires: "appointments.review"},
			{Action: "booking_request.update", TitleAr: "تعديل طلب حجز", TitleEn: "Booking Request Edited", Requires: "appointments.review"},
			{Action: "booking_request.cancel", TitleAr: "إلغاء طلب حجز", TitleEn: "Booking Request Cancelled", Requires: "appointments.review"},
		}},
	{ID: "staff.refund_requests", Portal: "staff", Default: true,
		TitleAr: "طلبات الاسترداد بانتظار الاعتماد", TitleEn: "Refund Requests Awaiting Approval",
		DescriptionAr: "عند تقديم طلب استرداد يحتاج إلى اعتماد. تصل لمن يملك اعتماد الاسترداد.", DescriptionEn: "When a refund request needs approval. Sent to refund approvers.",
		Sources: []Source{
			{Action: "refund.request", TitleAr: "طلب استرداد جديد", TitleEn: "New Refund Request", Requires: "refunds.approve"},
			{Action: "refund.visit.request", TitleAr: "طلب استرداد جديد", TitleEn: "New Refund Request", Requires: "refunds.approve"},
		}},
	{ID: "staff.refund_outcomes", Portal: "staff", Default: true,
		TitleAr: "نتيجة طلبات الاسترداد", TitleEn: "Refund Request Outcomes",
		DescriptionAr: "عند اعتماد طلب استرداد قدّمته أو رفضه أو صرفه.", DescriptionEn: "When a refund you requested is approved, rejected or paid out.",
		Sources: refundOutcomes()},
	{ID: "staff.guardian_results", Portal: "staff", Default: true,
		TitleAr: "نتائج فحوص من أولياء الأمور", TitleEn: "Test Results from Guardians",
		DescriptionAr: "عندما يرسل ولي الأمر نتيجة فحص مطلوب. تصل لمن يطّلع على نتائج الفحوص.", DescriptionEn: "When a guardian sends a requested test result. Sent to staff who read test results.",
		Sources: []Source{
			{Action: "test.guardian_submit", TitleAr: "نتيجة فحص من ولي الأمر", TitleEn: "Test Result from Guardian"},
		}},
	{ID: "staff.guardian_messages", Portal: "staff", Default: true,
		TitleAr: "رسائل أولياء الأمور", TitleEn: "Messages from Guardians",
		DescriptionAr: "عند وصول رسالة جديدة من ولي أمر. تصل لمن يتابع الرسائل.", DescriptionEn: "When a guardian sends a new message. Sent to staff who handle messages.",
		Sources: []Source{
			{Action: "conversation.message", TitleAr: "رسالة جديدة من ولي الأمر", TitleEn: "New Message from Guardian", Primary: true},
		}},
	{ID: "guardian.appointments", Portal: "guardian", Default: true,
		TitleAr: "المواعيد وطلبات الحجز", TitleEn: "Appointments and Booking Requests",
		DescriptionAr: "عند تأكيد طلب الحجز، أو حجز موعد للطفل، أو تغيير موعده أو إلغائه.", DescriptionEn: "When a booking request is confirmed, or a child's appointment is booked, changed or cancelled.",
		Sources: []Source{
			{Action: "booking_request.approve", TitleAr: "تم تأكيد طلب الحجز", TitleEn: "Booking Request Confirmed"},
			{Action: "appointment.book", TitleAr: "تم حجز موعد جديد", TitleEn: "New Appointment Booked"},
			{Action: "appointment.update", TitleAr: "تم تغيير موعد", TitleEn: "Appointment Changed", Primary: true, AlsoFrom: "appointment.swap"},
			{Action: "appointment.swap", TitleAr: "تم تغيير موعد", TitleEn: "Appointment Changed"},
			{Action: "appointment.cancel", TitleAr: "تم إلغاء موعد", TitleEn: "Appointment Cancelled"},
		}},
	{ID: "guardian.results", Portal: "guardian", Default: true,
		TitleAr: "نتائج الفحوص", TitleEn: "Test Results",
		DescriptionAr: "عند توفر نتيجة فحص جديدة في ملف الطفل.", DescriptionEn: "When a new test result is available in a child's file.",
		Sources: []Source{
			{Action: "test.result", TitleAr: "نتيجة فحص جديدة", TitleEn: "New Test Result", Accepts: []string{"test.visibility.changed"}},
		}},
	{ID: "guardian.records", Portal: "guardian", Default: true,
		TitleAr: "السجلات الطبية", TitleEn: "Medical Records",
		DescriptionAr: "عند إضافة سجل طبي أو تطعيم جديد إلى ملف الطفل.", DescriptionEn: "When a new medical record or vaccination is added to a child's file.",
		Sources: []Source{
			{Action: "record.create", TitleAr: "سجل طبي جديد", TitleEn: "New Medical Record", Accepts: []string{"record.visibility.changed"}},
			{Action: "record.vaccination_encounter", TitleAr: "تطعيم جديد", TitleEn: "New Vaccination Recorded", Accepts: []string{"record.visibility.changed"}},
		}},
	{ID: "guardian.refunds", Portal: "guardian", Default: true,
		TitleAr: "الاسترداد", TitleEn: "Refunds",
		DescriptionAr: "عند اعتماد طلب استرداد قدّمه ولي الأمر أو رفضه أو صرفه.", DescriptionEn: "When a refund the guardian requested is approved, rejected or paid out.",
		Sources: refundOutcomes()},
	{ID: "guardian.messages", Portal: "guardian", Default: true,
		TitleAr: "رسائل العيادة", TitleEn: "Messages from the Clinic",
		DescriptionAr: "عند وصول رسالة جديدة من العيادة.", DescriptionEn: "When the clinic sends a new message.",
		Sources: []Source{
			{Action: "conversation.message", TitleAr: "رسالة جديدة من العيادة", TitleEn: "New Message from the Clinic", Primary: true},
		}},
}

// Kinds returns the curated kinds in display order: staff first, then guardians.
func Kinds() []Kind {
	return append([]Kind{}, kinds...)
}

func KindByID(id string) (Kind, bool) {
	for _, k := range kinds {
		if k.ID == id {
			return k, true
		}
	}
	return Kind{}, false
}

// SourceFor finds the kind an outbox action raises for a portal. Most actions
// raise none, and processing stops there before any database query.
func SourceFor(portal, action string) (Kind, Source, bool) {
	for _, k := range kinds {
		if k.Portal != portal {
			continue
		}
		for _, s := range k.Sources {
			if s.Action == action {
				return k, s, true
			}
		}
	}
	return Kind{}, Source{}, false
}

// Actions lists every source action of a kind, for history filters.
func (k Kind) Actions() []string {
	out := make([]string, 0, len(k.Sources))
	for _, s := range k.Sources {
		out = append(out, s.Action)
	}
	return out
}
