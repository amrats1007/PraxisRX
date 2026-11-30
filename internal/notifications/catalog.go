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
	return []Category{{"registration", "التسجيل والأسرة", "Registration and Family"}, {"booking", "الحجز والمواعيد", "Booking and Appointments"}, {"attendance", "الحضور والانتظار والغرفة", "Attendance, Queue and Room"}, {"clinical", "السجلات والنتائج والقياسات", "Clinical Records, Results and Measurements"}, {"finance", "المدفوعات والاسترداد", "Payments and Refunds"}, {"administration", "الإدارة والسياسات والنسخ", "Administration, Policies and Backups"}, {"messages", "رسائل أولياء الأمور", "Guardian Messages"}, {"other", "تحديثات أخرى", "Other Updates"}}
}

// catalogLabels retains labels for current producers, privacy projections and
// historical actions. Only Catalog exposes editable source-event selectors.
func catalogLabels() []CatalogEvent {
	groups := []struct {
		category string
		rows     [][3]string
	}{
		{"registration", [][3]string{{"patient.create", "تسجيل مريض", "Patient Registered"}, {"patient.update", "تحديث بيانات المريض", "Patient Details Updated"}, {"patient.merge", "دمج ملفات المرضى", "Patient Files Merged"}, {"patient.guardian_demographics", "تحديث بيانات الأسرة", "Family Details Updated"}, {"binding.verify", "توثيق ارتباط ولي الأمر", "Guardian Link Verified"}, {"binding.revoke", "إلغاء ارتباط ولي الأمر", "Guardian Link Revoked"}, {"child.request", "طلب إضافة مريض", "Patient Link Requested"}, {"guardian.register", "تسجيل ولي أمر", "Guardian Registered"}, {"profile.update", "تحديث الملف الشخصي", "Profile Updated"}, {"reception.identity.changed", "تحديث بيانات المرضى", "Patient Identity Updated"}, {"patient.family.changed", "تحديث ارتباطات الأسرة", "Family Links Updated"}}},
		{"booking", [][3]string{{"booking_request.create", "طلب حجز جديد", "Booking Requested"}, {"booking_request.update", "تعديل طلب الحجز", "Booking Request Updated"}, {"booking_request.approve", "اعتماد طلب الحجز", "Booking Approved"}, {"booking_request.reject", "رفض طلب الحجز", "Booking Rejected"}, {"booking_request.cancel", "إلغاء طلب الحجز", "Booking Request Cancelled"}, {"booking_request.changed", "تحديث طلبات الحجز", "Booking Requests Updated"}, {"appointment.book", "حجز موعد", "Appointment Booked"}, {"appointment.update", "تعديل موعد", "Appointment Updated"}, {"appointment.cancel", "إلغاء موعد", "Appointment Cancelled"}, {"appointment.restore", "استعادة موعد", "Appointment Restored"}, {"appointment.swap", "تبديل المواعيد", "Appointments Swapped"}, {"appointment.reorder", "تغيير ترتيب المواعيد", "Appointments Reordered"}, {"appointment.no_show", "تسجيل عدم الحضور", "Appointment Marked Absent"}, {"appointment.funding", "تحديث تمويل الحجز", "Booking Funding Updated"}, {"reception.followups.changed", "تحديث المتابعات", "Follow-Ups Updated"}}},
		{"attendance", [][3]string{{"visit.arrive", "تسجيل الحضور", "Arrival Recorded"}, {"visit.cancel", "إلغاء زيارة", "Visit Cancelled"}, {"visit.restore", "استعادة زيارة", "Visit Restored"}, {"visit.unarrive", "إلغاء تسجيل الحضور", "Attendance Reverted"}, {"visit.room_entry", "دخول الغرفة", "Entered Room"}, {"visit.room_exit", "الخروج من الغرفة", "Left Room"}, {"visit.finish", "تم الكشف", "Consultation Completed"}, {"visit.finalize", "إغلاق الزيارة", "Visit Closed"}, {"visit.carry_forward", "ترحيل زيارة", "Visit Carried Forward"}, {"visit.queue", "تحديث الانتظار", "Queue Updated"}, {"visit.queue_reorder", "تغيير ترتيب الانتظار", "Queue Reordered"}, {"visit.registration", "تحديث تسجيل الزيارة", "Visit Registration Updated"}, {"visit.payment_choice", "اختيار سداد الزيارة", "Visit Payment Choice Updated"}, {"visit.preferences", "تحديث تفضيلات الزيارة", "Visit Preferences Updated"}, {"reception.queue.changed", "تحديث قائمة الاستقبال", "Reception Queue Updated"}, {"workday_rollover", "بدء يوم العمل", "Workday Started"}}},
		{"clinical", [][3]string{{"record.create", "حفظ سجل سريري", "Clinical Record Saved"}, {"diagnosis.catalog.add", "إضافة تشخيص إلى الدليل", "Diagnosis Added to Catalog"}, {"record.update", "تحديث سجل سريري", "Clinical Record Updated"}, {"record.restrict", "تحديث إتاحة السجل", "Record Visibility Updated"}, {"record.vaccination_history", "حفظ تاريخ التطعيمات", "Vaccination History Saved"}, {"record.vaccination_recommendation", "حفظ توصية تطعيم", "Vaccination Recommendation Saved"}, {"record.vaccination_encounter", "حفظ إعطاء تطعيم", "Vaccination Encounter Saved"}, {"vaccine.administer", "إعطاء تطعيم", "Vaccine Administered"}, {"profile.create", "حفظ التاريخ المرضي", "Medical History Saved"}, {"visit.observations", "حفظ القياسات", "Measurements Saved"}, {"test.create", "طلب فحص", "Test Ordered"}, {"test.update", "تحديث طلب فحص", "Test Order Updated"}, {"test.cancel", "إلغاء طلب فحص", "Test Cancelled"}, {"test.result", "حفظ نتيجة فحص", "Test Result Saved"}, {"test.review", "مراجعة نتيجة فحص", "Test Result Reviewed"}, {"test.restrict", "تحديث إتاحة نتيجة", "Result Visibility Updated"}, {"test.attachment", "إرفاق نتيجة فحص", "Test Result Attached"}, {"external.capture", "تسجيل نتيجة خارجية", "External Result Recorded"}, {"external.correct", "تصحيح نتيجة خارجية", "External Result Corrected"}, {"external.review", "مراجعة نتيجة خارجية", "External Result Reviewed"}, {"external.attachment", "إرفاق نتيجة خارجية", "External Result Attached"}, {"record.changed", "تحديث السجلات", "Records Updated"}, {"record.visibility.changed", "تحديث إتاحة السجلات", "Record Availability Updated"}, {"test.visibility.changed", "تحديث إتاحة الفحوص", "Test Availability Updated"}, {"external.visibility.changed", "تحديث إتاحة النتائج الخارجية", "External Result Availability Updated"}, {"attachment.upload", "رفع مرفق", "Attachment Uploaded"}, {"attachment.changed", "تحديث المرفقات", "Attachments Updated"}}},
		{"finance", [][3]string{{"payment.cash", "تسجيل إيصال", "Payment Receipt Recorded"}, {"payment.advance", "تسجيل دفعة مقدمة", "Advance Recorded"}, {"payment.allocate", "توزيع دفعة", "Payment Allocated"}, {"transfer.report", "الإبلاغ عن تحويل", "Transfer Reported"}, {"transfer.verify", "توثيق تحويل", "Transfer Verified"}, {"transfer.reject", "رفض تحويل", "Transfer Rejected"}, {"charge.adjust", "تعديل الرسوم", "Charge Adjusted"}, {"register.open", "فتح صندوق", "Register Opened"}, {"register.close", "إغلاق صندوق", "Register Closed"}, {"refund.request", "طلب استرداد", "Refund Requested"}, {"refund.visit.request", "طلب استرداد زيارة", "Visit Refund Requested"}, {"refund.approve", "اعتماد استرداد", "Refund Approved"}, {"refund.reject", "رفض استرداد", "Refund Rejected"}, {"refund.execute", "تنفيذ استرداد", "Refund Executed"}, {"refund.reception.execute", "تنفيذ استرداد الاستقبال", "Reception Refund Executed"}}},
		{"inventory", [][3]string{{"stock.product.create", "إضافة منتج", "Product Added"}, {"stock.receive", "توريد مخزون", "Stock Received"}, {"stock.containers.open", "فتح عبوة", "Container Opened"}, {"stock.containers.adjust", "تسوية عبوة", "Container Adjusted"}, {"stock.containers.quarantine", "عزل عبوة", "Container Quarantined"}, {"stock.containers.release", "إنهاء عزل عبوة", "Container Released"}, {"stock.containers.waste", "تسجيل هالك", "Waste Recorded"}, {"stock.lots.quarantine", "عزل دفعة", "Lot Quarantined"}, {"stock.lots.release", "إنهاء عزل دفعة", "Lot Released"}, {"stock.discrepancy.resolve", "تسوية فرق الجرد", "Stock Discrepancy Resolved"}}},
		{"administration", [][3]string{{"settings.update", "تحديث إعدادات العيادة", "Clinic Settings Updated"}, {"notification.policy.update", "تحديث سياسة الإشعارات", "Notification Policy Updated"}, {"holiday.calendar.changed", "تحديث الأجازات", "Holiday Calendar Updated"}, {"registration.sources.changed", "تحديث مصادر التسجيل", "Registration Sources Updated"}, {"user.create", "إضافة حساب", "Account Created"}, {"user.access", "تحديث صلاحيات حساب", "Account Access Updated"}, {"credential.reissue", "إعادة إصدار بيانات الدخول", "Credentials Reissued"}, {"account.profile.update", "تحديث بيانات الحساب", "Account Profile Updated"}, {"access_role.create", "إضافة دور وصول", "Access Role Created"}, {"access_role.update", "تحديث دور وصول", "Access Role Updated"}, {"access_role.delete", "حذف دور وصول", "Access Role Deleted"}, {"policy.version", "تحديث سياسة العيادة", "Clinic Policy Updated"}, {"policy.footer", "تحديث ظهور السياسات في التذييل", "Policy Footer Visibility Updated"}, {"policy.requirement", "تحديث إلزام الموافقة على السياسات", "Policy Sign-up Requirement Updated"}, {"policies.acknowledge", "إقرار السياسات", "Policies Acknowledged"}, {"backup.snapshot", "إنشاء نسخة احتياطية", "Backup Created"}, {"backup.r2.configure", "تحديث إعدادات النسخ السحابي", "Cloud Backup Settings Updated"}, {"backup.r2.upload", "رفع نسخة احتياطية", "Backup Uploaded"}, {"backup.recovery.initialize", "إنشاء حزمة استرداد", "Recovery Package Created"}, {"backup.export.snapshot", "تصدير نسخة مشفرة", "Encrypted Backup Exported"}, {"branding.upload", "تحديث شعار العيادة", "Clinic Logo Updated"}, {"print_template.create", "حفظ قالب طباعة", "Print Template Saved"}, {"print_template.publish", "نشر قالب طباعة", "Print Template Published"}, {"print_template.physical_test", "تسجيل اختبار طباعة", "Print Test Recorded"}, {"print_template.delete", "حذف قالب طباعة", "Print Template Deleted"}, {"print_paper.upload", "رفع خلفية طباعة", "Print Background Uploaded"}, {"record.print", "طباعة مستند", "Document Printed"}}},
		{"messages", [][3]string{{"conversation.message", "رسالة جديدة", "New Message"}}},
		{"other", [][3]string{{"other.update", "تحديث آخر", "Other Update"}}},
		{"administration", [][3]string{{"clinic.setup", "إعداد العيادة", "Clinic Setup Completed"}, {"password.change", "تغيير كلمة المرور", "Password Changed"}, {"administrator.recover", "استرداد حساب إدارة", "Administrator Account Recovered"}}},
		{"administration", [][3]string{{"reception.preferences", "تحديث تفضيلات الاستقبال", "Reception Preferences Updated"}}},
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
	return CatalogEvent{ID: "other.update", Category: "other", TitleAr: "تحديث آخر", TitleEn: "Other Update"}
}
