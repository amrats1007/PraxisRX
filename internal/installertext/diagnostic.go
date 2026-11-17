// Package installertext formats public installer diagnostics for the selected
// display language. The caller must redact credentials before calling it.
package installertext

import (
	"crypto/sha256"
	"fmt"
	"regexp"
	"strings"
	"unicode"
)

type diagnosticCopy struct{ raw, ar, en string }

const publicNetworkRaw = "selected clinic network is Public; choose the explicit trusted Private option or use a Private/Domain clinic network"

var networkClassUnavailableCopy = diagnosticCopy{
	"",
	"فئة Windows WMI المطلوبة لإدارة الشبكة غير متاحة في هذه البيئة. راجع مكوّنات Windows وموفّر إدارة الشبكة قبل إعادة المحاولة. إذا كنت تختبر داخل Windows Sandbox، اختر «هذا الجهاز فقط»؛ واختبر استضافة شبكة العيادة على نظام Windows كامل أو جهاز Windows افتراضي كامل.",
	"A required Windows WMI network management class is unavailable in this environment. Check the Windows components and network management provider before retrying. If testing in Windows Sandbox, choose “This computer only”; test clinic LAN hosting on a full Windows installation or a full Windows virtual machine.",
}

var diagnosticCopies = []diagnosticCopy{
	networkClassUnavailableCopy,
	{publicNetworkRaw, "يصنّف Windows هذه الشبكة بأنها عامة. فعّل خيار تحويلها إلى شبكة خاصة إذا كنت تثق بشبكة العيادة، أو اختر شبكة خاصة/مُدارة.", "Windows classifies this network as Public. If this is your trusted clinic network, allow changing it to Private, or choose a Private/Domain network."},
	{"invalid subnet mask or prefix", "قناع الشبكة أو طول البادئة غير صالح.", "The subnet mask or prefix length is invalid."},
	{"subnet mask must be contiguous", "يجب أن يكون قناع الشبكة متصلًا دون فجوات.", "The subnet mask must be contiguous."},
	{"no connected clinic network adapter is available", "لا يوجد محول شبكة متصل متاح للعيادة. وصّل الجهاز بشبكة العيادة ثم أعد المحاولة.", "No connected clinic network adapter is available. Connect this device to the clinic network and retry."},
	{"invalid network adapter GUID", "اختر محول شبكة صالحًا من القائمة.", "Select a valid network adapter from the list."},
	{"invalid unicast IPv4 address", "أدخل عنوان IPv4 صالحًا وفريدًا لهذا الجهاز.", "Enter a valid, unique IPv4 address for this device."},
	{"reserved IPv4 range cannot be used as a clinic host or gateway", "لا يمكن استخدام نطاق IPv4 محجوز لعنوان مضيف العيادة أو البوابة.", "A reserved IPv4 range cannot be used for the clinic host or gateway."},
	{"invalid IPv4 DNS server", "أدخل عنوان IPv4 صالحًا لكل خادم DNS.", "Enter a valid IPv4 address for each DNS server."},
	{"reserved IPv4 range cannot be a DNS server", "لا يمكن استخدام عنوان من نطاق محجوز لخادم DNS.", "A reserved address cannot be used for a DNS server."},
	{"IPv4 prefix must be between 1 and 30", "يجب أن يكون طول بادئة IPv4 بين 1 و30.", "The IPv4 prefix length must be between 1 and 30."},
	{"IPv4 is the subnet or broadcast address", "اختر عنوانًا لجهاز داخل الشبكة؛ لا تستخدم عنوان الشبكة أو البث.", "Choose a device address within the subnet, rather than its network or broadcast address."},
	{"gateway must be a different usable IPv4 address in the clinic subnet", "يجب أن يكون عنوان البوابة صالحًا ومختلفًا عن عنوان الجهاز وضمن شبكة العيادة.", "The gateway must be a usable address in the clinic subnet, different from this device's address."},
	{"gateway is not a usable subnet address", "عنوان البوابة غير صالح للاستخدام داخل شبكة العيادة.", "The gateway is not a usable address within the clinic subnet."},
	{"too many DNS servers", "أدخل عددًا أقل من خوادم DNS.", "Enter fewer DNS servers."},
	{"DNS servers must be unique unicast IPv4 addresses", "يجب أن تكون عناوين خوادم DNS صالحة ومختلفة دون تكرار.", "DNS servers must be valid, distinct IPv4 addresses without duplicates."},
	{"selected network profile identity is missing or invalid", "تعذّر التحقق من هوية شبكة العيادة المختارة. أعد اختيار المحول ثم حاول مجددًا.", "The selected clinic network identity could not be verified. Select the adapter again and retry."},
	{"original active and persisted DHCP sources disagree; review adapter settings", "تختلف إعدادات DHCP الحالية عن الإعدادات المحفوظة. راجع محول الشبكة قبل المتابعة.", "Active DHCP settings differ from the saved settings. Review the network adapter before continuing."},
	{"requested IPv4 already has a different prefix; review existing settings", "العنوان المختار موجود بالفعل بطول بادئة مختلف. راجع إعدادات الشبكة الحالية.", "The selected IPv4 address already has a different prefix. Review the current network settings."},
	{"requested IPv4 is excluded from source selection; review existing settings", "العنوان المختار مستبعد من استخدامات الاتصال الحالية. راجع إعدادات محول الشبكة.", "The selected IPv4 address is excluded from active source selection. Review the adapter settings."},
	{"network adapter or selected profile changed; settings retained", "تغيّر محول الشبكة أو ملف الشبكة المختار. احتُفظ بالإعدادات الحالية؛ أعد مراجعتها.", "The adapter or selected network profile changed. Current settings were retained; review them again."},
	{"network profile category was changed externally; settings retained", "تغيّر نوع الشبكة خارج المثبّت. احتُفظ بالإعدادات الحالية.", "The network category was changed outside setup. Current settings were retained."},
	{"IPv4 DHCP was changed externally; settings retained", "تغيّرت إعدادات DHCP خارج المثبّت. احتُفظ بالإعدادات الحالية.", "IPv4 DHCP settings were changed outside setup. Current settings were retained."},
	{"IPv4 DNS was changed externally; settings retained", "تغيّرت إعدادات DNS خارج المثبّت. احتُفظ بالإعدادات الحالية.", "IPv4 DNS settings were changed outside setup. Current settings were retained."},
	{"manual IPv4 addresses were changed externally; settings retained", "تغيّرت عناوين IPv4 اليدوية خارج المثبّت. احتُفظ بالإعدادات الحالية.", "Manual IPv4 addresses were changed outside setup. Current settings were retained."},
	{"manual default routes were changed externally; settings retained", "تغيّرت مسارات البوابة خارج المثبّت. احتُفظ بالإعدادات الحالية.", "Manual gateway routes were changed outside setup. Current settings were retained."},
	{"Windows returned a different adapter", "أعاد Windows بيانات محول شبكة مختلف. أعد اختيار محول العيادة.", "Windows returned a different network adapter. Select the clinic adapter again."},
	{"native clinic network configuration requires Windows 10 or 11", "يتطلب إعداد شبكة العيادة نظام Windows 10 أو Windows 11.", "Clinic network configuration requires Windows 10 or Windows 11."},
	{"client IPv4 must be a unique different address in the kit subnet with the same prefix", "اختر عنوان IPv4 فريدًا لهذا الجهاز ضمن شبكة المضيف وبطول البادئة نفسه، ولا تستخدم عنوان المضيف.", "Choose a unique IPv4 address for this device in the host subnet with the same prefix. Do not use the host address."},
	{"this computer is a clinic host; client setup refused", "هذا الجهاز يستضيف العيادة؛ استخدم حزمة أجهزة العيادة على جهاز إضافي.", "This computer hosts the clinic. Use the clinic device package on an additional device."},
	{"clinic host role detected; client removal refused", "هذا الجهاز يستضيف العيادة. استخدم أداة إزالة مضيف العيادة لهذا الجهاز.", "This computer hosts the clinic. Use the clinic host removal tool for this device."},
	{"PraxisRX already has an unrelated or conflicting hosts entry; retained unchanged", "يوجد تعارض في ملف hosts لاسم PraxisRX. أزل إعداد جهاز العيادة السابق إن كان مثبتًا، أو راجع تعيين الاسم قبل إعادة المحاولة. احتُفظ بالملف دون تغيير.", "A conflicting PraxisRX mapping exists in the Windows hosts file. Remove the previous clinic client if installed, or review the mapping before retrying. The file was retained unchanged."},
	{"uninstall requires an authenticated initialized installation", "تتطلب الإزالة سجل تثبيت موثوقًا مع اكتمال نسخ ملفات البرنامج وتهيئة بيانات العيادة وشهادتها. احتُفظ بالملفات للمراجعة أو استئناف التثبيت.", "Removal requires an authenticated installation with published program files and initialized clinic data and certificates. Files were retained for review or setup resume."},
	{"finish pending removal before installation", "أكمل عملية الإزالة السابقة قبل بدء تثبيت جديد.", "Finish the pending removal before starting a new installation."},
	{"installed client belongs to another public kit; remove it first", "هذا الجهاز مرتبط بحزمة عيادة مختلفة. استخدم الحزمة الأصلية للإصلاح أو أزل التثبيت أولًا.", "This device belongs to a different clinic package. Use the original package for repair, or remove the installation first."},
	{"network change requires removal and a new reviewed installation", "لتغيير إعدادات الشبكة المسجلة، أزل تثبيت العميل أولًا ثم راجع إعدادات تثبيت جديد.", "To change the recorded network settings, remove the client installation first, then review a new installation."},
	{"network controller unavailable", "تعذّر الوصول إلى أداة إعداد الشبكة. راجع صلاحيات المسؤول وإعدادات Windows ثم أعد المحاولة.", "The network configuration tool is unavailable. Review administrator permissions and Windows settings, then retry."},
	{"another clinic-client setup or removal is running", "هناك إعداد أو إزالة أخرى لجهاز العيادة قيد التشغيل. انتظر اكتمالها ثم أعد المحاولة.", "Another clinic device setup or removal is running. Wait for it to finish, then retry."},
	{"public CA is expired or not yet valid", "شهادة العيادة منتهية الصلاحية أو لم يبدأ سريانها. راجع تاريخ الجهاز وشهادة المضيف.", "The clinic certificate has expired or is not valid yet. Review this device's date and the host certificate."},
	{"invalid public CA", "شهادة العيادة العامة غير صالحة. انسخ حزمة العميل الكاملة من المضيف مجددًا.", "The public clinic certificate is invalid. Copy the complete client package from the host again."},
	{"clinic public certificate is invalid", "شهادة العيادة العامة غير صالحة. راجع شهادة المضيف قبل إنشاء حزمة أجهزة العيادة.", "The public clinic certificate is invalid. Review the host certificate before creating the device package."},
	{"public root DER SHA256 does not match manifest", "بصمة شهادة العيادة لا تطابق بيانات الحزمة. انسخ الحزمة الكاملة من المضيف مجددًا.", "The clinic certificate fingerprint does not match the package metadata. Copy the complete package from the host again."},
	{"unsupported public client manifest version", "إصدار بيانات حزمة أجهزة العيادة غير مدعوم. استخدم الحزمة المحدّثة من المضيف.", "This device package metadata version is unsupported. Use the updated package from the host."},
	{"host IPv4 must be canonical usable unicast IPv4", "عنوان IPv4 لمضيف العيادة غير صالح. راجع إعدادات المضيف وأعد إنشاء الحزمة.", "The clinic host IPv4 address is invalid. Review the host settings and recreate the package."},
	{"host IPv4 cannot use an unspecified or reserved address", "لا يمكن استخدام عنوان IPv4 غير محدد أو محجوز لمضيف العيادة.", "The clinic host cannot use an unspecified or reserved IPv4 address."},
	{"host IPv4 prefix must be between 1 and 30", "يجب أن يكون طول بادئة شبكة المضيف بين 1 و30.", "The host subnet prefix length must be between 1 and 30."},
	{"host IPv4 cannot be the subnet network or broadcast address", "عنوان المضيف لا يمكن أن يكون عنوان الشبكة أو البث.", "The host address cannot be the subnet network or broadcast address."},
	{"invalid HTTPS clinic origin", "عنوان اتصال HTTPS بالعيادة غير صالح. راجع حزمة المضيف.", "The HTTPS clinic address is invalid. Review the host package."},
	{"invalid clinic DNS hostname", "اسم مضيف العيادة غير صالح. راجع بيانات الحزمة.", "The clinic hostname is invalid. Review the package metadata."},
	{"invalid clinic origin TCP port", "منفذ اتصال العيادة غير صالح. راجع بيانات حزمة المضيف.", "The clinic connection port is invalid. Review the host package metadata."},
	{"client receipt belongs to a different installed architecture/location; use its installed tool", "سجل العميل يخص معمارية أو مسار تثبيت مختلفًا. استخدم أداة العميل المثبتة على هذا الجهاز.", "The client receipt belongs to a different installed architecture or location. Use this device's installed client tool."},
	{"saved CA fingerprint mismatch", "بصمة الشهادة المحفوظة لا تطابق سجل العميل. راجع التثبيت المحلي قبل المتابعة.", "The saved certificate fingerprint does not match the client receipt. Review the local installation before continuing."},
	{"client artifact identity changed; retained", "تغيّرت هوية أحد مكونات العميل. احتُفظ به دون تعديل للمراجعة.", "A client component's identity changed. It was retained unchanged for review."},
	{"client file changed", "تغيّر أحد ملفات العميل منذ تثبيته. راجعه قبل المتابعة.", "A client file changed after installation. Review it before continuing."},
	{"client authority owner is not administrator or SYSTEM", "مجلد العميل لا يملكه المسؤول أو حساب النظام. راجع صلاحيات التثبيت المحلي.", "The client directory is not owned by an administrator or the system account. Review the local installation permissions."},
	{"client authority permits user mutation", "صلاحيات مجلد العميل تسمح بتعديله من حساب غير موثوق. راجع الصلاحيات قبل المتابعة.", "The client directory permissions allow untrusted modification. Review its permissions before continuing."},
	{"retirement parent permits unrelated mutation", "تعذّر إنهاء إزالة جهاز العيادة لأن صلاحيات أحد المجلدات الحاوية تسمح بتعديل سجل الإزالة من حساب غير موثوق. راجع صلاحيات المجلدات الحاوية ثم أعد الإزالة.", "Client removal could not finish because a parent folder's permissions allow untrusted changes to the removal record. Review the parent folder permissions, then retry removal."},
	{"invalid uninstall parent", "تعذّر التحقق من العملية الأصلية لأداة الإزالة. أغلق الأداة المثبتة وأعد الإزالة من الحزمة المستخرجة.", "The original removal process could not be verified. Close the installed tool and retry removal from the extracted package."},
	{"Access is denied.", "رُفض الوصول. شغّل المثبّت بصلاحيات المسؤول وراجع صلاحيات المسار.", "Access was denied. Run setup as administrator and review the path permissions."},
	{"The system cannot find the file specified.", "تعذّر العثور على الملف المحدد.", "The specified file could not be found."},
	{"The system cannot find the path specified.", "تعذّر العثور على المسار المحدد.", "The specified path could not be found."},
	{"The process cannot access the file because it is being used by another process.", "الملف مستخدم بواسطة برنامج آخر. أغلق البرنامج الذي يستخدمه ثم أعد المحاولة.", "Another program is using the file. Close that program and retry."},
	{"The directory is not empty.", "المجلد غير فارغ. راجع الملفات المتبقية قبل المتابعة.", "The directory is not empty. Review the remaining files before continuing."},
	{"There is not enough space on the disk.", "لا توجد مساحة كافية على القرص. حرّر مساحة ثم أعد المحاولة.", "There is not enough disk space. Free space and retry."},
	{"Invalid access to memory location.", "تعذّر الوصول إلى موقع في الذاكرة (خطأ Windows 998).", "Invalid access to memory location (Windows error 998)."},
	{"context deadline exceeded", "انتهت مهلة العملية. راجع الاتصال والخدمة ثم أعد المحاولة.", "The operation timed out. Review the connection and service, then retry."},
	{"i/o timeout", "انتهت مهلة الاتصال. راجع عنوان المضيف واتصال شبكة العيادة.", "The connection timed out. Review the host address and clinic network connection."},
	{"No connection could be made because the target machine actively refused it.", "رفض المضيف الاتصال. تأكد من تشغيل خدمة العيادة وصحة العنوان والمنفذ.", "The host refused the connection. Check that the clinic service is running and that the address and port are correct."},
	{"A socket operation was attempted to an unreachable network.", "تعذّر الوصول إلى الشبكة. راجع اتصال الجهاز ومحول شبكة العيادة.", "The network is unreachable. Review this device's connection and clinic network adapter."},
	{"No such host is known.", "تعذّر العثور على اسم المضيف. راجع اسم العيادة وإعدادات DNS أو تعريف الاسم على الجهاز.", "The hostname could not be found. Review the clinic hostname and DNS or local hostname mapping."},
	{"context canceled", "أُلغيت العملية.", "The operation was canceled."},
	{"EOF", "انقطع الاتصال أو انتهت البيانات قبل اكتمال العملية.", "The connection or data ended before the operation completed."},
	{"", "تعذّر إكمال العملية بسبب خطأ غير مصنّف. راجع الأدلة الفنية ومرجع التشخيص أدناه.", "The operation could not finish because of an unclassified error. Review the technical evidence and diagnostic reference below."},
}

