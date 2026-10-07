//go:build windows

package main

import (
	"fmt"
	"strings"

	"github.com/misktech/praxisrx/internal/setup"
)

type installerText struct {
	ar, en string
}

// Keep the visible UI in one catalog so changing language updates controls,
// painted labels, installation progress and dialogs together.
var installerTexts = map[string]installerText{
	"brand":             {"براكسيس أر إكس", "PraxisRX"},
	"windowTitle":       {"براكسيس أر إكس — إعداد العيادة", "PraxisRX — Clinic setup"},
	"setupTitle":        {"إعداد العيادة", "Clinic setup"},
	"setupIntro":        {"اختر طريقة التشغيل ومجلدي البيانات والنسخ الاحتياطية.", "Choose how the clinic runs, and where data and backups are stored."},
	"modeTitle":         {"طريقة التشغيل", "Run the clinic"},
	"localMode":         {"هذا الجهاز فقط", "This computer only"},
	"lanMode":           {"أجهزة شبكة العيادة أيضًا", "Other clinic devices too"},
	"dataTitle":         {"بيانات العيادة", "Clinic data"},
	"dataLabel":         {"مجلد بيانات العيادة", "Clinic data folder"},
	"backupLabel":       {"مجلد النسخ الاحتياطية المشفرة", "Encrypted backup folder"},
	"recoveryTitle":     {"الاسترداد ورمز الإعداد", "Recovery & setup"},
	"recoveryHint":      {"ينشئ المثبّت عبارة الاسترداد تلقائيًا.", "The installer creates your recovery phrase."},
	"phrasePending":     {"تظهر العبارة هنا بعد بدء التثبيت", "Your phrase appears here during setup"},
	"tokenLabel":        {"رمز الإعداد", "Setup token"},
	"tokenPending":      {"يظهر رمز الإعداد بعد اكتمال التثبيت", "Your setup token appears when setup finishes"},
	"bitlocker":         {"اشتراط BitLocker (اختياري)", "Require BitLocker (optional)"},
	"browse":            {"اختيار", "Browse"},
	"copyPhrase":        {"نسخ العبارة", "Copy phrase"},
	"showPhrase":        {"إظهار", "Show"},
	"hidePhrase":        {"إخفاء", "Hide"},
	"install":           {"بدء التثبيت", "Install"},
	"installing":        {"جارٍ التثبيت…", "Installing…"},
	"close":             {"إغلاق", "Close"},
	"retry":             {"إعادة المحاولة", "Retry"},
	"openClinic":        {"فتح العيادة", "Open clinic"},
	"copyToken":         {"نسخ رمز الإعداد", "Copy setup token"},
	"readyStatus":       {"جاهز للتثبيت. اختر مجلدين منفصلين وفارغين؛ يمكن أن يكونا على القرص نفسه. تظهر عبارة الاسترداد ورمز الإعداد في الحقلين الخاصين أثناء الإعداد.", "Ready to install. Choose two separate, empty folders; they can be on the same drive. Your recovery phrase and setup token appear in their private fields during setup."},
	"existingStatus":    {"عُثر على إعداد سابق. سيُستأنف مع الاحتفاظ بالبيانات والمفاتيح والنسخ الاحتياطية. تظهر عبارة الاسترداد التي حفظها الإعداد في الحقل الخاص؛ عبارة الإعداد اليدوي تبقى لدى المسؤول.", "An existing setup was found. Resume will retain data, keys and backups. The installer’s saved recovery phrase appears in its private field; a manually created phrase remains with the administrator."},
	"resume":            {"استئناف / فتح", "Resume / open"},
	"autoBadge":         {"الإعداد التلقائي", "Automatic setup"},
	"busyBadge":         {"جارٍ التثبيت", "Installing"},
	"completeBadge":     {"اكتمل التثبيت", "Setup complete"},
	"languageToggle":    {"English", "العربية"},
	"themeToggleLight":  {"الوضع الفاتح", "Light mode"},
	"themeToggleDark":   {"الوضع الداكن", "Dark mode"},
	"errorTitle":        {"إعداد براكسيس أر إكس", "PraxisRX setup"},
	"elevationError":    {"يلزم السماح بصلاحية مسؤول لإتمام التثبيت.", "Allow administrator access to complete setup."},
	"noPayloadError":    {"هذا ملف إعداد للتطوير دون إصدار مضمن. استخدم ملف Setup الكامل للتثبيت، أو --plan لمعاينة الخطة.", "This development installer has no bundled release. Use the packaged Setup installer, or --plan to preview the installation plan."},
	"existingReadError": {"تعذر قراءة التثبيت السابق. احتُفظ بالبيانات دون تعديل.", "The previous installation could not be read. Its data was retained without changes."},
	"copyError":         {"تعذر نسخ القيمة الخاصة المحددة.", "The selected private value could not be copied."},
	"openError":         {"تعذر فتح المتصفح. افتح العنوان الظاهر يدويًا.", "The browser could not be opened. Open the displayed address manually."},
	"installWait":       {"انتظر انتهاء خطوة الإعداد الحالية لحماية التثبيت الجزئي.", "Wait for the current setup step to finish so the partial installation remains safe."},
	"folderTitle":       {"اختر مجلدًا فارغًا خاصًا بالعيادة", "Choose an empty folder for this clinic"},
	"failedPrefix":      {"لم يكتمل الإعداد. احتُفظ بأي بيانات ومفاتيح وحزمة استرداد تم إنشاؤها. يمكنك إعادة المحاولة.", "Setup did not finish. Any data, keys and recovery package already created were retained. You can retry."},
	"savePhraseNotice":  {"عبارة الاسترداد متاحة في الحقل الخاص؛ انسخها واحفظها بعيدًا عن حزمة الاسترداد.", "Your recovery phrase is available in its private field. Copy it and store it separately from the recovery package."},
	"browserError":      {"اكتمل التثبيت؛ تعذر فتح المتصفح تلقائيًا. افتح العنوان الظاهر يدويًا.", "Setup completed, but the browser could not be opened automatically. Open the displayed address manually."},
	"previewRunning":    {"جارٍ تجهيز التخزين المحمي والتحقق من ملفات الإصدار…\r\nقد يستغرق الإعداد بضع دقائق. احتفظ بهذه النافذة مفتوحة.", "Preparing protected storage and checking the release files…\r\nSetup may take a few minutes. Keep this window open."},
}

