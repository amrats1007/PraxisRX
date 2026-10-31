package notifications

import "github.com/misktech/praxisrx/internal/core"

type Category struct {
	ID      string `json:"id"`
	TitleAr string `json:"titleAr"`
	TitleEn string `json:"titleEn"`
}
type CatalogEvent struct {
	ID            string `json:"id"`
	Category      string `json:"category"`
	TitleAr       string `json:"titleAr"`
	TitleEn       string `json:"titleEn"`
	DescriptionAr string `json:"descriptionAr,omitempty"`
	DescriptionEn string `json:"descriptionEn,omitempty"`
}

func Categories() []Category {
	return []Category{{"registration", "التسجيل والأسرة", "Registration and family"}, {"booking", "الحجز والمواعيد", "Booking and appointments"}, {"attendance", "الحضور والانتظار والغرفة", "Attendance, queue and room"}, {"clinical", "السجلات والنتائج والقياسات", "Clinical records, results and measurements"}, {"chat", "المحادثات", "Conversations"}, {"finance", "المدفوعات والاسترداد", "Payments and refunds"}, {"administration", "الإدارة والسياسات والنسخ", "Administration, policies and backups"}, {"other", "تحديثات أخرى", "Other updates"}}
}

// catalogLabels retains labels for current producers, privacy projections and
// historical actions. Only Catalog exposes editable source-event selectors.
func catalogLabels() []CatalogEvent {
	groups := []struct {
		category string
		rows     [][3]string
	}{
		{"registration", [][3]string{{"patient.create", "تسجيل مريض", "Patient registered"}, {"patient.update", "تحديث بيانات المريض", "Patient details updated"}, {"patient.merge", "دمج ملفات المرضى", "Patient files merged"}, {"patient.guardian_demographics", "تحديث بيانات الأسرة", "Family details updated"}, {"binding.verify", "توثيق ارتباط ولي الأمر", "Guardian link verified"}, {"binding.revoke", "إلغاء ارتباط ولي الأمر", "Guardian link revoked"}, {"child.request", "طلب إضافة مريض", "Patient link requested"}, {"guardian.register", "تسجيل ولي أمر", "Guardian registered"}, {"profile.update", "تحديث الملف الشخصي", "Profile updated"}, {"reception.identity.changed", "تحديث بيانات المرضى", "Patient identity updated"}, {"patient.family.changed", "تحديث ارتباطات الأسرة", "Family links updated"}}},
		{"booking", [][3]string{{"booking_request.create", "طلب حجز جديد", "Booking requested"}, {"booking_request.approve", "اعتماد طلب الحجز", "Booking approved"}, {"booking_request.reject", "رفض طلب الحجز", "Booking rejected"}, {"booking_request.cancel", "إلغاء طلب الحجز", "Booking request cancelled"}, {"booking_request.changed", "تحديث طلبات الحجز", "Booking requests updated"}, {"appointment.book", "حجز موعد", "Appointment booked"}, {"appointment.update", "تعديل موعد", "Appointment updated"}, {"appointment.cancel", "إلغاء موعد", "Appointment cancelled"}, {"appointment.restore", "استعادة موعد", "Appointment restored"}, {"appointment.swap", "تبديل المواعيد", "Appointments swapped"}, {"appointment.reorder", "تغيير ترتيب المواعيد", "Appointments reordered"}, {"appointment.no_show", "تسجيل عدم الحضور", "Appointment marked absent"}, {"appointment.funding", "تحديث تمويل الحجز", "Booking funding updated"}, {"reception.followups.changed", "تحديث المتابعات", "Follow-ups updated"}}},
		{"attendance", [][3]string{{"visit.arrive", "تسجيل الحضور", "Arrival recorded"}, {"visit.cancel", "إلغاء زيارة", "Visit cancelled"}, {"visit.restore", "استعادة زيارة", "Visit restored"}, {"visit.room_entry", "دخول الغرفة", "Entered room"}, {"visit.room_exit", "الخروج من الغرفة", "Left room"}, {"visit.finish", "تم الكشف", "Consultation completed"}, {"visit.finalize", "إغلاق الزيارة", "Visit closed"}, {"visit.carry_forward", "ترحيل زيارة", "Visit carried forward"}, {"visit.queue", "تحديث الانتظار", "Queue updated"}, {"visit.queue_reorder", "تغيير ترتيب الانتظار", "Queue reordered"}, {"visit.registration", "تحديث تسجيل الزيارة", "Visit registration updated"}, {"visit.payment_choice", "اختيار سداد الزيارة", "Visit payment choice updated"}, {"visit.preferences", "تحديث تفضيلات الزيارة", "Visit preferences updated"}, {"reception.queue.changed", "تحديث قائمة الاستقبال", "Reception queue updated"}, {"workday_rollover", "بدء يوم العمل", "Workday started"}}},
		{"clinical", [][3]string{{"record.create", "حفظ سجل سريري", "Clinical record saved"}, {"record.update", "تحديث سجل سريري", "Clinical record updated"}, {"record.restrict", "تحديث إتاحة السجل", "Record visibility updated"}, {"record.vaccination_history", "حفظ تاريخ التطعيمات", "Vaccination history saved"}, {"record.vaccination_recommendation", "حفظ توصية تطعيم", "Vaccination recommendation saved"}, {"record.vaccination_encounter", "حفظ إعطاء تطعيم", "Vaccination encounter saved"}, {"vaccine.administer", "إعطاء تطعيم", "Vaccine administered"}, {"profile.create", "حفظ التاريخ المرضي", "Medical history saved"}, {"visit.observations", "حفظ القياسات", "Measurements saved"}, {"test.create", "طلب فحص", "Test ordered"}, {"test.update", "تحديث طلب فحص", "Test order updated"}, {"test.cancel", "إلغاء طلب فحص", "Test cancelled"}, {"test.result", "حفظ نتيجة فحص", "Test result saved"}, {"test.review", "مراجعة نتيجة فحص", "Test result reviewed"}, {"test.restrict", "تحديث إتاحة نتيجة", "Result visibility updated"}, {"test.attachment", "إرفاق نتيجة فحص", "Test result attached"}, {"external.capture", "تسجيل نتيجة خارجية", "External result recorded"}, {"external.correct", "تصحيح نتيجة خارجية", "External result corrected"}, {"external.review", "مراجعة نتيجة خارجية", "External result reviewed"}, {"external.attachment", "إرفاق نتيجة خارجية", "External result attached"}, {"record.changed", "تحديث السجلات", "Records updated"}, {"record.visibility.changed", "تحديث إتاحة السجلات", "Record availability updated"}, {"test.visibility.changed", "تحديث إتاحة الفحوص", "Test availability updated"}, {"external.visibility.changed", "تحديث إتاحة النتائج الخارجية", "External result availability updated"}, {"attachment.upload", "رفع مرفق", "Attachment uploaded"}, {"attachment.changed", "تحديث المرفقات", "Attachments updated"}}},
		{"chat", [][3]string{{"chat.create", "إنشاء محادثة", "Conversation created"}, {"chat.message", "رسالة جديدة", "New message"}, {"chat.save_clinical", "حفظ رسالة في السجل", "Message saved to clinical record"}}},
		{"finance", [][3]string{{"payment.cash", "تسجيل إيصال", "Payment receipt recorded"}, {"payment.advance", "تسجيل دفعة مقدمة", "Advance recorded"}, {"payment.allocate", "توزيع دفعة", "Payment allocated"}, {"transfer.report", "الإبلاغ عن تحويل", "Transfer reported"}, {"transfer.verify", "توثيق تحويل", "Transfer verified"}, {"transfer.reject", "رفض تحويل", "Transfer rejected"}, {"charge.adjust", "تعديل الرسوم", "Charge adjusted"}, {"register.open", "فتح صندوق", "Register opened"}, {"register.close", "إغلاق صندوق", "Register closed"}, {"refund.request", "طلب استرداد", "Refund requested"}, {"refund.visit.request", "طلب استرداد زيارة", "Visit refund requested"}, {"refund.approve", "اعتماد استرداد", "Refund approved"}, {"refund.reject", "رفض استرداد", "Refund rejected"}, {"refund.execute", "تنفيذ استرداد", "Refund executed"}, {"refund.reception.execute", "تنفيذ استرداد الاستقبال", "Reception refund executed"}}},
		{"inventory", [][3]string{{"stock.product.create", "إضافة منتج", "Product added"}, {"stock.receive", "توريد مخزون", "Stock received"}, {"stock.containers.open", "فتح عبوة", "Container opened"}, {"stock.containers.adjust", "تسوية عبوة", "Container adjusted"}, {"stock.containers.quarantine", "عزل عبوة", "Container quarantined"}, {"stock.containers.release", "إنهاء عزل عبوة", "Container released"}, {"stock.containers.waste", "تسجيل هالك", "Waste recorded"}, {"stock.lots.quarantine", "عزل دفعة", "Lot quarantined"}, {"stock.lots.release", "إنهاء عزل دفعة", "Lot released"}, {"stock.discrepancy.resolve", "تسوية فرق الجرد", "Stock discrepancy resolved"}}},
		{"administration", [][3]string{{"settings.update", "تحديث إعدادات العيادة", "Clinic settings updated"}, {"notification.policy.update", "تحديث سياسة الإشعارات", "Notification policy updated"}, {"holiday.calendar.changed", "تحديث الأجازات", "Holiday calendar updated"}, {"registration.sources.changed", "تحديث مصادر التسجيل", "Registration sources updated"}, {"application.close", "إغلاق تطبيق", "Application closed"}, {"application.open", "فتح تطبيق", "Application opened"}, {"data.close", "إغلاق بيانات", "Data closed"}, {"data.open", "فتح بيانات", "Data opened"}, {"user.create", "إضافة حساب", "Account created"}, {"user.access", "تحديث صلاحيات حساب", "Account access updated"}, {"credential.reissue", "إعادة إصدار بيانات الدخول", "Credentials reissued"}, {"account.profile.update", "تحديث بيانات الحساب", "Account profile updated"}, {"access_role.create", "إضافة دور وصول", "Access role created"}, {"access_role.update", "تحديث دور وصول", "Access role updated"}, {"access_role.delete", "حذف دور وصول", "Access role deleted"}, {"policy.version", "تحديث سياسة العيادة", "Clinic policy updated"}, {"policies.acknowledge", "إقرار السياسات", "Policies acknowledged"}, {"backup.snapshot", "إنشاء نسخة احتياطية", "Backup created"}, {"backup.r2.configure", "تحديث إعدادات النسخ السحابي", "Cloud backup settings updated"}, {"backup.r2.upload", "رفع نسخة احتياطية", "Backup uploaded"}, {"backup.recovery.initialize", "إنشاء حزمة استرداد", "Recovery package created"}, {"backup.export.snapshot", "تصدير نسخة مشفرة", "Encrypted backup exported"}, {"branding.upload", "تحديث شعار العيادة", "Clinic logo updated"}, {"print_template.create", "حفظ قالب طباعة", "Print template saved"}, {"print_template.publish", "نشر قالب طباعة", "Print template published"}, {"print_template.physical_test", "تسجيل اختبار طباعة", "Print test recorded"}, {"print_paper.upload", "رفع خلفية طباعة", "Print background uploaded"}, {"record.print", "طباعة مستند", "Document printed"}}},
		{"other", [][3]string{{"other.update", "تحديث آخر", "Other update"}}},
		{"administration", [][3]string{{"clinic.setup", "إعداد العيادة", "Clinic setup completed"}, {"password.change", "تغيير كلمة المرور", "Password changed"}, {"administrator.recover", "استرداد حساب إدارة", "Administrator account recovered"}}},
		{"administration", [][3]string{{"reception.preferences", "تحديث تفضيلات الاستقبال", "Reception preferences updated"}}},
	}
	out := []CatalogEvent{}
	for _, g := range groups {
		for _, row := range g.rows {
			out = append(out, CatalogEvent{ID: row[0], Category: g.category, TitleAr: row[1], TitleEn: row[2]})
		}
	}
	return out
}