var diagnosticWrappers = []diagnosticCopy{
	{"clinic TLS connection failed: ", "تعذّر الاتصال الآمن بمضيف العيادة: ", "The secure connection to the clinic host failed: "},
	{"clinic TLS verification failed: ", "تعذّر التحقق من شهادة اتصال العيادة: ", "The clinic connection certificate could not be verified: "},
	{"original network settings could not be restored safely: ", "تعذّرت استعادة إعدادات الشبكة الأصلية بأمان: ", "The original network settings could not be restored safely: "},
	{"Windows network operation failed: ", "تعذّر تنفيذ إعداد الشبكة في Windows: ", "The Windows network operation failed: "},
	{"inspect current clinic adapter before creating the client package: ", "تعذّر فحص محول العيادة قبل إنشاء حزمة الأجهزة: ", "The clinic adapter could not be inspected before creating the device package: "},
	{"client cleanup retained retry authority; close running installed tool and retry removal from extracted kit: ", "احتُفظ بسجل إعادة محاولة الإزالة. أغلق أداة العميل المثبتة وأعد الإزالة من الحزمة المستخرجة: ", "The removal retry record was retained. Close the installed client tool and retry removal from the extracted package: "},
}

type evidence struct{ kind, value string }

var evidenceLabels = map[string][2]string{
	"path": {"المسار: ", "Path: "}, "address": {"العنوان: ", "Address: "},
	"identifier": {"المعرّف: ", "Identifier: "}, "code": {"رمز النظام: ", "System code: "},
	"file": {"الملف: ", "File: "}, "reference": {"مرجع التشخيص: ", "Diagnostic reference: "},
	"data": {"بيانات فنية: ", "Technical data: "},
}

