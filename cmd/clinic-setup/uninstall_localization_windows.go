//go:build windows

package main

import (
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
	"strings"
)

func localizedUninstallFailure(language string, err error) string {
	if errors.Is(err, setup.ErrUninstallHostRequired) {
		return uiText(language, "uninstallHostRequired")
	}
	return err.Error()
}

func localizedUninstallResultError(language string, err error) string {
	if errors.Is(err, setup.ErrUninstallServiceDeletionPending) {
		return uiText(language, "uninstallServiceDeletionPending") + "\r\n" + err.Error()
	}
	return err.Error()
}

// Translate known public labels only. Paths, origins, native scopes, browser
// profiles, SIDs and fingerprints remain verbatim for local scope review.
func localizedUninstallItem(language, value string) string {
	// Display the current name without changing authenticated receipt keys.
	previousName := "PraxisR" + "x"
	switch value {
	case "hosts:managed " + previousName + " alias":
		value = "hosts:managed PraxisRX alias"
	case "manual/unmarked " + previousName + " hosts mappings":
		value = "manual/unmarked PraxisRX hosts mappings"
	}
	if normalizedUILanguage(language) != "ar" {
		return value
	}
	exact := map[string]string{
		"original installation completion cannot be independently verified; only the inspected empty retry namespace is removable": "لا يمكن التحقق بصورة مستقلة من اكتمال إزالة التثبيت الأصلي؛ المسموح حذفه هو مجلد المحاولة الفارغ المتحقق منه فقط",
		"external/cloud backup archives and browser profiles":                                                                      "أرشيفات النسخ الاحتياطية الخارجية أو السحابية وملفات المتصفح الشخصية",
		"manual/unmarked PraxisRX hosts mappings":                                                                                  "خرائط PraxisRX اليدوية أو غير المعلّمة في hosts",
		"cloudflared service/configuration: no authenticated installation binding; retained":                                       "خدمة cloudflared وإعداداتها: لم يُتحقق من ارتباطها بهذا التثبيت؛ احتُفظ بها",
		"hosts:managed PraxisRX alias":                                                                                             "تعريف hosts المُدار للاسم PraxisRX",
		"firewall:exact PraxisRX Clinic LAN rule":                                                                                  "قاعدة جدار الحماية المطابقة PraxisRX Clinic LAN",
	}
	if translated, ok := exact[value]; ok {
		return translated
	}
	for _, item := range []struct{ prefix, translated string }{
		{"certificate:", "ثقة شهادة الجذر: "},
		{"clinic public CA SHA256 ", "بصمة شهادة الجذر العامة للعيادة (SHA-256): "},
		{"shortcut:", "اختصار: "},
		{"unrelated or manually modified shortcut: ", "اختصار غير مرتبط أو معدّل يدويًا: "},
		{"service:", "خدمة: "}, {"file:", "ملف: "}, {"freeze:", "منع بدء الخدمة: "}, {"stop:", "إيقاف الخدمة: "},
	} {
		if suffix, ok := strings.CutPrefix(value, item.prefix); ok {
			return item.translated + suffix
		}
	}
	return value
}

func uninstallManualItem(value string) bool {
	for _, prefix := range []string{"manual/unmarked ", "unrelated or manually modified shortcut: ", "cloudflared service/configuration:"} {
		if strings.HasPrefix(value, prefix) {
			return true
		}
	}
	return false
}
