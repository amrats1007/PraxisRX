//go:build windows

package main

import (
	"strings"
	"unsafe"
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
		{101, "EDIT", "", 0x800 | 0x80, 442, 238, 360, 32},
		{102, "EDIT", "", 0x800 | 4, 48, 234, 368, 48},
		{9, "BUTTON", "manual", 3 | 0x10000 | 0x0220, 48, 368, 754, 28},
		{10, "EDIT", "", 0x80 | 0x10000, 442, 428, 360, 48},
		{11, "EDIT", "", 0x80 | 0x10000, 48, 428, 232, 48},
		{12, "EDIT", "", 0x80 | 0x10000, 296, 428, 120, 48},
		{13, "EDIT", "", 0x80 | 0x10000, 442, 510, 360, 48},
		{14, "EDIT", "", 0x80 | 0x10000, 48, 510, 368, 48},
		{107, "EDIT", "", 0x800 | 4 | 0x200000, 48, 566, 754, 30},
		{99, "EDIT", "ready", 0x800 | 4 | 0x200000, 48, 619, 754, 34},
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

func clientText(lang, key string) string {
	texts := map[string][2]string{
		"title":       {"إعداد جهاز العيادة", "Clinic device setup"},
		"subtitle":    {"اربط هذا الجهاز بمضيف العيادة للوصول إلى PraxisRX.", "Connect this device to the clinic host to use PraxisRX."},
		"tagline":     {"رعاية منظّمة، وسجل آمن.", "Organized care, a secure record."},
		"badge":       {"جهاز إضافي", "Additional device"},
		"host":        {"مضيف العيادة", "Clinic host"},
		"fingerprint": {"بصمة شهادة المضيف (SHA-256)", "Host certificate fingerprint (SHA-256)"},
		"network":     {"الاتصال بشبكة العيادة", "Clinic network connection"},
		"manual":      {"شبكة بدون توزيع تلقائي للعناوين (DHCP): استخدام عنوان ثابت", "No DHCP on this network: use a static address"},
		"adapter":     {"محول الشبكة (GUID)", "Network adapter (GUID)"},
		"ip":          {"عنوان هذا الجهاز (IPv4)", "This device's IPv4 address"},
		"prefix":      {"طول البادئة", "Prefix length"},
		"gateway":     {"البوابة الافتراضية (اختياري)", "Gateway (optional)"},
		"dns":         {"خوادم DNS مفصولة بفواصل (اختياري)", "DNS servers, comma separated (optional)"},
		"noAdapters":  {"لا توجد محولات شبكة متاحة.", "No network adapters are available."},
		"ready":       {"جاهز للتثبيت. يحافظ الوضع العادي على إعدادات الشبكة الحالية (DHCP).", "Ready to install. Normal mode preserves existing network settings (DHCP)."},
		"applying":    {"جارٍ التحقق من الاتصال وإعداد هذا الجهاز…", "Verifying the connection and setting up this device…"},
		"complete":    {"اكتملت العملية.", "Operation complete."},
		"install":     {"تثبيت / إصلاح", "Install / Repair"},
		"remove":      {"إزالة", "Remove"},
		"language":    {"Switch to English", "التبديل إلى العربية"},
		"theme":       {"تغيير المظهر", "Change appearance"},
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

func (w *wizard) rebuildPresentation() {
	values := map[int]string{}
	for id := range w.edits {
		values[id] = w.text(id)
	}
	checked, _, _ := send.Call(w.manual, 0xF0, 0, 0)
	w.o.manual = checked == 1
	status := w.controlText(w.status)
	for _, h := range w.controls {
		user.NewProc("DestroyWindow").Call(h)
	}
	w.controls = nil
	w.edits = map[int]uintptr{}
	w.createControlsWithValues(w.window, values)
	if status != "" && status != clientText("ar", "ready") && status != clientText("en", "ready") {
		setText.Call(w.status, uintptr(unsafe.Pointer(wide(status))))
	}
	setText.Call(w.window, uintptr(unsafe.Pointer(wide("PraxisRX — "+clientText(w.presentation.lang, "title")))))
	user.NewProc("RedrawWindow").Call(w.window, 0, 0, 0x0185)
}

func (w *wizard) syncManualFields() {
	checked, _, _ := send.Call(w.manual, 0xF0, 0, 0)
	w.presentation.manual = checked == 1
	for _, h := range w.edits {
		user.NewProc("EnableWindow").Call(h, checked&1)
		parent, _, _ := user.NewProc("GetParent").Call(h)
		id, _, _ := user.NewProc("GetDlgCtrlID").Call(h)
		frame, _, _ := user.NewProc("GetDlgItem").Call(parent, id+200)
		if frame != 0 {
			user.NewProc("InvalidateRect").Call(frame, 0, 1)
		}
	}
	user.NewProc("InvalidateRect").Call(w.window, 0, 0)
}

func clientAdapterText(adapters []string, lang string) string {
	if len(adapters) == 0 {
		return clientText(lang, "noAdapters")
	}
	return strings.Join(adapters, "\r\n")
}
