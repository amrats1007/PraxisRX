//go:build windows

package main

import (
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestStartupRepairConfirmationShowsRetainedSettingsAndBoundedRoots(t *testing.T) {
	paths := make([]string, 128)
	for i := range paths {
		paths[i] = fmt.Sprintf(`C:\Fixture\PraxisRX\state\private-document-%03d.pdf`, i)
	}
	original := append([]string(nil), paths...)
	summary := startupRepairSummary{paths: paths, managedRoots: []string{`C:\Fixture\program-files\PraxisRX`, `C:\Fixture\program-data\PraxisRX`}, dataFolder: `D:\Clinic data\بيانات`, backupFolder: `E:\Clinic backups`, lan: true}
	for _, language := range []string{"ar", "en"} {
		detail := localizedRepairConfirmation(language, summary)
		for _, required := range []string{summary.dataFolder, summary.backupFolder, summary.managedRoots[0], summary.managedRoots[1], "128", uiText(language, "lanMode"), uiText(language, "repairConfirmationBoundary")} {
			if !strings.Contains(detail, required) {
				t.Fatalf("confirmation lost retained setting, scope or count: %q", required)
			}
		}
		if len(detail) > 2400 || strings.Contains(detail, "private-document-") || !reflect.DeepEqual(paths, original) {
			t.Fatal("confirmation exposed private filenames, produced unbounded text or mutated the proposal summary")
		}
		modePosition := strings.Index(detail, uiText(language, "modeTitle"))
		dataPosition := strings.Index(detail, summary.dataFolder)
		backupPosition := strings.Index(detail, summary.backupFolder)
		maintenancePosition := strings.Index(detail, uiText(language, "repairMaintenanceNotice"))
		if modePosition != 0 || dataPosition <= modePosition || backupPosition <= dataPosition || maintenancePosition <= backupPosition {
			t.Fatal("critical retained folders/mode do not precede the longer maintenance notice")
		}
		local := summary
		local.lan = false
		if text := localizedRepairConfirmation(language, local); !strings.Contains(text, uiText(language, "localMode")) || strings.Contains(text, uiText(language, "lanMode")) {
			t.Fatal("confirmation changed the retained local/network mode")
		}
	}
}

func TestStartupRepairPartialFailurePreservesCountsPathsAndNativeCodes(t *testing.T) {
	const path = `C:\ProgramData\PraxisRX\state\بيانات`
	const evidence = "GetNamedSecurityInfoW: access denied (5)\r\nSID=S-1-5-21-100-200-300-1001 mask=0x1f01ff flags=0x3"
	for _, diagnostic := range []struct{ raw, ar, en string }{
		{"permission repair stopped after restricting 4 paths; existing restrictions were retained: " + evidence,
			"توقف إصلاح الصلاحيات بعد تقييد 4 من المسارات. احتُفظ بالقيود المطبقة: " + evidence,
			"Permission repair stopped after restricting 4 paths. Applied restrictions were retained: " + evidence},
		{"permission repair stopped after restricting 2 paths; existing restrictions were retained; inspect again before retrying: " + path + ": " + evidence,
			"توقف إصلاح الصلاحيات بعد تقييد 2 من المسارات. احتُفظ بالقيود المطبقة؛ أعد التحقق قبل المحاولة مجددًا: " + path + ": " + evidence,
			"Permission repair stopped after restricting 2 paths. Applied restrictions were retained; inspect again before retrying: " + path + ": " + evidence},
		{"permission repair restricted 3 paths but final verification failed; restrictions were retained: " + evidence,
			"قُيدت صلاحيات 3 من المسارات، لكن التحقق النهائي فشل. احتُفظ بالقيود المطبقة: " + evidence,
			"Permissions on 3 paths were restricted, but final verification failed. Applied restrictions were retained: " + evidence},
	} {
		for _, language := range []string{"ar", "en"} {
			want := diagnostic.ar
			if language == "en" {
				want = diagnostic.en
			}
			actual := localizedPublicStatus(language, diagnostic.raw, setup.Result{})
			if actual != want {
				t.Fatalf("partial repair failure did not follow %s or lost evidence: %q", language, actual)
			}
			if localizedPublicStatus(language, actual, setup.Result{}) != actual {
				t.Fatal("partial failure translation was not idempotent")
			}
			other := "en"
			if language == "en" {
				other = "ar"
			}
			expectedOther := diagnostic.en
			if other == "ar" {
				expectedOther = diagnostic.ar
			}
			if localizedPublicStatus(other, actual, setup.Result{}) != expectedOther {
				t.Fatal("partial failure did not follow a language switch")
			}
			unknown := "Unknown native diagnostic mentions: " + diagnostic.raw
			if localizedPublicStatus(language, unknown, setup.Result{}) != unknown {
				t.Fatal("partial-failure words in unknown native evidence were rewritten")
			}
		}
	}
}

func TestStartupRepairNativeRightsDiagnosticsFollowLanguageWithoutLosingEvidence(t *testing.T) {
	const evidence = "SID=S-1-5-21-100-200-300-1001 mask=0x10040 flags=0x13"
	for _, diagnostic := range []struct{ raw, ar, en string }{
		{"permission repair authenticated administrator token changed", "تغيرت هوية المسؤول المتحقق منها أثناء إصلاح الصلاحيات.", "The verified administrator identity changed during permission repair."},
		{"permission repair requires an already protected authority root", "يتطلب إصلاح الصلاحيات مجلد تثبيت محميًا بالفعل.", "Permission repair requires an already protected installation folder."},
		{"permission repair requires inherited owner rights isolation", "يتطلب إصلاح الصلاحيات حماية صلاحيات المالك في الملفات والمجلدات التابعة.", "Permission repair requires isolated owner rights on child files and folders."},
		{"permission repair requires an existing private DACL", "يتطلب إصلاح الصلاحيات قائمة صلاحيات خاصة موجودة بالفعل.", "Permission repair requires an existing private access list."},
		{"permission repair refuses unsupported or denied access entries", "لا يدعم إصلاح الصلاحيات قيود الوصول الحالية؛ لم تُعتمد لإجراء الإصلاح.", "Permission repair does not support the current access restrictions; they were not accepted for repair."},
		{"permission repair refuses malformed access entries", "لا يمكن إصلاح قائمة صلاحيات غير صالحة.", "An invalid access list cannot be repaired."},
		{"permission repair refuses personal grant " + evidence, "يرفض إصلاح الصلاحيات إذن الوصول الشخصي: " + evidence, "Permission repair refuses the personal access grant: " + evidence},
	} {
		for _, language := range []string{"ar", "en"} {
			want := diagnostic.ar
			if language == "en" {
				want = diagnostic.en
			}
			actual := localizedPublicStatus(language, diagnostic.raw, setup.Result{})
			if actual != want {
				t.Fatalf("known native repair diagnostic did not follow %s: %q", language, actual)
			}
			if localizedPublicStatus(language, actual, setup.Result{}) != actual {
				t.Fatal("native repair diagnostic was not idempotent")
			}
			other, otherWant := "en", diagnostic.en
			if language == "en" {
				other, otherWant = "ar", diagnostic.ar
			}
			if localizedPublicStatus(other, actual, setup.Result{}) != otherWant {
				t.Fatal("native repair diagnostic lost evidence after language switch")
			}
			unknown := "Unknown native error mentions: " + diagnostic.raw
			if localizedPublicStatus(language, unknown, setup.Result{}) != unknown {
				t.Fatal("known repair words inside unrelated native details were rewritten")
			}
		}
	}
}

func TestStartupRepairConfirmationDisclosesConditionalMaintenance(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		detail := localizedRepairConfirmation(language, startupRepairSummary{})
		if language == "ar" {
			if !strings.Contains(detail, "إذا كانت خدمات العيادة تعمل") || !strings.Contains(detail, "مؤقتًا") || !strings.Contains(detail, "قبل التأكيد") {
				t.Fatal("Arabic confirmation omitted conditional service maintenance consent")
			}
		} else if !strings.Contains(detail, "If clinic services are running") || !strings.Contains(detail, "temporarily") || !strings.Contains(detail, "before confirming") {
			t.Fatal("English confirmation omitted conditional service maintenance consent")
		}
	}
}

