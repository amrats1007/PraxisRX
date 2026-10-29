//go:build windows

package main

import (
	"strings"
)

const clientWidth, clientHeight = 850, 712

type clientField struct {
	ID         int
	Class, Key string
	Style      uintptr
	X, Y, W, H int
}

func clientFieldsFor(lang string) []clientField {
	fields := []clientField{
		{3, "BUTTON", "language", 0x10000, 24, 23, 42, 42},
		{4, "BUTTON", "theme", 0x10000, 78, 23, 42, 42},
		{101, "EDIT", "", 0x800 | 0x80, 456, 247, 332, 24},
		{102, "EDIT", "", 0x800 | 4, 62, 240, 340, 38},
		{9, "BUTTON", "manual", 3 | 0x10000 | 0x0220, 48, 368, 754, 32},
		{10, "COMBOBOX", "", 0x10000 | 0x3 | 0x10 | 0x200 | 0x200000, 442, 428, 360, 48},
		{11, "EDIT", "", 0x80 | 0x10000, 48, 428, 232, 48},
		{12, "EDIT", "", 0x80 | 0x10000, 296, 428, 120, 48},
		{13, "EDIT", "", 0x80 | 0x10000, 442, 510, 360, 48},
		{14, "EDIT", "", 0x80 | 0x10000, 48, 510, 368, 48},
		{107, "EDIT", "", 0x800 | 4 | 0x40, 48, 566, 754, 30},
		{99, "EDIT", "ready", 0x800 | 4 | 0x40, 48, 619, 722, 34},
		{1, "BUTTON", "install", 0x10000, 648, 664, 178, 42},
		{2, "BUTTON", "remove", 0x10000, 24, 664, 178, 42},
	}
	if lang == "en" {
		for i := range fields {
			fields[i].X = clientWidth - fields[i].X - fields[i].W
			if fields[i].ID == 9 {
				fields[i].Style &^= 0x0220
			}
		}
	} else {
		for i := range fields {
			if fields[i].ID == 99 || fields[i].ID == 107 {
				fields[i].Style |= 2
			}
		}
	}
	return fields
}

func clientFieldsForState(lang string, manual bool, actions clientActionModel) []clientField {
	var fields []clientField
	for _, field := range clientFieldsFor(lang) {
		if (!manual && field.ID >= 11 && field.ID <= 14) || (field.ID == 2 && !actions.RemoveVisible) {
			continue
		}
		switch field.ID {
		case 1:
			field.Key = actions.InstallKey
		case 2:
			field.Key = actions.RemoveKey
		case 10:
			if !manual {
				field.X, field.Y, field.W = 48, 432, 754
			}
		case 107:
			if !manual {
				field.Y, field.H = 484, 116
			}
		}
		fields = append(fields, field)
	}
	return fields
}

