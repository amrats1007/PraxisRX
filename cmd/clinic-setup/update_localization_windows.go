//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/setup"
	"strings"
)

// Rebuilds keep the product version, so equal versions are told apart by
// their build time (shown in this computer's local time).
func localizedUpdateRelease(language string, release, other setup.UpdateRelease) string {
	if release.Version != other.Version {
		return release.Version
	}
	built, ok := setup.UpdateBuildTime(release.BuiltAt)
	if !ok {
		return release.Version + " · " + uiText(language, "updateBuildUnknown")
	}
	return release.Version + " · " + fmt.Sprintf(uiText(language, "updateBuildTime"), built.Local().Format("2006-01-02 15:04"))
}
func localizedUpdateVersionPair(language string, s setup.UpdateSummary) string {
	return fmt.Sprintf(uiText(language, "updateVersionPair"), localizedUpdateRelease(language, s.Installed, s.Target), localizedUpdateRelease(language, s.Target, s.Installed))
}
func localizedUpdateConfirmation(language string, s setup.UpdateSummary) string {
	return uiText(language, "updateDowntime") + "\r\n\r\n" + localizedUpdateVersionPair(language, s) + "\r\n\r\n" + uiText(language, "updateDataLabel") + "\r\n" + localizedUpdatePath(language, s.DataDir) + "\r\n\r\n" + uiText(language, "updateBackupLabel") + "\r\n" + localizedUpdatePath(language, s.BackupArchive) + "\r\n\r\n" + uiText(language, "updateRetainNotice")
}
func localizedUpdatePath(language, path string) string {
	if language == "ar" {
		return "\u202a" + path + "\u202c"
	}
	return path
}
func localizedUpdateReason(language, reason string) string {
	key := "updateBlockedNotice"
	switch {
	case strings.Contains(reason, "same clinic release version"):
		key = "updateSameVersionNotice"
	case strings.Contains(reason, "older release"):
		key = "updateOlderNotice"
	case strings.Contains(reason, "architecture"):
		key = "updateArchitectureNotice"
	case strings.Contains(reason, "schema"):
		key = "updateSchemaNotice"
	case strings.Contains(reason, "pending"):
		key = "updatePendingNotice"
	}
	return uiText(language, key)
}
func localizedUpdateSummary(language string, s setup.UpdateSummary) string {
	text := localizedUpdateVersionPair(language, s)
	switch s.Action {
	case setup.UpdateAvailable:
		text += "\r\n" + uiText(language, "updateAvailableNotice")
	case setup.UpdateResume:
		text += "\r\n" + uiText(language, "updatePendingNotice")
	case setup.UpdateOpen:
		if s.Running {
			text += "\r\n" + uiText(language, "updateCurrentNotice")
		} else {
			text += "\r\n" + uiText(language, "updateStoppedNotice")
		}
	default:
		text += "\r\n" + localizedUpdateReason(language, s.Reason)
	}
	return text
}
func localizedUpdateProgress(language, text string) string {
	steps := map[string]string{"التحقق من ملفات التحديث وتجهيزها": "updateStage", "إيقاف العيادة مؤقتًا للتحديث": "updateStop", "إنشاء نسخة احتياطية مشفرة والتحقق منها": "updateCheckpoint", "حماية العيادة أثناء التحديث": "updateMaintenance", "تثبيت ملفات الإصدار الجديد": "updatePublish", "التحقق من جاهزية الإصدار الجديد": "updateVerify", "تسجيل الإصدار الجديد": "updateCommit", "إتمام التحديث وإعادة حالة التشغيل": "updateFinish", "إيقاف الإصدار غير المكتمل": "updateRollbackStop", "إعادة ملفات الإصدار السابق": "updateRollbackFiles", "استعادة نقطة البيانات الأصلية": "updateRollbackData", "تثبيت استرجاع الإصدار السابق": "updateRollbackCommit", "إعادة حالة تشغيل العيادة السابقة": "updateRestoreServices", "إتمام استرجاع الإصدار السابق": "updateRollbackFinish"}
	if key := steps[text]; key != "" {
		return uiText(language, key)
	}
	return uiText(language, "updateProgressNotice")
}