func TestStartupRepairExtraWindowsAccountIsBoundToDisplayedConfirmation(t *testing.T) {
	const account = `FIXTURE\Windows user B (S-1-5-21-100-200-300-1001)`
	summary := startupRepairSummary{accountName: account, dataFolder: `D:\Clinic data`, backupFolder: `E:\Clinic backups`}
	for _, language := range []string{"ar", "en"} {
		label := "حساب Windows صاحب الإذن الإضافي:"
		if language == "en" {
			label = "Windows account with extra access:"
		}
		text := localizedRepairConfirmation(language, summary)
		accountPosition, folderPosition := strings.Index(text, account), strings.Index(text, summary.dataFolder)
		if !strings.Contains(text, label) || accountPosition <= 0 || folderPosition <= accountPosition {
			t.Fatal("confirmation did not bind the extra Windows account before retained folder paths")
		}
		summary.accountName = ""
		if strings.Contains(localizedRepairConfirmation(language, summary), label) {
			t.Fatal("optional account metadata produced an empty account label")
		}
		summary.accountName = account
	}
}

func TestStartupRepairRecipientDiagnosticsFollowLanguageAndRetainUnknownEvidence(t *testing.T) {
	for _, diagnostic := range []struct{ raw, ar, en string }{
		{"permission repair personal account changed during confirmation", "تغير حساب Windows صاحب الإذن الإضافي أثناء عرض التأكيد. أعد فتح المثبّت للتحقق من الحالة الحالية.", "The Windows account with extra access changed during confirmation. Reopen the installer to check the current state."},
		{"permission repair requires exactly one individual account recipient", "يتطلب إصلاح الصلاحيات حساب مستخدم فرديًا واحدًا فقط صاحب الإذن الإضافي.", "Permission repair requires exactly one individual account with extra access."},
		{"permission repair recipient is not a verifiable named individual Windows account", "تعذر التحقق من أن صاحب الإذن الإضافي حساب مستخدم Windows فردي معروف الاسم.", "The account with extra access could not be verified as a named individual Windows account."},
	} {
		for _, language := range []string{"ar", "en"} {
			want, other, otherWant := diagnostic.ar, "en", diagnostic.en
			if language == "en" {
				want, other, otherWant = diagnostic.en, "ar", diagnostic.ar
			}
			actual := localizedPublicStatus(language, diagnostic.raw, setup.Result{})
			if actual != want {
				t.Fatalf("known recipient diagnostic did not follow %s: %q", language, actual)
			}
			if localizedPublicStatus(language, actual, setup.Result{}) != actual || localizedPublicStatus(other, actual, setup.Result{}) != otherWant {
				t.Fatal("recipient localization lost idempotence or language switching")
			}
			unknown := `Unknown native evidence C:\Fixture\بيانات SID=S-1-5-21-100-200-300-1001 mask=0x1f01ff flags=0x3: ` + diagnostic.raw
			if localizedPublicStatus(language, unknown, setup.Result{}) != unknown {
				t.Fatal("recipient wording inside unknown native evidence was rewritten")
			}
			const secret = "synthetic-private-bootstrap-token"
			redacted := localizedPublicStatus(language, unknown+" "+secret, setup.Result{BootstrapToken: secret})
			marker := "[قيمة خاصة]"
			if language == "en" {
				marker = "[private value]"
			}
			if redacted != unknown+" "+marker {
				t.Fatal("recipient localization changed technical evidence or exposed a private value")
			}
		}
	}
}

