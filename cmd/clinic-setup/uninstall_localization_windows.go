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
	if errors.Is(err, setup.ErrLANConversionPending) {
		return uiText(language, "lanConvertPendingError")
	}
	return localizedUninstallInventoryFailure(language, err)
}

func localizedUninstallResultError(language string, err error) string {
	if errors.Is(err, setup.ErrUninstallServiceDeletionPending) {
		return uiText(language, "uninstallServiceDeletionPending") + "\r\n" + err.Error()
	}
	return localizedUninstallInventoryFailure(language, err)
}

func localizedUninstallInventoryFailure(language string, err error) string {
	var inventory *setup.UninstallInventoryError
	if !errors.As(err, &inventory) {
		return err.Error()
	}
	key := ""
	switch inventory.Reason {
	case setup.UninstallInventoryNew:
		key = "uninstallInventoryNew"
	case setup.UninstallInventoryReplaced:
		key = "uninstallInventoryReplaced"
	case setup.UninstallInventoryReintroduced:
		key = "uninstallInventoryReintroduced"
	case setup.UninstallInventoryMissing:
		key = "uninstallInventoryMissing"
	case setup.UninstallInventoryDuplicate:
		key = "uninstallInventoryDuplicate"
	default:
		return err.Error()
	}
	return uiText(language, key) + "\r\n" + inventory.Path + "\r\n" + uiText(language, "uninstallInventoryReview") + "\r\n" + err.Error()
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
		return displayedInstallerDiagnostic(language, value, setup.Result{})
	}
	exact := map[string]string{
		"network:restore original clinic adapter settings":                                                                         "استعادة إعدادات شبكة العيادة الأصلية",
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
	return displayedInstallerDiagnostic(language, value, setup.Result{})
}

func uninstallManualItem(value string) bool {
	for _, prefix := range []string{"manual/unmarked ", "unrelated or manually modified shortcut: ", "cloudflared service/configuration:"} {
		if strings.HasPrefix(value, prefix) {
			return true
		}
	}
	return false
}