func normalizedUILanguage(lang string) string {
	lang = strings.ToLower(strings.TrimSpace(lang))
	if lang == "en" || strings.HasPrefix(lang, "en-") {
		return "en"
	}
	return "ar"
}

func uiText(lang, key string) string {
	text, ok := installerTexts[key]
	if !ok {
		return key
	}
	if normalizedUILanguage(lang) == "en" {
		return text.en
	}
	return text.ar
}

// The setup controller's progress contract remains unchanged. Translate its
// public notifications at the UI boundary; unknown diagnostic details remain
// intact instead of being replaced with a misleading generic message.
var installerProgress = []installerText{
	{"تجهيز مجلدات التثبيت الخاصة", "Preparing private installation folders"},
	{"التحقق من ملفات الإصدار ونسخها", "Verifying and copying the release files"},
	{"إنشاء اتصال HTTPS خاص بالعيادة", "Creating the clinic’s secure HTTPS connection"},
	{"إنشاء حزمة الاسترداد وأول نسخة احتياطية مشفرة", "Creating the recovery package and first encrypted backup"},
	{"تثبيت خدمة العيادة للتشغيل التلقائي", "Installing the clinic service for automatic startup"},
	{"تثبيت شهادة العيادة العامة على هذا الجهاز", "Trusting the clinic’s public certificate on this computer"},
	{"تعريف اسم PraxisRx على هذا الكمبيوتر", "Registering the PraxisRx name on this computer"},
	{"السماح لأجهزة الشبكة المحلية الخاصة بالاتصال", "Allowing connections from devices on the private clinic network"},
	{"بدء الخدمة والتحقق من الاتصال الآمن", "Starting the service and checking the secure connection"},
	{"اكتمل التثبيت. احتفظ بحزمة الاسترداد والعبارة السرية في مكانين منفصلين", "Setup completed. Store the recovery package and secret phrase in separate places"},
}