func TestStartupRepairInspectionMemoryErrorFollowsScreenshotLocale(t *testing.T) {
	const authority = "existing installer authority is not privately administrator-owned: production directory grants access outside clinic service and administrators"
	const evidence = "stage=inspect-authority GetSecurityInfo(handle)\r\nC:\\ProgramData\\PraxisRX\\بيانات\r\nSID=S-1-5-21-100-200-300-1001 mask=0x1f01ff flags=0x3"
	for _, separator := range []string{"\n", "\r\n"} {
		for _, headingLanguage := range []string{"ar", "en"} {
			raw := uiText(headingLanguage, "existingReadError") + separator + authority + separator + "Safe permission repair could not be offered. Reason: Invalid access to memory location." + separator + evidence
			for _, language := range []string{"ar", "en"} {
				reason := "تعذر الوصول إلى موقع في الذاكرة (خطأ Windows 998)."
				if language == "en" {
					reason = "Invalid access to memory location (Windows error 998)."
				}
				want := uiText(language, "existingReadError") + "\r\n" + uiText(language, "startupAuthorityError") + ": " + uiText(language, "startupAuthorityAccess") + separator + uiText(language, "repairInspectionFailedReason") + reason + separator + evidence
				actual := localizedPublicStatus(language, raw, setup.Result{})
				if actual != want {
					t.Fatalf("screenshot inspection failure did not follow %s or retain evidence: %q", language, actual)
				}
				if localizedPublicStatus(language, actual, setup.Result{}) != actual {
					t.Fatal("memory diagnostic translation was not idempotent")
				}
				other := "ar"
				if language == "ar" {
					other = "en"
				}
				if localizedPublicStatus(other, actual, setup.Result{}) != localizedPublicStatus(other, raw, setup.Result{}) {
					t.Fatal("memory failure lost language switching or evidence")
				}
				unknown := "Unknown native diagnostic mentions: " + raw
				if localizedPublicStatus(language, unknown, setup.Result{}) != unknown {
					t.Fatal("memory-error words inside unknown native context were rewritten")
				}
				const secret = "synthetic-private-inspection-token"
				redacted := localizedPublicStatus(language, raw+separator+secret, setup.Result{BootstrapToken: secret})
				if strings.Contains(redacted, secret) || !strings.Contains(redacted, evidence) {
					t.Fatal("memory-error localization lost evidence or exposed credentials")
				}
			}
		}
	}
}