// Projection-only actions are safe display labels, never rule targets. Retired
// actions stay label-only for old bell history; future unknown sources inherit
// the other category. Rules continue to match the immutable source action.
var labelOnlyEvents = map[string]bool{
	"reception.identity.changed": true, "patient.family.changed": true, "booking_request.changed": true,
	"reception.followups.changed": true, "reception.queue.changed": true, "registration.sources.changed": true,
	"record.changed": true, "record.visibility.changed": true, "test.visibility.changed": true,
	"external.visibility.changed": true, "attachment.changed": true, "other.update": true,
	"visit.finalize": true, "visit.queue_reorder": true, "visit.preferences": true, "test.review": true, "external.review": true,
	"record.restrict": true, "test.restrict": true,
}

func Catalog() []CatalogEvent {
	out := []CatalogEvent{}
	for _, event := range catalogLabels() {
		if !labelOnlyEvents[event.ID] && !core.RetiredBusinessCommand(event.ID) {
			out = append(out, event)
		}
	}
	return out
}
func KnownCategory(id string) bool {
	for _, c := range Categories() {
		if c.ID == id {
			return true
		}
	}
	return false
}
func KnownEvent(id string) bool {
	for _, c := range Catalog() {
		if c.ID == id {
			return true
		}
	}
	return false
}
func EventFor(id string) CatalogEvent {
	for _, c := range catalogLabels() {
		if c.ID == id {
			return c
		}
	}
	return CatalogEvent{ID: "other.update", Category: "other", TitleAr: "تحديث آخر", TitleEn: "Other update"}
}