var (
	pathStartEvidence  = regexp.MustCompile(`(?i)[a-z]:\\|\\\\[^\\\r\n"']+\\`)
	pathFileEnd        = regexp.MustCompile(`(?i)\.(?:exe|json|crt|zip|dll|db(?:-shm|-wal)?|pem|ini|xml|txt|pending|bak|log|pfx|key|sql|yaml|yml|toml)\b`)
	pathCausalSuffix   = regexp.MustCompile(`(?i)[ \t]+(?:because[ \t]+|due to[ \t]+|failed[ \t]+|could not[ \t]+|cannot[ \t]+|access (?:was )?denied\b|was (?:denied|not|unavailable|missing)\b|بسبب[ \t]+|لأن[ \t]+|تعذّر[ \t]+|تعذر[ \t]+|لم (?:يتم|يمكن)[ \t]+)`)
	urlEvidence        = regexp.MustCompile(`(?i)\bhttps?://[^\s<>()]+`)
	identifierEvidence = regexp.MustCompile(`\bS-[0-9]+(?:-[0-9]+)+\b|\{?[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}?|\b[A-Z][A-Za-z]+(?:Ex)?W\b|\b(?:Get-NetAdapter|(?:Get|Set)-NetConnectionProfile|(?:Get|Set)-NetIPInterface|(?:Get|New|Remove)-NetIPAddress|(?:Get|New|Remove)-NetRoute|(?:Get|Set)-DnsClientServerAddress|MSFT_(?:Net|DNSClient)[A-Za-z0-9_]*)\b`)
	addressEvidence    = regexp.MustCompile(`\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}(?::[0-9]{1,5}|/[0-9]{1,2})?\b`)
	dataEvidence       = regexp.MustCompile(`\b(?:0[xX][0-9a-fA-F]+|[a-fA-F0-9]{64}|(?:mask|flags|native-code|errno|mod4|mod8|bytes)=(?:0[xX][0-9a-fA-F]+|[0-9]+))\b`)
	invalidClassCode   = regexp.MustCompile(`(?i)\b0x80041010\b`)
	codeEvidence       = regexp.MustCompile(`(?i)(?:windows error|native-code|errno|error|code)[ =:]+([0-9]+)\b|\(([0-9]{1,10})\)`)
	fileEvidence       = regexp.MustCompile(`(?i)\b[A-Za-z0-9_][A-Za-z0-9_.-]*\.(?:exe|json|crt|zip|dll|db|pem|ini|xml|txt|pending|bak)\b`)
	referenceEvidence  = regexp.MustCompile(`\bERR-[A-F0-9]{12}\b`)
	latinWords         = regexp.MustCompile(`[A-Za-z][A-Za-z0-9_-]*`)
)