func TestStartupRepairTokenStageDiagnosticsLocalizeOnlyVerifiedShapes(t *testing.T) {
	const rawMemory = "Invalid access to memory location."
	for _, stage := range []struct{ raw, ar, en string }{
		{"permission repair administrator token user query: ", "تعذر قراءة هوية المسؤول من رمز الوصول: ", "Permission repair administrator token user query failed: "},
		{"permission repair administrator group identity query: ", "تعذر التحقق من هوية مجموعة المسؤولين: ", "Permission repair administrator group identity query failed: "},
		{"permission repair administrator token groups query: ", "تعذر قراءة عضوية مجموعات المسؤول من رمز الوصول: ", "Permission repair administrator token groups query failed: "},
		{"permission repair administrator token statistics query (buffer alignment mod4=3 mod8=7 bytes=56): ", "تعذر قراءة بيانات رمز وصول المسؤول (buffer alignment mod4=3 mod8=7 bytes=56): ", "Permission repair administrator token statistics query failed (buffer alignment mod4=3 mod8=7 bytes=56): "},
		{"permission repair administrator token statistics query (buffer alignment mod4=0 mod8=0 bytes=56): ", "تعذر قراءة بيانات رمز وصول المسؤول (buffer alignment mod4=0 mod8=0 bytes=56): ", "Permission repair administrator token statistics query failed (buffer alignment mod4=0 mod8=0 bytes=56): "},
	} {
		for _, language := range []string{"ar", "en"} {
			prefix, reason := stage.ar, "تعذر الوصول إلى موقع في الذاكرة (خطأ Windows 998)."
			other, otherPrefix, otherReason := "en", stage.en, "Invalid access to memory location (Windows error 998)."
			if language == "en" {
				prefix, reason, other, otherPrefix, otherReason = stage.en, otherReason, "ar", stage.ar, reason
			}
			actual := localizedPublicStatus(language, stage.raw+rawMemory, setup.Result{})
			if actual != prefix+reason {
				t.Fatalf("verified token stage not localized in %s: %q", language, actual)
			}
			if localizedPublicStatus(language, actual, setup.Result{}) != actual || localizedPublicStatus(other, actual, setup.Result{}) != otherPrefix+otherReason {
				t.Fatal("token-stage localization lost idempotence or language switching")
			}
			const evidence = "GetTokenInformation: access denied (5)\r\nC:\\Fixture\\بيانات\r\nSID=S-1-5-21-100-200-300-1001 mask=0x1f01ff flags=0x3"
			wrapped := uiText("en", "existingReadError") + "\r\n" + uiText("en", "repairInspectionFailedReason") + stage.raw + rawMemory + "\r\n" + evidence
			want := uiText(language, "existingReadError") + "\r\n" + uiText(language, "repairInspectionFailedReason") + prefix + reason + "\r\n" + evidence
			if localizedPublicStatus(language, wrapped, setup.Result{}) != want {
				t.Fatal("actual startup inspection wrapper lost token stage/alignment/native evidence")
			}
			unknownCause := "UnknownTokenDiagnostic SID=S-1-5-21-100-200-300-1001 mask=0x1f01ff flags=0x3"
			if localizedPublicStatus(language, stage.raw+unknownCause, setup.Result{}) != prefix+unknownCause {
				t.Fatal("known token-stage label changed unknown technical cause")
			}
		}
	}
	for _, unknown := range []string{
		"permission repair administrator token statistics query (buffer alignment mod4=4 mod8=7 bytes=56): " + rawMemory,
		"permission repair administrator token statistics query (buffer alignment mod4=3 mod8=8 bytes=56): " + rawMemory,
		"permission repair administrator token statistics query (buffer alignment mod4=-1 mod8=7 bytes=56): " + rawMemory,
		"permission repair administrator token statistics query (buffer alignment mod4=03 mod8=7 bytes=56): " + rawMemory,
		"permission repair administrator token statistics query (buffer alignment mod4=3 mod8=7 bytes=57): " + rawMemory,
		"permission repair administrator token statistics query (unknown evidence mod4=3 mod8=7 bytes=56): " + rawMemory,
		"Unknown native evidence mentions: permission repair administrator token user query: " + rawMemory,
	} {
		for _, language := range []string{"ar", "en"} {
			if localizedPublicStatus(language, unknown, setup.Result{}) != unknown {
				t.Fatal("unverified token-stage shape was rewritten")
			}
		}
	}
}