func clientText(lang, key string) string {
	texts := map[string][2]string{
		"title":              {"إعداد جهاز العيادة", "Clinic device setup"},
		"versionLabel":       {"إصدار", "Version"},
		"subtitle":           {"اربط هذا الجهاز بمضيف العيادة للوصول إلى PraxisRX.", "Connect this device to the clinic host to use PraxisRX."},
		"tagline":            {"رعاية منظّمة، وسجل آمن.", "Organized care, a secure record."},
		"badge":              {"جهاز إضافي", "Additional device"},
		"host":               {"مضيف العيادة", "Clinic host"},
		"fingerprint":        {"بصمة شهادة المضيف (SHA-256)", "Host certificate fingerprint (SHA-256)"},
		"network":            {"الاتصال بشبكة العيادة", "Clinic network connection"},
		"manual":             {"تعيين عنوان ثابت لهذا الجهاز — للشبكات دون DHCP", "Set a static address on this device — networks without DHCP"},
		"adapter":            {"محول الشبكة", "Network adapter"},
		"ip":                 {"عنوان هذا الجهاز (IPv4)", "This device's IPv4 address"},
		"prefix":             {"طول البادئة", "Prefix length"},
		"gateway":            {"البوابة الافتراضية (اختياري)", "Gateway (optional)"},
		"dns":                {"DNS يدوي (اختياري؛ فارغ = تلقائي)", "Manual DNS (optional; empty = automatic)"},
		"noAdapters":         {"لا توجد محولات شبكة متاحة.", "No network adapters are available."},
		"ready":              {"جاهز للتثبيت. سيتم الاحتفاظ بإعدادات الشبكة الحالية.", "Ready to install. Current network settings will be kept."},
		"applying":           {"جارٍ التحقق من الاتصال وإعداد هذا الجهاز…", "Verifying the connection and setting up this device…"},
		"complete":           {"اكتملت العملية.", "Operation complete."},
		"install":            {"تثبيت", "Install"},
		"repair":             {"إصلاح التثبيت", "Repair installation"},
		"remove":             {"إزالة", "Remove"},
		"continueRemoval":    {"استكمال الإزالة", "Continue removal"},
		"pickAdapter":        {"اختر محول شبكة…", "Select a network adapter…"},
		"keepCurrent":        {"الاحتفاظ بإعدادات الشبكة الحالية", "Keep current network settings"},
		"readyManual":        {"راجع العنوان الثابت المختار قبل التثبيت.", "Review the selected static address before installing."},
		"manualHelp":         {"أدخل عنوانًا محجوزًا وفريدًا لهذا الجهاز. البوابة وDNS اختياريان.", "Use a reserved, unique address for this device. Gateway and DNS are optional."},
		"cancelled":          {"أُلغيت العملية قبل تطبيق التغييرات.", "Cancelled before applying changes."},
		"failed":             {"تعذّر إكمال العملية. راجع التفاصيل ثم أعد المحاولة.", "The operation could not finish. Review the details and retry."},
		"removeComplete":     {"اكتملت إزالة مكونات جهاز العيادة.", "Clinic device components were removed."},
		"noInstallation":     {"لا يوجد تثبيت عميل مسجّل على هذا الجهاز.", "No client installation is registered on this device."},
		"missingKitExisting": {"التثبيت مسجّل. تتوفر الإزالة؛ يلزم ملف الحزمة الأصلي للإصلاح.", "Installation found. Removal is available; repair needs the original package."},
		"foreignKit":         {"هذا الجهاز مرتبط بحزمة عيادة أخرى. استخدم حزمته الأصلية للإصلاح.", "This device belongs to another clinic package. Use its original package to repair."},
		"networkReadError":   {"تعذّرت قراءة محولات الشبكة. يمكن الاحتفاظ بإعداداتها الحالية.", "Network adapters could not be read. Current settings can still be kept."},
		"errorHeading":       {"تعذّر إكمال العملية", "Operation could not finish"},
		"infoHeading":        {"إعداد جهاز العيادة", "Clinic device setup"},
		"confirmHeading":     {"تأكيد العملية", "Confirm operation"},
		"trustHeading":       {"تأكيد هوية العيادة", "Confirm clinic identity"},
		"staticHeading":      {"تأكيد عنوان الجهاز", "Confirm device address"},
		"removeHeading":      {"إزالة إعداد جهاز العيادة", "Remove clinic device setup"},
		"adoptHeading":       {"مراجعة المكونات الموجودة", "Review existing components"},
		"successHeading":     {"اكتملت العملية بنجاح", "Operation completed successfully"},
		"detailsHeading":     {"التفاصيل للمراجعة", "Details to review"},
		"diagnosticHeading":  {"تفاصيل المشكلة", "Problem details"},
		"close":              {"إغلاق", "Close"},
		"ok":                 {"حسنًا", "OK"},
		"cancel":             {"إلغاء", "Cancel"},
		"confirm":            {"متابعة", "Continue"},
		"trustConfirm":       {"قارن عنوان العيادة وبصمة الشهادة مع معلومات السيرفر قبل المتابعة. الحزمة وحدها لا تثبت هوية السيرفر.", "Compare the clinic address and certificate fingerprint with the host information before continuing. The package alone does not prove the host identity."},
		"staticConfirm":      {"تأكد أن هذا العنوان محجوز وفريد للجهاز. عدم استجابة جهاز آخر لا يثبت أن العنوان غير مستخدم.", "Confirm this address is reserved and unique to this device. An offline device cannot prove the address is unused."},
		"removeConfirm":      {"ستُزال المكونات التي أنشأتها أداة إعداد هذا الجهاز، وتُستعاد إعدادات الشبكة التابعة لها عند إمكان ذلك. تُحتفظ بيانات المتصفح.", "Remove components owned by this device setup and restore its network settings when possible. Browser data is retained."},
		"adoptConfirm":       {"هل تريد ضم المكونات الموجودة التالية إلى مسؤولية الأداة لإمكان إزالتها لاحقًا؟", "Adopt these existing components so this tool can remove them later?"},
		"cleanupNotice":      {"اكتملت الإزالة. سيحذف Windows مساعد الإزالة المؤقت عند إعادة التشغيل.", "Removal completed. Windows will delete the temporary removal helper after restarting."},
		"missingPackage":     {"حزمة أجهزة العيادة غير مكتملة. انسخ الحزمة الكاملة من السيرفر واختر «استخراج الكل».", "The clinic device package is incomplete. Copy the complete package from the host and extract all files."},
		"language":           {"التبديل إلى الإنجليزية", "Switch to Arabic"},
		"theme":              {"تغيير المظهر", "Change appearance"},
	}
	if text, ok := texts[key]; ok {
		if lang == "en" {
			return text[1]
		}
		return text[0]
	}
	return key
}

func clientFingerprintText(value string) string {
	if len(value) == 64 {
		return value[:32] + "\r\n" + value[32:]
	}
	return value
}

func clientConfirmationHeading(body string) string {
	if heading := map[string]string{"trustConfirm": "trustHeading", "staticConfirm": "staticHeading", "removeConfirm": "removeHeading", "adoptConfirm": "adoptHeading"}[body]; heading != "" {
		return heading
	}
	return "confirmHeading"
}

func clientAdapterText(adapters []string, lang string) string {
	if len(adapters) == 0 {
		return clientText(lang, "noAdapters")
	}
	return strings.Join(adapters, "\r\n")
}