func english(language string) bool {
	language = strings.ToLower(strings.TrimSpace(language))
	return language == "en" || strings.HasPrefix(language, "en-")
}

func selected(language string, ar, en string) string {
	if english(language) {
		return en
	}
	return ar
}

// Diagnostic keeps known actionable copy and language-neutral evidence. An
// unknown foreign-language paragraph is replaced only at the display boundary,
// with a stable reference instead of pretending that its meaning is known.
func Diagnostic(language, source string) string {
	if source == "" {
		return ""
	}
	if strings.HasPrefix(strings.TrimSpace(source), "حزمة تجهيز أجهزة العيادة غير مكتملة؛ الملف ") || strings.HasPrefix(strings.TrimSpace(source), "Incomplete clinic client package.") {
		copy := selected(language,
			"حزمة أجهزة العيادة غير مكتملة. انسخ PraxisRX-Client-Package.zip من مجلد ClientSetup على مضيف العيادة، واختر «استخراج الكل»، ثم شغّل الأداة المناسبة من المجلد المستخرج مع manifest.json وroot-ca.crt.",
			"The clinic device package is incomplete. Copy PraxisRX-Client-Package.zip from ClientSetup on the clinic host, extract all files, then run the matching tool from the extracted folder with manifest.json and root-ca.crt.")
		return withEvidence(language, copy, source, false)
	}
	return diagnostic(language, source, 0)
}