func TestStartupRepairMaintenanceFailuresTranslateJoinedLinesAndPreserveNativeEvidence(t *testing.T) {
	const evidence = `ControlService: access denied (5); C:\Fixture\بيانات; SID=S-1-5-21-100-200-300-1001 mask=0x1f01ff flags=0x3`
	for _, diagnostic := range []struct{ raw, ar, en string }{
		{"permission repair maintenance pause failed: PraxisRX: " + evidence, "تعذر إيقاف التشغيل التلقائي مؤقتًا لإصلاح الصلاحيات: PraxisRX: " + evidence, "Permission repair could not temporarily pause automatic starts: PraxisRX: " + evidence},
		{"permission repair maintenance stop failed: PraxisRX: " + evidence, "تعذر إيقاف الخدمة مؤقتًا لإصلاح الصلاحيات: PraxisRX: " + evidence, "Permission repair could not temporarily stop the service: PraxisRX: " + evidence},
		{"permission repair maintenance restart failed: PraxisRXStorageGuard: permission repair protection service did not restart", "تعذر استعادة تشغيل الخدمة بعد إصلاح الصلاحيات: PraxisRXStorageGuard: لم تُعد خدمة حماية بيانات العيادة إلى التشغيل.", "Permission repair could not restore the service after maintenance: PraxisRXStorageGuard: The clinic data protection service did not restart."},
		{"permission repair service is changing state or cannot be safely restarted", "حالة خدمة العيادة تتغير أو لا يمكن إعادة تشغيلها بأمان؛ لا يتوفر الإصلاح الآن.", "The clinic service is changing state or cannot be restarted safely; repair is not available now."},
		{"permission repair requires stopped clinic services", "يتطلب إصلاح الصلاحيات توقف خدمات العيادة مؤقتًا.", "Permission repair requires the clinic services to be temporarily stopped."},
		{"permission repair full inventory is unavailable", "لا يتوفر التحقق الكامل من مسارات التثبيت لإصلاح الصلاحيات.", "The full installation path inventory is unavailable for permission repair."},
		{"permission repair service is changing state", "حالة خدمة العيادة تتغير أثناء الصيانة.", "The clinic service is changing state during maintenance."},
		{"permission repair service restart did not reach running state", "لم تصل خدمة العيادة إلى حالة التشغيل بعد إعادة تشغيلها.", "The clinic service did not reach running state after restart."},
		{"permission repair service did not reach the requested maintenance state", "لم تصل خدمة العيادة إلى الحالة المطلوبة للصيانة في الوقت المحدد.", "The clinic service did not reach the requested maintenance state in time."},
		{"permission repair could not verify restored permissions: production directory requires a protected DACL", "تعذر التحقق من الصلاحيات بعد إصلاحها: تعذّر التحقق من صلاحيات مجلدات التثبيت السابق: يجب حماية قائمة صلاحيات المجلد من الصلاحيات الموروثة.", "Permission repair could not verify the restored permissions: The previous installation folder permissions could not be verified: The folder's access list must be protected from inherited permissions."},
	} {
		for _, language := range []string{"ar", "en"} {
			want, other, otherWant := diagnostic.ar, "en", diagnostic.en
			if language == "en" {
				want, other, otherWant = diagnostic.en, "ar", diagnostic.ar
			}
			actual := localizedPublicStatus(language, diagnostic.raw, setup.Result{})
			if actual != want {
				t.Fatalf("maintenance diagnostic did not follow %s: %q", language, actual)
			}
			if localizedPublicStatus(language, actual, setup.Result{}) != actual || localizedPublicStatus(other, actual, setup.Result{}) != otherWant {
				t.Fatal("maintenance localization lost idempotence/language switch")
			}
			joined := diagnostic.raw + "\npermission repair maintenance restart failed: PraxisRX: " + evidence
			joinedWant := want + "\n" + "تعذر استعادة تشغيل الخدمة بعد إصلاح الصلاحيات: PraxisRX: " + evidence
			if language == "en" {
				joinedWant = want + "\nPermission repair could not restore the service after maintenance: PraxisRX: " + evidence
			}
			if actual := localizedPublicStatus(language, uiText("en", "repairFailedError")+"\r\n"+joined, setup.Result{}); actual != uiText(language, "repairFailedError")+"\r\n"+joinedWant {
				t.Fatalf("joined maintenance reason not translated: %q", actual)
			}
			unknown := "Unknown native evidence mentions: " + diagnostic.raw
			if localizedPublicStatus(language, unknown, setup.Result{}) != unknown {
				t.Fatal("unknown technical evidence was rewritten")
			}
		}
	}
	unknownService := "permission repair maintenance restart failed: OtherService: " + evidence
	if localizedPublicStatus("ar", unknownService, setup.Result{}) != unknownService {
		t.Fatal("unrelated service accepted as known maintenance operation")
	}
}