func localizedStatus(lang, text string) string {
	english := normalizedUILanguage(lang) == "en"
	for _, entry := range installerProgress {
		if text == entry.ar || text == entry.en {
			if english {
				return entry.en
			}
			return entry.ar
		}
	}
	// This also allows a ready/existing/preview state to follow a language
	// switch without losing its source status.
	for _, key := range []string{"readyStatus", "existingStatus", "previewRunning"} {
		entry := installerTexts[key]
		if text == entry.ar || text == entry.en {
			return uiText(lang, key)
		}
	}
	return text
}

func localizedPublicStatus(lang, text string, result setup.Result) string {
	// statusRaw holds only public, previously redacted text. Translate the
	// marker as well when the operator switches language after an error.
	if normalizedUILanguage(lang) == "en" {
		text = strings.ReplaceAll(text, "[قيمة خاصة]", "[private value]")
	} else {
		text = strings.ReplaceAll(text, "[private value]", "[قيمة خاصة]")
	}
	text = localizedStatus(lang, text)
	placeholder := "[قيمة خاصة]"
	if normalizedUILanguage(lang) == "en" {
		placeholder = "[private value]"
	}
	secrets := []string{result.RecoveryPassphrase, result.BootstrapToken}
	// Redact the longer secret first when credential values overlap.
	if len(secrets[0]) < len(secrets[1]) {
		secrets[0], secrets[1] = secrets[1], secrets[0]
	}
	for _, secret := range secrets {
		if secret != "" {
			text = strings.ReplaceAll(text, secret, placeholder)
		}
	}
	return text
}

func localizedCompletionText(lang string, result setup.Result, lan bool, fingerprint string) string {
	var text string
	if normalizedUILanguage(lang) == "en" {
		text = fmt.Sprintf("Setup completed. Open the clinic and enter its actual details.\r\nAddress: %s\r\nRecovery package: %s\r\nPublic certificate: %s\r\nSHA256: %s", result.Origin, result.RecoveryFile, result.RootCertificateFile, fingerprint)
		if result.RecoveryPassphrase != "" {
			text += "\r\nCopy the recovery phrase from its private field and store it separately from the recovery package."
		} else {
			text += "\r\nUse the recovery phrase held by the administrator who created the recovery package manually."
		}
		if result.BootstrapToken != "" {
			text += "\r\nCopy the separate setup token and paste it into the clinic setup screen."
		}
		if lan {
			text += "\r\nOn each other clinic device, map PraxisRx to this computer’s address using DNS or the hosts file, then trust the public certificate. The administrator completes these steps manually on each device."
		}
	} else {
		text = fmt.Sprintf("اكتمل التثبيت. افتح العيادة وأدخل بياناتها الفعلية.\r\nالعنوان: %s\r\nحزمة الاسترداد: %s\r\nالشهادة العامة: %s\r\nSHA256: %s", result.Origin, result.RecoveryFile, result.RootCertificateFile, fingerprint)
		if result.RecoveryPassphrase != "" {
			text += "\r\nانسخ عبارة الاسترداد من الحقل الخاص واحفظها بعيدًا عن حزمة الاسترداد."
		} else {
			text += "\r\nاستخدم عبارة الاسترداد الموجودة لدى المسؤول الذي أنشأ حزمة الاسترداد يدويًا."
		}
		if result.BootstrapToken != "" {
			text += "\r\nانسخ رمز الإعداد المستقل والصقه في شاشة إعداد العيادة."
		}
		if lan {
			text += "\r\nعلى أجهزة الشبكة الأخرى، اربط الاسم PraxisRx بعنوان هذا الجهاز عبر DNS أو ملف hosts، ثم وثّق الشهادة العامة. ينجز المسؤول ذلك يدويًا على كل جهاز."
		}
	}
	return localizedPublicStatus(lang, text, result)
}