func diagnostic(language, source string, depth int) string {
	if translated, ok := knownCopy(language, strings.TrimSpace(source)); ok {
		return translated
	}
	if depth < 8 {
		for _, wrapper := range diagnosticWrappers {
			for _, prefix := range []string{wrapper.raw, wrapper.ar, wrapper.en} {
				if cause, found := strings.CutPrefix(source, prefix); found && cause != "" {
					// This HRESULT identifies an unavailable WMI class, not an empty
					// adapter query. Keep the entire native cause as one evidence block.
					if wrapper.raw == "Windows network operation failed: " && invalidClassCode.MatchString(cause) {
						return withEvidence(language, selected(language, networkClassUnavailableCopy.ar, networkClassUnavailableCopy.en), cause, true)
					}
					return strings.TrimSpace(selected(language, wrapper.ar, wrapper.en)) + "\r\n" + diagnostic(language, cause, depth+1)
				}
			}
		}
	}
	// Preserve selected-language lines, including their original line endings.
	// Translate adjacent foreign diagnostic lines as one bounded block.
	lines := strings.SplitAfter(source, "\n")
	var output strings.Builder
	var pending strings.Builder
	flush := func() {
		if pending.Len() == 0 {
			return
		}
		block := pending.String()
		pending.Reset()
		ending := ""
		if strings.HasSuffix(block, "\r\n") {
			ending = "\r\n"
		} else if strings.HasSuffix(block, "\n") {
			ending = "\n"
		}
		output.WriteString(withEvidence(language, selected(language, diagnosticCopies[len(diagnosticCopies)-1].ar, diagnosticCopies[len(diagnosticCopies)-1].en), strings.TrimRight(block, "\r\n"), true))
		output.WriteString(ending)
	}
	for _, line := range lines {
		body := strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r")
		ending := line[len(body):]
		if translated, ok := knownCopy(language, strings.TrimSpace(body)); ok {
			flush()
			output.WriteString(translated)
			output.WriteString(ending)
			continue
		}
		if translated, ok := evidenceLine(language, body); ok {
			flush()
			output.WriteString(translated)
			output.WriteString(ending)
			continue
		}
		if targetLanguage(language, body) {
			flush()
			output.WriteString(line)
			continue
		}
		// A localized wrapper can contain a new native cause on the same line.
		// Keep its useful guidance instead of replacing the whole paragraph.
		if depth < 8 {
			if prefix, cause, found := strings.Cut(body, ": "); found && prefix != "" && cause != "" && targetLanguage(language, prefix) {
				flush()
				output.WriteString(prefix + ":\r\n" + diagnostic(language, cause, depth+1) + ending)
				continue
			}
		}
		pending.WriteString(line)
	}
	flush()
	return output.String()
}