// Classify bounded diagnostics into public copy. Raw native errors can contain
// custody paths or injected credentials and never reach the result dialog.
func localizedUpdateFailureReason(language string, err error) string {
	if err == nil {
		return ""
	}
	key := "updateReasonReview"
	text := err.Error()
	if len(text) > 4096 {
		text = text[:4096]
	}
	text = strings.ToLower(text)
	switch {
	case errors.Is(err, context.Canceled):
		key = "updateReasonCanceled"
	case errors.Is(err, context.DeadlineExceeded):
		key = "updateReasonTimeout"
	case strings.Contains(text, "free space"):
		key = "updateReasonSpace"
	case strings.Contains(text, "readiness") || strings.Contains(text, "https") || strings.Contains(text, "tls"):
		key = "updateReasonReadiness"
	case strings.Contains(text, "service") || strings.Contains(text, "scm"):
		key = "updateReasonService"
	case strings.Contains(text, "identity") || strings.Contains(text, "authority") || strings.Contains(text, "custody") || strings.Contains(text, "reparse") || strings.Contains(text, "receipt") || strings.Contains(text, "journal") || strings.Contains(text, "digest") || strings.Contains(text, "rename"):
		key = "updateReasonAuthority"
	case strings.Contains(text, "checkpoint") || strings.Contains(text, "archive") || strings.Contains(text, "backup"):
		key = "updateReasonCheckpoint"
	case strings.Contains(text, "key") || strings.Contains(text, "recovery"):
		key = "updateReasonKeys"
	}
	return localizedPublicStatus(language, uiText(language, key), setup.Result{})
}
func localizedUpdateResult(language string, r setup.UpdateResult, err error) (string, string) {
	heading := "updateFailureHeading"
	detail := uiText(language, "updateFailureNotice")
	if r.Pending {
		heading = "updatePendingHeading"
		detail = uiText(language, "updatePendingNotice")
	} else if r.RolledBack {
		heading = "updateRollbackHeading"
		detail = uiText(language, "updateRollbackNotice")
	} else if r.Updated && err == nil {
		heading = "updateCompleteHeading"
		detail = uiText(language, "updateCompleteNotice")
	}
	if reason := localizedUpdateFailureReason(language, err); reason != "" {
		detail += "\r\n\r\n" + reason
	}
	if r.Version != "" {
		detail += "\r\n\r\n" + uiText(language, "updateResultVersion") + " " + r.Version
	}
	if r.BackupArchive != "" {
		detail += "\r\n\r\n" + uiText(language, "updateBackupLabel") + "\r\n" + localizedUpdatePath(language, r.BackupArchive)
	}
	if len(r.Remaining) > 0 {
		detail += "\r\n\r\n" + uiText(language, "updateRemainingLabel")
		for _, step := range r.Remaining {
			detail += "\r\n" + localizedUpdateStepName(language, step)
		}
	}
	if !r.Running {
		detail += "\r\n\r\n" + uiText(language, "updateStoppedNotice")
	}
	return heading, detail
}
func localizedUpdateStepName(language, step string) string {
	keys := map[string]string{"stage": "updateStage", "freeze-stop": "updateStop", "export-checkpoint": "updateCheckpoint", "maintenance": "updateMaintenance", "publish": "updatePublish", "start-verify": "updateVerify", "commit": "updateCommit", "finish": "updateFinish", "rollback-stop": "updateRollbackStop", "rollback-files": "updateRollbackFiles", "rollback-data": "updateRollbackData", "rollback-commit": "updateRollbackCommit", "restore-service-state": "updateRestoreServices", "rollback-finish": "updateRollbackFinish"}
	if key := keys[step]; key != "" {
		return uiText(language, key)
	}
	return uiText(language, "updateLocalReview")
}