func knownCopy(language, text string) (string, bool) {
	if translated, ok := uninstallArtifactCopy(language, text); ok {
		return translated, true
	}
	for _, copy := range diagnosticCopies {
		if (copy.raw != "" && text == copy.raw) || text == copy.ar || text == copy.en {
			return selected(language, copy.ar, copy.en), true
		}
	}
	// Native errors frequently wrap their fixed system cause after a path or
	// operation. Translate the complete cause while retaining structured data.
	if _, cause, found := strings.Cut(text, ": "); found {
		if translated, known := exactCause(language, cause); known {
			return withEvidence(language, translated, text, false), true
		}
	}
	return "", false
}

func exactCause(language, text string) (string, bool) {
	for _, copy := range diagnosticCopies {
		if copy.raw != "" && text == copy.raw {
			return selected(language, copy.ar, copy.en), true
		}
	}
	return "", false
}

func evidenceLine(language, text string) (string, bool) {
	for kind, labels := range evidenceLabels {
		for _, prefix := range labels {
			if value, found := strings.CutPrefix(text, prefix); found && value != "" && metadataValue(kind, value) && targetLanguage(language, value) {
				return selected(language, evidenceLabels[kind][0], evidenceLabels[kind][1]) + value, true
			}
		}
	}
	return "", false
}

func metadataValue(kind, value string) bool {
	full := func(pattern *regexp.Regexp) bool {
		match := pattern.FindStringIndex(value)
		return match != nil && match[0] == 0 && match[1] == len(value)
	}
	switch kind {
	case "path":
		if len(value) > 2 && value[0] == '"' && value[len(value)-1] == '"' && strings.Count(value, `"`) == 2 {
			// Quotes make an explicitly collected path unambiguous on later
			// presentation, even if its real filename ends in ".zip copy".
			inner := value[1 : len(value)-1]
			start := pathStartEvidence.FindStringIndex(inner)
			return start != nil && start[0] == 0 && !strings.ContainsAny(inner, "\r\n") && !strings.Contains(inner[2:], ": ")
		}
		start := pathStartEvidence.FindStringIndex(value)
		if start == nil || start[0] != 0 || strings.Contains(value[2:], ": ") {
			return false
		}
		return causalPathEnd(value) == 0
	case "address":
		return full(urlEvidence) || full(addressEvidence)
	case "identifier":
		return full(identifierEvidence)
	case "code":
		return value != "" && strings.Trim(value, "0123456789") == ""
	case "file":
		return full(fileEvidence)
	case "reference":
		return full(referenceEvidence)
	case "data":
		remaining := dataEvidence.ReplaceAllString(value, "")
		return strings.TrimSpace(remaining) == ""
	}
	return false
}

func targetLanguage(language, text string) bool {
	for _, item := range collectEvidence(text) {
		text = strings.ReplaceAll(text, item.value, "")
	}
	if english(language) {
		return !strings.ContainsFunc(text, func(r rune) bool { return unicode.In(r, unicode.Arabic) })
	}
	allowed := map[string]bool{"Windows": true, "BitLocker": true, "SmartScreen": true, "Defender": true, "PraxisRX": true, "PraxisRXStorageGuard": true, "SYSTEM": true, "Administrators": true, "DHCP": true, "DNS": true, "IPv4": true, "IPv6": true, "IP": true, "TCP": true, "TLS": true, "HTTPS": true, "HTTP": true, "SHA256": true, "SHA-256": true, "DER": true, "PEM": true, "GUID": true, "SID": true, "DACL": true, "ACE": true, "ACL": true, "Public": true, "Private": true, "Domain": true, "DomainAuthenticated": true, "hosts": true, "ClientSetup": true, "x64": true, "x86": true, "mask": true, "flags": true, "ERR-": true}
	for _, word := range latinWords.FindAllString(text, -1) {
		if !allowed[word] {
			return false
		}
	}
	return true
}

func collectEvidence(text string) []evidence {
	var result []evidence
	seen := map[string]bool{}
	add := func(kind, value string) {
		if value != "" && !seen[value] {
			seen[value] = true
			result = append(result, evidence{kind, value})
		}
	}
	for _, value := range collectPaths(text) {
		add("path", value)
	}
	for _, item := range []struct {
		pattern *regexp.Regexp
		kind    string
	}{{urlEvidence, "address"}, {identifierEvidence, "identifier"}, {addressEvidence, "address"}, {dataEvidence, "data"}, {referenceEvidence, "reference"}, {fileEvidence, "file"}} {
		for _, value := range item.pattern.FindAllString(text, -1) {
			inside := false
			for _, existing := range result {
				if strings.Contains(existing.value, value) {
					inside = true
					break
				}
			}
			if !inside {
				add(item.kind, value)
			}
		}
	}
	for _, match := range codeEvidence.FindAllStringSubmatch(text, -1) {
		if match[1] != "" {
			add("code", match[1])
		} else {
			add("code", match[2])
		}
	}
	return result
}

// Absolute paths can contain spaces and Arabic filenames. Trust a complete
// standalone path or a quoted/native-delimited value; inline unquoted paths
// need an identifiable filename boundary so a cause cannot become path data.
func collectPaths(text string) []string {
	var paths []string
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		starts := pathStartEvidence.FindAllStringIndex(line, -1)
		for index, start := range starts {
			end := len(line)
			if index+1 < len(starts) {
				end = starts[index+1][0]
			}
			value := line[start[0]:end]
			quoted := false
			if start[0] > 0 && (line[start[0]-1] == '"' || line[start[0]-1] == '\'') {
				quote := line[start[0]-1]
				if close := strings.IndexByte(value, quote); close >= 0 {
					value = value[:close]
					quoted = true
				}
			}
			if !quoted {
				if tail, _, found := strings.Cut(value[2:], ": "); found {
					value = value[:2] + tail
				} else if finish := causalPathEnd(value); finish > 0 {
					value = value[:finish]
				} else if start[0] != 0 {
					if finish := inlineFileEnd(value); finish > 0 {
						value = value[:finish]
					} else {
						continue
					}
				}
			}
			value = strings.TrimSpace(value)
			if value != "" {
				paths = append(paths, value)
			}
		}
	}
	return paths
}

func causalPathEnd(value string) int {
	component := strings.LastIndexByte(value, '\\') + 1
	if match := pathCausalSuffix.FindStringIndex(value[component:]); match != nil {
		return component + match[0]
	}
	return 0
}

func inlineFileEnd(value string) int {
	component := strings.LastIndexByte(value, '\\') + 1
	match := pathFileEnd.FindStringIndex(value[component:])
	if match == nil {
		return 0
	}
	end := component + match[1]
	// Keep adjacent extension suffixes such as release.json.bak or db-wal.
	for end < len(value) && value[end] == '.' {
		part := end + 1
		for part < len(value) && ((value[part] >= 'a' && value[part] <= 'z') || (value[part] >= 'A' && value[part] <= 'Z') || (value[part] >= '0' && value[part] <= '9') || value[part] == '-' || value[part] == '_') {
			part++
		}
		if part == end+1 {
			break
		}
		end = part
	}
	return end
}

func withEvidence(language, message, source string, reference bool) string {
	var output strings.Builder
	output.WriteString(message)
	for _, item := range collectEvidence(source) {
		output.WriteString("\r\n")
		labels := evidenceLabels[item.kind]
		output.WriteString(selected(language, labels[0], labels[1]))
		if item.kind == "path" {
			// Preserve the exact path bytes between literal quotes. Escaping its
			// backslashes would alter copyable evidence and repeated formatting.
			output.WriteString(`"` + item.value + `"`)
		} else {
			output.WriteString(item.value)
		}
	}
	if reference {
		digest := sha256.Sum256([]byte(source))
		output.WriteString("\r\n" + selected(language, evidenceLabels["reference"][0], evidenceLabels["reference"][1]) + fmt.Sprintf("ERR-%X", digest[:6]))
	}
	return output.String()
}
