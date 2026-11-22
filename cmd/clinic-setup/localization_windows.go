//go:build windows

package main

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/misktech/praxisrx/internal/setup"
)

type installerText struct {
	ar, en string
}

// Keep the visible UI in one catalog so changing language updates controls,
// painted labels, installation progress and dialogs together.
var installerTexts = map[string]installerText{
	"restoreTitle":                    {"استعادة عيادة", "Restore clinic"},
	"restoreDetails":                  {"اختر النسخة المحمولة واستخدم عبارة الاسترداد الأصلية.", "Choose the portable export and use its original recovery phrase."},
	"restoreArchive":                  {"ملف النسخة الاحتياطية المشفّرة (ZIP)", "Encrypted backup file (ZIP)"},
	"restorePhrase":                   {"عبارة الاسترداد الأصلية", "Original recovery phrase"},
	"restoreShow":                     {"إظهار العبارة", "Show phrase"},
	"restoreHide":                     {"إخفاء العبارة", "Hide phrase"},
	"restoreStart":                    {"بدء الاستعادة", "Start restore"},
	"restoreNotice":                   {"ستُستخدم المجلدات وطريقة الاتصال التي اخترتها في شاشة المثبّت. يجب أن تكون المجلدات فارغة. استخدم «تنزيل النسخ المشفرة» من النظام القديم؛ حزمة الاسترداد موجودة داخل ملف التصدير.", "Setup will use the folders and connection mode selected in the main window. Destination folders must be empty. Use Download encrypted backups in the old clinic; the ZIP already includes the recovery package."},
	"restoreFileError":                {"تعذر اختيار الملف. راجع مكان النسخة وصلاحية قراءتها.", "The file could not be selected. Check its location and read access."},
	"restoreInputError":               {"اختر ملف التصدير المحمول وأدخل عبارة الاسترداد الأصلية.", "Choose the portable export and enter its original recovery phrase."},
	"restoreArchiveError":             {"تعذر التحقق من النسخة أو عبارة الاسترداد. راجع العبارة واستخدم ملف التصدير المحمول الكامل، ثم أعد المحاولة.", "The archive or recovery phrase could not be verified. Check the phrase and use the complete portable export, then retry."},
	"restoreIdentityError":            {"هذه المحاولة مرتبطة بنسخة احتياطية أخرى. استخدم الملف الأصلي لاستكمالها؛ احتُفظ بالبيانات دون استبدال.", "This attempt is bound to another backup. Use its original file to continue; retained data was not replaced."},
	"restorePendingError":             {"انقطعت الاستعادة عند مرحلة نشر البيانات أو تعذر إثبات اكتمالها. احتُفظ بالملفات دون إعادة الاستعادة فوقها. يلزم فحص محلي قبل المتابعة.", "Restoration was interrupted during data publication or completion could not be proved. Files were retained without replaying the archive over them. Local review is required before continuing."},
	"restoreComplete":                 {"اكتملت استعادة العيادة على هذا الجهاز.", "The clinic was restored on this computer."},
	"restoreLogin":                    {"افتح العيادة وسجّل الدخول بحسابك السابق وكلمة مروره.", "Open the clinic and sign in with your existing account and password."},
	"restoreKeepPhrase":               {"احتفظ بعبارة الاسترداد الأصلية؛ لم تتغير. احفظ حزمة الاسترداد بعيدًا عن العبارة.", "Keep the original recovery phrase; it has not changed. Store the recovery package separately from the phrase."},
	"versionLabel":                    {"إصدار", "Version"},
	"updateWizardIntro":               {"تحديث آمن من المثبت غير المتصل مع الحفاظ على بيانات العيادة.", "Safely update from this offline installer while retaining clinic data."},
	"updateRecoveryHint":              {"تبقى عبارة الاسترداد الأصلية كما هي.", "Original recovery phrase retained."},
	"updateTokenHint":                 {"لا يلزم رمز إعداد جديد للتحديث.", "No new setup token is required for the update."},
	"updateAction":                    {"تحديث", "Update"},
	"updateResumeAction":              {"استكمال التحديث", "Resume update"},
	"updateBlockedAction":             {"التحديث غير متاح", "Update unavailable"},
	"updateTitle":                     {"تحديث النظام", "Update PraxisRX"},
	"updateConfirmHeading":            {"تأكيد تحديث العيادة", "Confirm clinic update"},
	"updateConfirmDetails":            {"راجع الإصدارين ونقطة الاسترجاع قبل البدء.", "Review versions and checkpoint"},
	"updateCancel":                    {"إلغاء", "Cancel"},
	"updateDowntime":                  {"ستتوقف العيادة مؤقتًا أثناء النسخ الاحتياطي والتحديث والتحقق. أتمم العمل الجاري قبل البدء.", "The clinic will pause for backup, update and verification. Finish current work before starting."},
	"updateVersionPair":               {"الإصدار المثبت: %s\r\nإصدار المثبت الحالي: %s", "Installed release: %s\r\nThis installer release: %s"},
	"updateDataLabel":                 {"بيانات العيادة الحالية:", "Current clinic data:"},
	"updateBackupLabel":               {"نقطة الاسترجاع المشفرة:", "Encrypted checkpoint:"},
	"updateRetainNotice":              {"تُحفظ الحسابات والسجلات والمسارات والمفاتيح والشهادات وعبارة الاسترداد الأصلية. لا تتغير أجهزة الشبكة الأخرى.", "Accounts, records, paths, keys, certificates and the original recovery phrase are retained. Other clinic devices are unchanged."},
	"updateAvailableNotice":           {"يتوفر تحديث من هذا المثبت. راجع التأكيد قبل إيقاف العيادة.", "An update is available in this installer. Review confirmation before pausing the clinic."},
	"updatePendingNotice":             {"التحديث غير مكتمل. أعد فتح المثبت الذي بدأ المعاملة لاستكمالها. لن يتيح المثبت فتح العيادة حتى التحقق من حالة تشغيل صالحة.", "The update is incomplete. Reopen the installer that began this transaction to resume it. Setup keeps clinic opening disabled until a usable running state is verified."},
	"updateCurrentNotice":             {"الإصدار نفسه مثبت بالفعل ويمكن فتح العيادة.", "This exact release is already installed. The clinic can be opened."},
	"updateStoppedNotice":             {"خدمة العيادة متوقفة. لن يفتح المثبت العيادة أو يغير حالة التشغيل الأصلية.", "The clinic service is stopped. Setup will preserve its original running state."},
	"updateBlockedNotice":             {"تعذر إثبات أهلية هذا المثبت للتحديث. استخدم الحزمة الأصلية الموثوقة وراجع حالة المضيف.", "This installer could not be verified for an update. Use the original trusted package and review the host state."},
	"updateSameVersionNotice":         {"يحمل المثبت رقم الإصدار نفسه، لكن بناءه ليس أحدث من النسخة المثبتة. استخدم أحدث مثبت.", "This installer has the same version but is not a newer build than the installed one. Use the latest installer."},
	"updateBuildTime":                 {"بناء %s", "Build %s"},
	"updateBuildUnknown":              {"تاريخ البناء غير معروف", "Build date unknown"},
	"updateOlderNotice":               {"لا يُسمح بتثبيت إصدار أقدم فوق الإصدار الحالي.", "An older release cannot replace the installed release."},
	"updateArchitectureNotice":        {"معمارية المثبت تختلف عن التثبيت الحالي. استخدم الحزمة المطابقة.", "The installer architecture differs from this installation. Use the matching package."},
	"updateSchemaNotice":              {"مخطط قاعدة البيانات غير متوافق مع عقد هذا التحديث.", "The database schema is incompatible with this update contract."},
	"updateProgressHeading":           {"جارٍ تحديث العيادة", "Updating clinic"},
	"updateProgressNotice":            {"جارٍ تنفيذ خطوات التحديث المتحققة. انتظر اكتمال العملية.", "Verified update steps are running. Wait for the operation to finish."},
	"updateStage":                     {"التحقق من ملفات التحديث وتجهيزها", "Verify and stage update files"},
	"updateStop":                      {"إيقاف العيادة مؤقتًا للتحديث", "Pause clinic for update"},
	"updateCheckpoint":                {"إنشاء نسخة احتياطية مشفرة والتحقق منها", "Create and verify encrypted checkpoint"},
	"updateMaintenance":               {"حماية العيادة أثناء التحديث", "Protect clinic during maintenance"},
	"updatePublish":                   {"تثبيت ملفات الإصدار الجديد", "Publish the new release files"},
	"updateVerify":                    {"التحقق من جاهزية الإصدار الجديد", "Verify the new release readiness"},
	"updateCommit":                    {"تسجيل الإصدار الجديد", "Commit the new release"},
	"updateFinish":                    {"إتمام التحديث وإعادة حالة التشغيل", "Complete update and restore running state"},
	"updateRollbackStop":              {"إيقاف الإصدار غير المكتمل", "Stop the incomplete release"},
	"updateRollbackFiles":             {"إعادة ملفات الإصدار السابق", "Restore original release files"},
	"updateRollbackData":              {"استعادة نقطة البيانات الأصلية", "Restore original data checkpoint"},
	"updateRollbackCommit":            {"تثبيت استرجاع الإصدار السابق", "Commit the original release restoration"},
	"updateRestoreServices":           {"إعادة حالة تشغيل العيادة السابقة", "Restore original clinic running state"},
	"updateRollbackFinish":            {"إتمام استرجاع الإصدار السابق", "Complete original release restoration"},
	"updateCompleteHeading":           {"اكتمل تحديث العيادة", "Clinic update complete"},
	"updateCompleteNotice":            {"تم التحقق من الإصدار الجديد وحفظ نقطة الاسترجاع المشفرة.", "The new release is verified and the encrypted checkpoint is retained."},
	"updateRollbackHeading":           {"أُعيد الإصدار السابق", "Original release restored"},
	"updateRollbackNotice":            {"لم يكتمل التحديث. أصبح الإصدار السابق وبيانات العيادة صالحين للاستخدام مجددًا. يمكنك إعادة المحاولة بعد المراجعة.", "The update did not complete. The original release and clinic data are usable again. Review before retrying."},
	"updatePendingHeading":            {"يلزم استكمال التحديث", "Update resume required"},
	"updateFailureHeading":            {"تعذر إتمام التحديث", "Update could not complete"},
	"updateFailureNotice":             {"راجع الحزمة الأصلية وحالة المضيف ثم أعد المحاولة. لا تبدأ تثبيتًا جديدًا فوق المعاملة القائمة.", "Review the original package and host state, then retry. Do not begin a fresh install over a pending transaction."},
	"updateResultDetails":             {"حالة التحديث والنسخة الاحتياطية", "Update and checkpoint status"},
	"updateResultVersion":             {"الإصدار الحالي:", "Current release:"},
	"updateRemainingLabel":            {"الخطوات المتبقية:", "Remaining steps:"},
	"updateLocalReview":               {"مراجعة محلية مطلوبة", "Local review required"},
	"updateReasonSpace":               {"لا توجد مساحة حرة كافية لنقطة الاسترجاع المحمية. حرر مساحة ثم أعد المحاولة.", "There is not enough free space for the protected checkpoint. Free space, then retry."},
	"updateReasonService":             {"تعذر التحقق من خدمات العيادة أو إعادة حالة تشغيلها. راجع إعدادات الخدمات ثم أعد المحاولة.", "Clinic services could not be verified or returned to their saved state. Review the services, then retry."},
	"updateReasonReadiness":           {"لم يجتز إصدار العيادة فحص الجاهزية الآمن. راجع الخدمة والاتصال المحلي قبل إعادة المحاولة.", "The clinic release did not pass secure readiness checks. Review the service and local connection before retrying."},
	"updateReasonAuthority":           {"تغيرت هوية الملفات أو صلاحياتها، أو تعذر التحقق من سجل التحديث. يلزم فحص محلي قبل المتابعة.", "File identity, authority, or the update record could not be verified. Local review is required before continuing."},
	"updateReasonCheckpoint":          {"تعذر إنشاء نقطة الاسترجاع المشفرة أو التحقق منها. راجع مجلد النسخ الاحتياطي والمساحة المتاحة.", "The encrypted checkpoint could not be created or verified. Review the backup directory and available space."},
	"updateReasonKeys":                {"تعذر التحقق من مفاتيح العيادة أو حزمة الاسترجاع. يلزم فحص محلي قبل المتابعة.", "Clinic keys or the recovery package could not be verified. Local review is required before continuing."},
	"updateReasonCanceled":            {"أُلغيت العملية. راجع الخطوات المتبقية قبل الاستكمال.", "The operation was canceled. Review the remaining steps before resuming."},
	"updateReasonTimeout":             {"انتهت مهلة العملية. راجع الخدمة والخطوات المتبقية قبل الاستكمال.", "The operation timed out. Review the service and remaining steps before resuming."},
	"updateReasonReview":              {"تعذر إتمام العملية. راجع سجل التحديث المحلي والخطوات المتبقية قبل إعادة المحاولة.", "The operation could not finish. Review the local update record and remaining steps before retrying."},
	"networkTitle":                    {"إعداد شبكة مضيف العيادة", "Clinic host network"},
	"networkHeading":                  {"عنوان ثابت لشبكة العيادة", "Stable clinic network address"},
	"networkDetails":                  {"اختر شبكة العيادة وراجع عنوان المضيف قبل التثبيت.", "Choose the clinic network and review its host address."},
	"networkApply":                    {"اعتماد الإعدادات", "Use settings"},
	"networkCancel":                   {"إلغاء", "Cancel"},
	"networkAdapter":                  {"كارت شبكة العيادة", "Clinic network adapter"},
	"networkIP":                       {"عنوان IP للمضيف", "Host IPv4 address"},
	"networkMask":                     {"قناع الشبكة / البادئة", "Subnet mask or /prefix"},
	"networkGateway":                  {"البوابة الافتراضية (اختياري)", "Gateway (optional)"},
	"networkDNS":                      {"DNS (اختياري، افصل العناوين بفاصلة)", "DNS (optional, comma separated)"},
	"networkPrivate":                  {"أثق بشبكة العيادة وأسمح بتحويلها إلى «خاصة»", "I trust this clinic network and allow changing it to Private"},
	"networkPrivateAlready":           {"هذه الشبكة خاصة بالفعل؛ ستبقى كما هي.", "This network is already Private; it will stay Private."},
	"networkDomainAlready":            {"هذه شبكة مُدارة؛ ستبقى كما هي.", "This is a managed Domain network; it will stay unchanged."},
	"networkPublicConsentRequired":    {"يصنّف Windows هذه الشبكة بأنها عامة. فعّل خيار تحويلها إلى شبكة خاصة إذا كنت تثق بشبكة العيادة، أو اختر شبكة خاصة/مُدارة.", "Windows classifies this network as Public. If this is your trusted clinic network, allow changing it to Private, or choose a Private/Domain network."},
	"networkProfilePublic":            {"شبكة عامة", "Public network"},
	"networkProfilePrivate":           {"شبكة خاصة", "Private network"},
	"networkProfileDomain":            {"شبكة مُدارة", "Managed Domain network"},
	"networkProfileUnknown":           {"نوع الشبكة غير معروف", "Unknown network profile"},
	"networkCurrentSummary":           {"%s · العنوان الحالي:", "%s · Current IPv4:"},
	"networkHint":                     {"سويتش معزول: يمكنك ترك البوابة وDNS فارغين.\r\nلكل جهاز IP مختلف؛ أبقِ عنوان المضيف خارج نطاق DHCP إن وُجد.", "An isolated switch can leave gateway and DNS empty.\r\nUse a unique IP per device; exclude the host IP from DHCP, if present."},
	"uninstallHostRequired":           {"لم يُعثر على تثبيت استضافة موثوق للعيادة على هذا الجهاز. هذا الأمر مخصص لجهاز استضافة العيادة، سواء كان التشغيل محليًا أو عبر شبكة العيادة. لا تتوفر إزالة من أجهزة استخدام المتصفح فقط.", "No authenticated clinic host installation was found on this computer. Uninstall is available on the clinic host, for local-only or LAN operation. Browser-only devices are outside this removal scope."},
	"uninstallReceiptRole":            {"سجل محاولة إزالة سابق: لم يُتحقق إلا من مجلد المحاولة الخاص الفارغ.", "Previous removal receipt: only the empty private retry folder is verified."},
	"uninstallReceiptNotice":          {"سيُحذف المجلد الفارغ المعروض فقط. لا يمكن التحقق من اكتمال إزالة التثبيت الأصلي أو سجلاته؛ تُعرض تلك الحالة كعنصر متبقٍ يتطلب مراجعة محلية.", "Only the displayed empty folder will be deleted. The original installation removal cannot be verified; that state remains a local review task."},
	"uninstallReceiptHeading":         {"تأكيد تنظيف مجلد المحاولة", "Confirm empty retry folder cleanup"},
	"uninstallReceiptAction":          {"حذف مجلد المحاولة الفارغ", "Delete empty retry folder"},
	"uninstall":                       {"إزالة التثبيت", "Uninstall"},
	"uninstallTitle":                  {"إزالة PraxisRX من هذا الجهاز", "Remove PraxisRX from this computer"},
	"uninstallModeHeading":            {"إزالة التثبيت", "Uninstall PraxisRX"},
	"uninstallModeDetails":            {"اختر ما تريد إزالته من هذا الجهاز.", "Choose what to remove from this computer."},
	"uninstallRetainTitle":            {"الاحتفاظ بالبيانات", "Keep clinic data"},
	"uninstallRetainDescription":      {"تُزال الخدمات فقط؛ تبقى جميع الملفات والشهادات والمفاتيح والبيانات والنسخ\u00a0الاحتياطية.", "Remove services only. Keep data, files, certificates, keys and backups."},
	"uninstallRemoveTitle":            {"إزالة كاملة", "Full removal"},
	"uninstallRemoveDescription":      {"حذف التثبيت والبيانات المحلية بعد مراجعة المسارات وتأكيد منفصل.", "Remove the local installation and data after reviewing paths and a separate confirmation."},
	"uninstallHostContextLocal":       {"استضافة العيادة · هذا الجهاز فقط", "Clinic host · Local only"},
	"uninstallHostContextLAN":         {"استضافة العيادة · أجهزة الشبكة", "Clinic host · LAN operation"},
	"uninstallNext":                   {"مراجعة تفاصيل الإزالة", "Review removal details"},
	"uninstallCancel":                 {"إلغاء", "Cancel"},
	"uninstallHostRole":               {"هذا الجهاز يستضيف خدمة العيادة.", "This computer hosts the clinic service."},
	"uninstallConfirmHeading":         {"راجع الإزالة المحلية", "Review local removal"},
	"uninstallFullHeading":            {"تأكيد حذف العناصر المحلية", "Confirm local deletion"},
	"uninstallConfirmDetails":         {"هذا التأكيد يخص هذا الجهاز فقط", "This confirmation covers this computer only"},
	"uninstallServicesAction":         {"إزالة الخدمات فقط", "Remove services only"},
	"uninstallFullAction":             {"حذف العناصر المحلية المحددة", "Delete inspected local items"},
	"uninstallServiceLabel":           {"الخدمات التي ستُزال", "Services to remove"},
	"uninstallDeleteLabel":            {"المسارات الفعلية التي ستُحذف", "Actual paths to delete"},
	"uninstallRetainedLabel":          {"العناصر المحتفظ بها", "Retained items"},
	"uninstallArtifactsLabel":         {"الشهادة وعناصر الشبكة المحلية", "Certificate and local network artifacts"},
	"uninstallNone":                   {"لا يوجد", "None"},
	"uninstallFullNotice":             {"سيُحذف التثبيت المحلي والسجلات والمفاتيح والنسخ الاحتياطية في المسارات المعروضة. لن تُعدّل الأجهزة الأخرى أو الأرشيفات الخارجية. اضغط الإجراء الصريح فقط إذا أردت الحذف.", "The displayed local installation, records, keys and backups will be deleted. Other computers and external archives are unaffected. Use the explicit action only if you intend deletion."},
	"uninstallServicesNotice":         {"تُزال تسجيلات الخدمات فقط. تبقى جميع الملفات والبيانات وإعدادات الشبكة والثقة والاختصارات.", "Only service registrations are removed. All files, data, network settings, trust and shortcuts stay."},
	"uninstallProgressHeading":        {"جارٍ تنفيذ الإزالة المحلية", "Removing local items"},
	"uninstallProgressDetails":        {"انتظر نتيجة الإزالة", "Wait for the removal result"},
	"uninstallProgressNotice":         {"تجري الإزالة على هذا الجهاز. انتظر اكتمال العملية لعرض العناصر المنجزة والمتبقية.", "Removal is running on this computer. Wait for the completed and remaining items."},
	"uninstallCompleteHeading":        {"اكتملت الإزالة المحددة", "Selected removal completed"},
	"uninstallPartialHeading":         {"توجد عناصر متبقية", "Some items remain"},
	"uninstallFailureHeading":         {"توقفت الإزالة", "Removal stopped"},
	"uninstallResultDetails":          {"نتيجة هذا الجهاز", "Result for this computer"},
	"uninstallCompletedLabel":         {"العناصر المنجزة", "Completed items"},
	"uninstallRemainingLabel":         {"العناصر المتبقية أو اليدوية", "Remaining or manual items"},
	"uninstallErrorLabel":             {"سبب التوقف", "Reason removal stopped"},
	"uninstallInventoryNew":           {"عُثر على عنصر غير مسجل في محاولة إلغاء التثبيت السابقة:", "An object not recorded in the previous uninstall attempt was found:"},
	"uninstallInventoryReplaced":      {"تغيّرت هوية عنصر محفوظ منذ محاولة إلغاء التثبيت السابقة:", "A recorded object's identity changed since the previous uninstall attempt:"},
	"uninstallInventoryReintroduced":  {"ظهر مجددًا عنصر مسجل على أنه حُذف في محاولة سابقة:", "An object recorded as deleted in a previous attempt reappeared:"},
	"uninstallInventoryMissing":       {"اختفى عنصر دون وجود خطوة حذف مسجلة له:", "An object disappeared without a recorded deletion step:"},
	"uninstallInventoryDuplicate":     {"يحتوي سجل إلغاء التثبيت على عنصر مسجل أكثر من مرة:", "The uninstall receipt records an object more than once:"},
	"uninstallInventoryReview":        {"توقفت المتابعة لحماية الملفات. احتُفظ بسجل إلغاء التثبيت للمراجعة.\r\nالتفاصيل الأصلية للتشخيص:", "Removal stopped to protect the files. The uninstall receipt was retained for review.\r\nOriginal diagnostic details:"},
	"uninstallServiceDeletionPending": {"لم يُتحقق بعد من اكتمال حذف خدمة Windows. لم تبدأ هذه المحاولة حذف الملفات.\r\n\r\nإذا كانت نافذة «الخدمات» في Windows مفتوحة، فأغلقها ثم أعد المحاولة. إذا استمر الانتظار، فأعد تشغيل Windows ثم حاول مرة أخرى.\r\n\r\nالتفاصيل الأصلية للتشخيص:", "Windows service deletion has not yet been verified as complete. This attempt has not started deleting files.\r\n\r\nIf the Windows Services console is open, close it and retry. If waiting persists, restart Windows and try again.\r\n\r\nOriginal diagnostic details:"},
	"brand":                           {"PraxisRX", "PraxisRX"},
	"brandBase":                       {"Praxis", "Praxis"},
	"brandAccent":                     {"RX", "RX"},
	"slogan":                          {"رعاية منظّمة، وسجل آمن.", "Organized care, a secure record."},
	"windowTitle":                     {"PraxisRX — إعداد العيادة", "PraxisRX — Clinic setup"},
	"setupTitle":                      {"إعداد العيادة", "Clinic setup"},
	"setupIntro":                      {"اختر طريقة التشغيل ومجلدي البيانات والنسخ الاحتياطية.", "Choose how the clinic runs, and where data and backups are stored."},
	"modeTitle":                       {"طريقة التشغيل", "Run the clinic"},
	"localMode":                       {"هذا الجهاز فقط", "This computer only"},
	"lanMode":                         {"أجهزة شبكة العيادة أيضًا", "Other clinic devices too"},
	"lanConvertAction":                {"التحويل إلى أجهزة الشبكة", "Switch to Network Mode"},
	"lanConverting":                   {"جارٍ التحويل…", "Switching…"},
	"lanConvertReady":                 {"اخترت تشغيل العيادة لأجهزة الشبكة أيضًا. اضغط «التحويل إلى أجهزة الشبكة» لمراجعة التغييرات وتأكيدها. تبقى البيانات والحسابات والنسخ الاحتياطية وعبارة الاسترداد كما هي، ويمكنك العودة إلى «هذا الجهاز فقط» قبل التأكيد.", "You chose to serve other clinic devices too. Select Switch to Network Mode to review and confirm the changes. Data, accounts, backups and the recovery phrase stay as they are, and you can return to This computer only before confirming."},
	"lanConvertConfirmHeading":        {"تحويل العيادة إلى أجهزة الشبكة", "Switch the Clinic to Network Mode"},
	"lanConvertConfirmDetails":        {"راجع التغييرات قبل التأكيد", "Review Changes Before Confirming"},
	"lanConvertConfirmAction":         {"تأكيد التحويل", "Confirm Switch"},
	"lanConvertCancel":                {"إلغاء", "Cancel"},
	"lanConvertHostAddress":           {"عنوان المضيف الثابت: %s/%d", "Static Host Address: %s/%d"},
	"lanConvertGateway":               {"البوابة", "Gateway"},
	"lanConvertAddress":               {"الرابط", "Address"},
	"lanConvertChanges":               {"سيضبط المثبّت هذا العنوان الثابت على كارت الشبكة المختار، ويجدد شهادة الاتصال الآمن لتشمل اسم الجهاز وعناوين الشبكة تحت جهة الإصدار نفسها، ويسمح بالاتصال على المنفذ 8443 من شبكة العيادة فقط، ثم ينشئ حزمة تجهيز أجهزة العيادة الأخرى.", "Setup will assign this static address to the selected adapter, renew the secure connection certificate to include this computer’s name and network addresses under the same clinic authority, allow port 8443 from the clinic network only, then create the setup package for other clinic devices."},
	"lanConvertRetain":                {"تبقى بيانات المرضى والحسابات والإعدادات والمجلدات والمفاتيح والنسخ الاحتياطية وعبارة الاسترداد كما هي.", "Patient records, accounts, settings, folders, keys, backups and the recovery phrase stay unchanged."},
	"lanConvertDowntime":              {"تتوقف العيادة لحظات أثناء التحويل؛ أتمم العمل الجاري وأغلق نوافذ استخدامها قبل التأكيد. إذا تعذر التحويل يعود النظام إلى «هذا الجهاز فقط» كما كان.", "The clinic pauses briefly during the switch. Finish current work and close clinic windows before confirming. If the switch cannot finish, setup returns to This computer only as before."},
	"lanConvertCompleteHeading":       {"اكتمل التحويل إلى أجهزة الشبكة", "Switched to Network Mode"},
	"lanConvertIncompleteError":       {"يتطلب التحويل إلى أجهزة الشبكة تثبيتًا مكتملًا بوضع «هذا الجهاز فقط». استأنف الإعداد أولًا.", "Switching to network mode requires a complete This computer only installation. Resume setup first."},
	"lanConvertServiceError":          {"خدمة العيادة غير مسجلة على هذا الجهاز. استأنف الإعداد لإعادة تسجيلها، ثم حاول التحويل مجددًا.", "The clinic service is not registered on this computer. Resume setup to register it, then try switching again."},
	"lanConvertPendingError":          {"لم يكتمل تحويل سابق إلى أجهزة الشبكة. اضغط «استئناف / فتح» لإعادة وضع «هذا الجهاز فقط» أولًا.", "A previous switch to network mode did not finish. Select Resume / open to restore This computer only mode first."},
	"lanConvertRevertedError":         {"تعذر التحويل إلى أجهزة الشبكة، وأُعيد وضع «هذا الجهاز فقط» كما كان. بيانات العيادة محفوظة دون تغيير.", "The switch to network mode could not finish, and This computer only mode was restored. Clinic data is unchanged."},
	"lanConvertRevertIncompleteError": {"تعذر التحويل إلى أجهزة الشبكة، وتعذر التراجع عن بعض التغييرات. أعد فتح المثبّت واضغط «استئناف / فتح» لإعادة وضع «هذا الجهاز فقط». بيانات العيادة محفوظة.", "The switch to network mode could not finish, and some changes could not be undone. Reopen setup and select Resume / open to restore This computer only mode. Clinic data is retained."},
	"lanConvertFinalizeError":         {"اكتمل التحويل إلى أجهزة الشبكة، لكن تعذرت الفحوص النهائية. اضغط «استئناف / فتح» لإكمالها وإنشاء حزمة أجهزة العيادة.", "Network mode is enabled, but the final checks could not finish. Select Resume / open to complete them and create the clinic device package."},
	"dataTitle":                       {"بيانات العيادة", "Clinic data"},
	"dataLabel":                       {"مجلد بيانات العيادة", "Clinic data folder"},
	"backupLabel":                     {"مجلد النسخ الاحتياطية المشفرة", "Encrypted backup folder"},
	"recoveryTitle":                   {"الاسترداد ورمز الإعداد", "Recovery & setup"},
	"recoveryHint":                    {"ينشئ المثبّت عبارة الاسترداد تلقائيًا.", "The installer creates your recovery phrase."},
	"phrasePending":                   {"عبارة الاسترداد", "Recovery phrase"},
	"tokenLabel":                      {"رمز الإعداد", "Setup token"},
	"tokenPending":                    {"يظهر بعد اكتمال التثبيت", "Available after setup"},
	"bitlocker":                       {"اشتراط BitLocker (اختياري)", "Require BitLocker (optional)"},
	"browse":                          {"اختيار", "Browse"},
	"copyPhrase":                      {"نسخ العبارة", "Copy phrase"},
	"showPhrase":                      {"إظهار", "Show"},
	"hidePhrase":                      {"إخفاء", "Hide"},
	"install":                         {"بدء التثبيت", "Install"},
	"installing":                      {"جارٍ التثبيت…", "Installing…"},
	"close":                           {"إغلاق", "Close"},
	"retry":                           {"إعادة المحاولة", "Retry"},
	"openClinic":                      {"فتح العيادة", "Open clinic"},
	"copyToken":                       {"نسخ رمز الإعداد", "Copy setup token"},
	"readyStatus":                     {"جاهز للتثبيت. اختر مجلدين منفصلين وفارغين؛ يمكن أن يكونا على القرص نفسه.\r\nتظهر عبارة الاسترداد ورمز الإعداد في الحقلين الخاصين أثناء الإعداد.", "Ready to install. Choose two separate, empty folders; they can be on the same drive.\r\nYour recovery phrase and setup token appear in their private fields during setup."},
	"existingStatus":                  {"عُثر على إعداد سابق. سيُستأنف مع الاحتفاظ بالبيانات والمفاتيح والنسخ الاحتياطية. تظهر عبارة الاسترداد التي حفظها الإعداد في الحقل الخاص؛ عبارة الإعداد اليدوي تبقى لدى المسؤول.", "An existing setup was found. Resume will retain data, keys and backups. The installer’s saved recovery phrase appears in its private field; a manually created phrase remains with the administrator."},
	"resume":                          {"استئناف / فتح", "Resume / open"},
	"autoBadge":                       {"الإعداد التلقائي", "Automatic setup"},
	"busyBadge":                       {"جارٍ التثبيت", "Installing"},
	"completeBadge":                   {"اكتمل التثبيت", "Setup complete"},
	"completionInformation":           {"معلومات التثبيت", "Setup information"},
	"completionTitle":                 {"PraxisRX — اكتمل التثبيت", "PraxisRX — Setup complete"},
	"completionHeading":               {"اكتمل التثبيت بنجاح", "Setup completed successfully"},
	"completionDetails":               {"معلومات التثبيت والخطوات التالية", "Setup information and next steps"},
	"completionDismiss":               {"حسنًا", "OK"},
	"technicalDetails":                {"تفاصيل تقنية", "Technical details"},
	"technicalPrompt":                 {"هل تريد عرض التفاصيل التقنية؟", "Would you like to view technical details?"},
	"technicalHeading":                {"تفاصيل تقنية", "Technical details"},
	"technicalDescription":            {"شهادة الاتصال الآمن", "Secure connection certificate"},
	"languageToggle":                  {"التبديل إلى الإنجليزية", "Switch to Arabic"},
	"themeToggleLight":                {"الوضع الفاتح", "Light mode"},
	"themeToggleDark":                 {"الوضع الداكن", "Dark mode"},
	"errorTitle":                      {"إعداد PraxisRX", "PraxisRX setup"},
	"errorHeading":                    {"تعذر إكمال العملية", "Action could not be completed"},
	"errorDismiss":                    {"حسنًا", "OK"},
	"errorDetails":                    {"تفاصيل الخطأ", "Error details"},
	"shortcutAuthorityError":          {"تعذر التحقق من صلاحيات اختصار العيادة. احتُفظ بالاختصار دون تعديل.", "The clinic shortcut permissions could not be verified. The shortcut was retained unchanged."},
	"shortcutFolderAuthorityError":    {"تعذر التحقق من صلاحيات مجلد اختصارات العيادة. احتُفظ بالاختصارات دون تعديل.", "The clinic shortcut folder permissions could not be verified. The shortcuts were retained unchanged."},
	"shortcutOwnerReason":             {"المالك غير موثوق: ", "The owner is not trusted: "},
	"shortcutRightsReason":            {"صلاحيات تعديل غير موثوقة: ", "Untrusted modification permissions: "},
	"shortcutIdentityLabel":           {"هوية مشغّل التثبيت: ", "Setup SID: "},
	"folderNotOwnedError":             {"المجلد يحتوي على ملفات لا تخص هذا المثبّت. اختر مجلدًا فارغًا جديدًا، أو المجلد الصحيح للتثبيت السابق.", "The folder contains files that do not belong to this installer. Choose a new empty folder, or the correct folder from an existing installation."},
	"differentReleaseError":           {"ملفات هذا المثبّت تختلف عن ملفات التثبيت الموجود. احتُفظ ببيانات العيادة والمفاتيح وملفات الاسترداد الموجودة دون تغيير.", "This installer's files differ from the existing installation. Existing clinic data, keys and recovery files were retained unchanged."},
	"journalAuthorityError":           {"تعذر التحقق من أن سجل الإعداد يخص هذا التثبيت. احتُفظ بالبيانات الموجودة دون تغيير.", "The setup journal could not be verified as belonging to this installation. Existing data was retained unchanged."},
	"existingSetupMismatchError":      {"التثبيت الموجود يستخدم مجلدات أو إعدادات شبكة مختلفة. احتُفظ ببيانات العيادة دون تغيير.", "The existing installation uses different folders or network settings. Clinic data was retained unchanged."},
	"installedFilesMismatchError":     {"ملفات الخادم المثبّت لا تطابق الإصدار المسجل في سجل الإعداد. احتُفظ ببيانات العيادة دون تغيير.", "The installed server files do not match the release recorded in the setup journal. Clinic data was retained unchanged."},
	"runtimeJournalMismatchError":     {"إعدادات التشغيل الموجودة لا تطابق سجل الإعداد الخاص بهذا التثبيت. احتُفظ بالبيانات دون تغيير.", "The existing runtime configuration does not match this installation's setup journal. Existing data was retained unchanged."},
	"setupAlreadyRunningError":        {"هناك إعداد آخر لـPraxisRX يعمل بالفعل. انتظر انتهاءه ثم أعد المحاولة.", "Another PraxisRX setup is already running. Wait for it to finish, then try again."},
	"clinicSubfolderRequiredError":    {"اختر مجلدًا خاصًا بالعيادة باستخدام مسار كامل، ولا تختَر القرص بالكامل.", "Choose a clinic subfolder using its full path, not a drive root."},
	"authorityFolderOverlapError":     {"يجب أن يكون مجلدا البيانات والنسخ الاحتياطية خارج مجلدات البرنامج والإعدادات والحالة المحمية والاسترداد.", "Data and backup folders must be outside the program, configuration, protected state and recovery folders."},
	"dataBackupOverlapError":          {"اختر مجلدين منفصلين للبيانات والنسخ الاحتياطية؛ لا يكون أحدهما داخل الآخر.", "Choose separate data and backup folders; neither folder may be inside the other."},
	"recoveryPhraseOpenError":         {"تعذر فتح عبارة الاسترداد المحمية المحفوظة لهذا التثبيت. احتُفظ بملفات الاسترداد دون تغيير.", "The protected recovery phrase saved for this installation could not be opened. Recovery files were retained unchanged."},
	"recoveryPhraseMismatchError":     {"عبارة الاسترداد المحفوظة لا تطابق هذا التثبيت. احتُفظ بملفات الاسترداد دون تغيير.", "The saved recovery phrase does not match this installation. Recovery files were retained unchanged."},
	"elevationError":                  {"يلزم السماح بصلاحية مسؤول لإتمام التثبيت.", "Allow administrator access to complete setup."},
	"noPayloadError":                  {"هذا ملف إعداد للتطوير دون إصدار مضمن. استخدم ملف Setup الكامل للتثبيت، أو --plan لمعاينة الخطة.", "This development installer has no bundled release. Use the packaged Setup installer, or --plan to preview the installation plan."},
	"existingReadError":               {"تعذر قراءة التثبيت السابق. احتُفظ بالبيانات دون تعديل.", "The previous installation could not be read. Its data was retained without changes."},
	"startupAuthorityError":           {"تعذّر التحقق من صلاحيات مجلدات التثبيت السابق", "The previous installation folder permissions could not be verified"},
	"startupAuthorityAccess":          {"تمنح صلاحيات المجلد وصولًا لحساب خارج الجهات المسموح بها: خدمة العيادة وحساب النظام ومجموعة المسؤولين.", "The folder grants access outside the clinic service, SYSTEM and the Administrators group."},
	"startupAuthorityOwner":           {"يجب أن يملك المجلد حساب النظام أو مجموعة المسؤولين.", "The folder must be owned by SYSTEM or the Administrators group."},
	"startupAuthorityProtected":       {"يجب حماية قائمة صلاحيات المجلد من الصلاحيات الموروثة.", "The folder's access list must be protected from inherited permissions."},
	"startupAuthorityPrivate":         {"يجب أن يحتوي المجلد على قائمة صلاحيات خاصة قابلة للتحقق.", "The folder must have a verifiable private access list."},
	"repairOfferHeading":              {"صلاحيات التثبيت", "Installation permissions"},
	"repairOfferDetails":              {"خيار إصلاح الصلاحيات", "Permission repair option"},
	"repairAction":                    {"إصلاح صلاحيات التثبيت", "Repair installation permissions"},
	"repairCancel":                    {"إلغاء", "Cancel"},
	"repairOfferNotice":               {"يتحقق الإصلاح من التثبيت الموجود وإعداداته الحالية، ثم يزيل صلاحيات الوصول الشخصية الإضافية فقط. يُطلب تأكيد الإعدادات قبل التنفيذ.", "Repair checks the existing installation and its current settings, then removes only extra personal access. You must confirm the settings before it runs."},
	"repairConfirmHeading":            {"تأكيد الإصلاح", "Confirm repair"},
	"repairConfirmDetails":            {"راجع إعدادات التثبيت الموجود", "Review the current installation"},
	"repairConfirmAction":             {"تأكيد الإصلاح", "Confirm repair"},
	"repairConfirmNotice":             {"ستُزال صلاحيات الوصول الشخصية الإضافية من المسارات المحددة فقط. ستبقى مواقع المجلدات ومحتويات الملفات وإعدادات التشغيل دون تغيير.", "Only extra personal access on the listed paths will be removed. Folder locations, file contents and runtime settings remain unchanged."},
	"repairAffectedPaths":             {"مسارات إصلاح الصلاحيات:", "Permission repair paths:"},
	"repairWindowsAccount":            {"حساب Windows صاحب الإذن الإضافي:", "Windows account with extra access:"},
	"repairAffectedCount":             {"عدد المسارات المتأثرة المتحقق منها: %d", "Verified affected paths: %d"},
	"repairPartialStopped":            {"توقف إصلاح الصلاحيات بعد تقييد %d من المسارات. احتُفظ بالقيود المطبقة؛ أعد التحقق قبل المحاولة مجددًا: ", "Permission repair stopped after restricting %d paths. Applied restrictions were retained; inspect again before retrying: "},
	"repairPartialRetained":           {"توقف إصلاح الصلاحيات بعد تقييد %d من المسارات. احتُفظ بالقيود المطبقة: ", "Permission repair stopped after restricting %d paths. Applied restrictions were retained: "},
	"repairPartialVerification":       {"قُيدت صلاحيات %d من المسارات، لكن التحقق النهائي فشل. احتُفظ بالقيود المطبقة: ", "Permissions on %d paths were restricted, but final verification failed. Applied restrictions were retained: "},
	"repairPersonalGrantError":        {"يرفض إصلاح الصلاحيات إذن الوصول الشخصي: ", "Permission repair refuses the personal access grant: "},
	"repairConfirmationBoundary":      {"الموافقة تعني اعتماد الإعدادات المعروضة الآن؛ لا تثبت أن الملفات لم تتغير سابقًا.", "This confirms the settings shown now; it does not establish that these files were unchanged previously."},
	"repairDialogFailedError":         {"تعذر عرض تأكيد إصلاح الصلاحيات. لم يُنفذ الإصلاح.", "The permission repair confirmation could not be displayed. Repair was not performed."},
	"repairFailedError":               {"لم يكتمل إصلاح صلاحيات التثبيت. لم يُفتح معالج التثبيت.", "Installation permission repair did not complete. The setup wizard was not opened."},
	"repairMaintenanceNotice":         {"إذا كانت خدمات العيادة تعمل، فسيوقفها المثبّت مؤقتًا أثناء الإصلاح، ثم يعيد تشغيل الخدمات التي كانت تعمل قبل الإصلاح فقط. أغلق نوافذ استخدام العيادة قبل التأكيد.", "If clinic services are running, setup will stop them temporarily during repair, then restart only the services that were running beforehand. Close clinic windows before confirming."},
	"repairProgressHeading":           {"إصلاح الصلاحيات", "Repairing permissions"},
	"repairProgressDetails":           {"يرجى الانتظار حتى اكتمال الإصلاح", "Please wait until repair finishes"},
	"repairProgressNotice":            {"جارٍ إصلاح الصلاحيات والتحقق منها، ثم إعادة تشغيل خدمات العيادة التي كانت تعمل قبل الإصلاح. قد يستغرق ذلك بعض الوقت. اترك هذه النافذة مفتوحة حتى تنتهي العملية.", "Repairing and verifying permissions, then restarting the clinic services that were running beforehand. This may take some time. Leave this window open until the operation finishes."},
	"repairInspectionFailedReason":    {"تعذر إتاحة إصلاح آمن للصلاحيات. السبب: ", "Safe permission repair could not be offered. Reason: "},
	"repairTokenUserQueryError":       {"تعذر قراءة هوية المسؤول من رمز الوصول: ", "Permission repair administrator token user query failed: "},
	"repairTokenGroupIdentityError":   {"تعذر التحقق من هوية مجموعة المسؤولين: ", "Permission repair administrator group identity query failed: "},
	"repairTokenGroupsQueryError":     {"تعذر قراءة عضوية مجموعات المسؤول من رمز الوصول: ", "Permission repair administrator token groups query failed: "},
	"repairTokenStatisticsQueryError": {"تعذر قراءة بيانات رمز وصول المسؤول ", "Permission repair administrator token statistics query failed "},
	"repairMaintenancePauseError":     {"تعذر إيقاف التشغيل التلقائي مؤقتًا لإصلاح الصلاحيات: ", "Permission repair could not temporarily pause automatic starts: "},
	"repairMaintenanceStopError":      {"تعذر إيقاف الخدمة مؤقتًا لإصلاح الصلاحيات: ", "Permission repair could not temporarily stop the service: "},
	"repairMaintenanceRestartError":   {"تعذر استعادة تشغيل الخدمة بعد إصلاح الصلاحيات: ", "Permission repair could not restore the service after maintenance: "},
	"repairRestoredVerificationError": {"تعذر التحقق من الصلاحيات بعد إصلاحها: ", "Permission repair could not verify the restored permissions: "},
	"repairReadBackError":             {"تعذر التحقق من التثبيت الموجود بعد إصلاح الصلاحيات. لم يُفتح معالج التثبيت.", "The existing installation could not be verified after permission repair. The setup wizard was not opened."},
	"copyError":                       {"تعذر نسخ القيمة الخاصة المحددة.", "The selected private value could not be copied."},
	"openError":                       {"تعذر فتح المتصفح. افتح العنوان الظاهر يدويًا.", "The browser could not be opened. Open the displayed address manually."},
	"installWait":                     {"انتظر انتهاء خطوة الإعداد الحالية لحماية التثبيت الجزئي.", "Wait for the current setup step to finish so the partial installation remains safe."},
	"folderTitle":                     {"اختر مجلدًا فارغًا خاصًا بالعيادة", "Choose an empty folder for this clinic"},
	"failedPrefix":                    {"لم يكتمل الإعداد. احتُفظ بأي بيانات ومفاتيح وحزمة استرداد تم إنشاؤها. يمكنك إعادة المحاولة.", "Setup did not finish. Any data, keys and recovery package already created were retained. You can retry."},
	"savePhraseNotice":                {"عبارة الاسترداد متاحة في الحقل الخاص؛ انسخها واحفظها بعيدًا عن حزمة الاسترداد.", "Your recovery phrase is available in its private field. Copy it and store it separately from the recovery package."},
	"browserError":                    {"اكتمل التثبيت؛ تعذر فتح المتصفح تلقائيًا. افتح العنوان الظاهر يدويًا.", "Setup completed, but the browser could not be opened automatically. Open the displayed address manually."},
	"previewRunning":                  {"جارٍ تجهيز التخزين المحمي والتحقق من ملفات الإصدار…\r\nقد يستغرق الإعداد بضع دقائق. احتفظ بهذه النافذة مفتوحة.", "Preparing protected storage and checking the release files…\r\nSetup may take a few minutes. Keep this window open."},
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
	{"استعادة بيانات العيادة والتحقق من النسخة المشفرة", "Restore clinic data and verify the encrypted backup"},
	{"تجهيز مجلدات التثبيت الخاصة", "Preparing private installation folders"},
	{"التحقق من ملفات الإصدار ونسخها", "Verifying and copying the release files"},
	{"إنشاء اتصال HTTPS خاص بالعيادة", "Creating the clinic’s secure HTTPS connection"},
	{"إنشاء حزمة الاسترداد وأول نسخة احتياطية مشفرة", "Creating the recovery package and first encrypted backup"},
	{"تثبيت خدمة العيادة للتشغيل التلقائي", "Installing the clinic service for automatic startup"},
	{"تثبيت شهادة العيادة العامة على هذا الجهاز", "Trusting the clinic’s public certificate on this computer"},
	{"تعريف اسم PraxisRX على هذا الكمبيوتر", "Registering the PraxisRX name on this computer"},
	{"تحديث عنوان هذا الجهاز إلى PraxisRX مع الاحتفاظ ببيانات العيادة", "Updating this computer’s address to PraxisRX while retaining clinic data"},
	{"تثبيت عنوان الشبكة المختارة والتحقق منه", "Applying and verifying the selected network address"},
	{"السماح لأجهزة الشبكة المحلية الخاصة بالاتصال", "Allowing connections from devices on the private clinic network"},
	{"بدء الخدمة والتحقق من الاتصال الآمن", "Starting the service and checking the secure connection"},
	{"تجهيز حزمة أجهزة العيادة الأخرى", "Preparing the package for other clinic devices"},
	{"بدء تحويل العيادة إلى وضع أجهزة الشبكة مع الاحتفاظ بالبيانات", "Starting the switch to network mode while retaining clinic data"},
	{"إيقاف خدمة العيادة مؤقتًا للتحويل", "Pausing the clinic service for the switch"},
	{"تجديد شهادة الاتصال الآمن لعناوين شبكة العيادة", "Renewing the secure connection certificate for clinic network addresses"},
	{"تحديث إعدادات التشغيل لأجهزة شبكة العيادة", "Updating runtime settings for clinic network devices"},
	{"إعادة وضع «هذا الجهاز فقط» بعد تعذر التحويل", "Restoring This computer only mode after the switch could not finish"},
	{"إعادة وضع «هذا الجهاز فقط» بعد تحويل لم يكتمل", "Restoring This computer only mode after an unfinished switch"},
	{"اكتمل التثبيت. احتفظ بحزمة الاسترداد والعبارة السرية في مكانين منفصلين", "Setup completed. Store the recovery package and secret phrase in separate places"},
}

func localizedStatus(lang, text string) string {
	if localized, known := localizedStartupFailure(lang, text); known {
		return localized
	}
	if localized, known := localizedKnownRepairDiagnostic(lang, text); known {
		return localized
	}
	if localized, known := localizedLANConversionOutcome(lang, text); known {
		return localized
	}
	// Match only complete known installer diagnostics. Native details containing
	// these words remain intact; localized forms support later language switches.
	for _, diagnostic := range []struct{ raw, key string }{
		{setup.ErrRestoreInput.Error(), "restoreInputError"},
		{setup.ErrRestoreArchive.Error(), "restoreArchiveError"},
		{setup.ErrRestoreIdentity.Error(), "restoreIdentityError"},
		{setup.ErrRestorePending.Error(), "restorePendingError"},
		{setup.ErrLANConversionIncomplete.Error(), "lanConvertIncompleteError"},
		{setup.ErrLANConversionService.Error(), "lanConvertServiceError"},
		{setup.ErrLANConversionPending.Error(), "lanConvertPendingError"},
		{"a different release is already staged; use the protected backup-and-upgrade workflow", "differentReleaseError"},
		{"existing installer journal cannot be authenticated as an owned installation", "journalAuthorityError"},
		{"existing setup uses different folders or network settings; existing clinical data is retained", "existingSetupMismatchError"},
		{"installed release bytes differ from their installer journal", "installedFilesMismatchError"},
		{"runtime configuration differs from the owned installer journal", "runtimeJournalMismatchError"},
		{"another PraxisRX setup is already running", "setupAlreadyRunningError"},
		{"choose an absolute clinic subfolder, not a drive root", "clinicSubfolderRequiredError"},
		{"data and backup folders must be outside installer authority folders", "authorityFolderOverlapError"},
		{"data and backup folders must be separate and cannot contain each other", "dataBackupOverlapError"},
		{"retained generated recovery phrase could not be opened", "recoveryPhraseOpenError"},
		{"retained generated recovery phrase does not match this installation", "recoveryPhraseMismatchError"},
	} {
		entry := installerTexts[diagnostic.key]
		if text == diagnostic.raw || text == entry.ar || text == entry.en {
			return uiText(lang, diagnostic.key)
		}
	}
	// Recognize only the known folder-ownership diagnostic at its beginning.
	// Keep the original path intact on a separate line and leave other errors
	// untouched. Recognize our own formatted text for repeated presentation or
	// a later language switch without duplicating the instructions.
	path, folderDiagnostic := strings.CutPrefix(text, "folder already contains files and is not owned by this installer: ")
	if !folderDiagnostic {
		entry := installerTexts["folderNotOwnedError"]
		for _, prefix := range []string{entry.ar + "\r\n", entry.en + "\r\n"} {
			if originalPath, matches := strings.CutPrefix(text, prefix); matches {
				path, folderDiagnostic = originalPath, true
				break
			}
		}
	}
	if folderDiagnostic {
		return uiText(lang, "folderNotOwnedError") + "\r\n" + path
	}
	for _, diagnostic := range []struct{ raw, key string }{
		{"clinic shortcut does not have trusted administrator ownership", "shortcutAuthorityError"},
		{"clinic shortcut folder does not have trusted administrator ownership", "shortcutFolderAuthorityError"},
	} {
		entry := installerTexts[diagnostic.key]
		if text == diagnostic.raw || text == entry.ar || text == entry.en {
			return uiText(lang, diagnostic.key)
		}
		for _, prefix := range []string{diagnostic.raw + ":\r\n", entry.ar + "\r\n", entry.en + "\r\n"} {
			if details, found := strings.CutPrefix(text, prefix); found {
				return uiText(lang, diagnostic.key) + "\r\n" + localizedShortcutDetails(lang, details)
			}
		}
	}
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

// A switch outcome joins its fixed heading with the original cause. Translate
// the heading and each complete known cause line; unknown native evidence
// keeps its exact text for diagnosis.
func localizedLANConversionOutcome(lang, text string) (string, bool) {
	for _, outcome := range []struct {
		err error
		key string
	}{
		{setup.ErrLANConversionReverted, "lanConvertRevertedError"},
		{setup.ErrLANConversionRevertIncomplete, "lanConvertRevertIncompleteError"},
		{setup.ErrLANConversionFinalize, "lanConvertFinalizeError"},
	} {
		entry := installerTexts[outcome.key]
		for _, heading := range []string{outcome.err.Error(), entry.ar, entry.en} {
			if text == heading {
				return uiText(lang, outcome.key), true
			}
			for _, separator := range []string{"\r\n", "\n"} {
				cause, found := strings.CutPrefix(text, heading+separator)
				if !found {
					continue
				}
				lines := strings.Split(strings.ReplaceAll(cause, "\r\n", "\n"), "\n")
				for i, line := range lines {
					lines[i] = localizedStatus(lang, line)
				}
				return uiText(lang, outcome.key) + "\r\n" + strings.Join(lines, "\r\n"), true
			}
		}
	}
	return "", false
}

// Startup may fail before a wizard owns the dialog. Recognize only a complete
// known heading or its anchored existing-installation wrapper; keep an unknown
// native cause intact so diagnosis is never replaced by a generic message.
func localizedStartupFailure(lang, text string) (string, bool) {
	for _, key := range []string{"elevationError", "noPayloadError", "existingReadError", "repairDialogFailedError", "repairFailedError", "repairReadBackError"} {
		entry := installerTexts[key]
		for _, heading := range []string{entry.ar, entry.en} {
			if text == heading {
				return uiText(lang, key), true
			}
			if key == "elevationError" || key == "noPayloadError" {
				continue
			}
			for _, separator := range []string{"\r\n", "\n"} {
				if cause, found := strings.CutPrefix(text, heading+separator); found {
					return uiText(lang, key) + "\r\n" + localizedStartupAuthorityCause(lang, cause), true
				}
			}
		}
	}
	return "", false
}

// Translate the exact known authority reason and any complete known repair
// lines after it. Unknown path/SID/mask/flag/native evidence retains its bytes.
func localizedStartupAuthorityCause(lang, cause string) string {
	first, _, _ := strings.Cut(cause, "\n")
	first = strings.TrimSuffix(first, "\r")
	suffix := cause[len(first):]
	heading := installerTexts["startupAuthorityError"]
	for _, prefix := range []string{"existing installer authority is not privately administrator-owned", heading.ar, heading.en, ""} {
		reason, found := first, true
		if prefix != "" {
			reason, found = strings.CutPrefix(first, prefix+": ")
		}
		if !found {
			continue
		}
		for _, diagnostic := range []struct{ raw, key string }{
			{"production directory grants access outside clinic service and administrators", "startupAuthorityAccess"},
			{"production directory requires administrator ownership", "startupAuthorityOwner"},
			{"production directory requires a protected DACL", "startupAuthorityProtected"},
			{"production directory requires a private DACL", "startupAuthorityPrivate"},
		} {
			entry := installerTexts[diagnostic.key]
			if reason == diagnostic.raw || reason == entry.ar || reason == entry.en {
				return uiText(lang, "startupAuthorityError") + ": " + uiText(lang, diagnostic.key) + localizedRepairDiagnosticLines(lang, suffix)
			}
		}
	}
	if translated, known := localizedKnownRepairDiagnostic(lang, first); known {
		return translated + localizedRepairDiagnosticLines(lang, suffix)
	}
	return localizedRepairDiagnosticLines(lang, cause)
}

// Joined backend errors keep their original line separators and unknown
// technical evidence; only complete known diagnostic lines are translated.
func localizedRepairDiagnosticLines(language, text string) string {
	lines := strings.SplitAfter(text, "\n")
	for i, line := range lines {
		body := strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r")
		if translated, known := localizedKnownRepairDiagnostic(language, body); known {
			lines[i] = translated + line[len(body):]
		}
	}
	return strings.Join(lines, "")
}

// Complete fixed repair diagnostics only. Unfamiliar native errors retain
// their original text, including paths, SIDs, permission masks and codes.
func localizedKnownRepairDiagnostic(language, text string) (string, bool) {
	if wrapped, known := localizedRepairDiagnosticWrapper(language, text); known {
		return wrapped, true
	}
	if statistics, known := localizedRepairTokenStatistics(language, text); known {
		return statistics, true
	}
	if partial, known := localizedPartialRepairDiagnostic(language, text); known {
		return partial, true
	}
	for _, prefix := range []string{"permission repair refuses personal grant ", installerTexts["repairPersonalGrantError"].ar, installerTexts["repairPersonalGrantError"].en} {
		if evidence, found := strings.CutPrefix(text, prefix); found && repairPersonalGrantEvidence.MatchString(evidence) {
			return uiText(language, "repairPersonalGrantError") + evidence, true
		}
	}
	for _, diagnostic := range []struct{ raw, ar, en string }{
		{"Invalid access to memory location.", "تعذر الوصول إلى موقع في الذاكرة (خطأ Windows 998).", "Invalid access to memory location (Windows error 998)."},
		{"installation permission repair is unavailable", "لا يتوفر إصلاح آمن لصلاحيات هذا التثبيت.", "Safe permission repair is not available for this installation."},
		{"permission repair requires a complete existing installation", "يتطلب إصلاح الصلاحيات تثبيتًا موجودًا مكتملًا.", "Permission repair requires a complete existing installation."},
		{"permission repair retained release is inconsistent", "ملفات الإصدار الموجود لا تتطابق مع سجل التثبيت.", "The retained release files do not match the installation record."},
		{"permission repair retained paths are unrelated", "مسارات التثبيت الموجود لا تخص هذا التثبيت.", "The retained paths do not belong to this installation."},
		{"permission repair runtime does not match the retained journal", "إعدادات التشغيل الحالية لا تطابق سجل التثبيت الموجود.", "The current runtime settings do not match the retained installation journal."},
		{"permission repair retained executable is invalid", "ملف الخادم الموجود غير صالح لهذا التثبيت.", "The retained server executable is invalid for this installation."},
		{"permission repair retained file is invalid", "تعذر التحقق من أحد ملفات التثبيت الموجود.", "A retained installation file could not be verified."},
		{"permission repair proposal is no longer available", "لم يعد اقتراح إصلاح الصلاحيات متاحًا. أعد فتح المثبّت للتحقق من جديد.", "The permission repair proposal is no longer available. Reopen the installer to check again."},
		{"permission repair installation changed during confirmation", "تغيرت ملفات التثبيت أثناء عرض التأكيد. أعد فتح المثبّت للتحقق من الحالة الحالية.", "The installation files changed during confirmation. Reopen the installer to check the current state."},
		{"permission repair service changed during confirmation", "تغيرت خدمة العيادة أثناء عرض التأكيد. أعد فتح المثبّت للتحقق من الحالة الحالية.", "The clinic service changed during confirmation. Reopen the installer to check the current state."},
		{"permission repair personal account changed during confirmation", "تغير حساب Windows صاحب الإذن الإضافي أثناء عرض التأكيد. أعد فتح المثبّت للتحقق من الحالة الحالية.", "The Windows account with extra access changed during confirmation. Reopen the installer to check the current state."},
		{"permission repair requires exactly one individual account recipient", "يتطلب إصلاح الصلاحيات حساب مستخدم فرديًا واحدًا فقط صاحب الإذن الإضافي.", "Permission repair requires exactly one individual account with extra access."},
		{"permission repair recipient is not a verifiable named individual Windows account", "تعذر التحقق من أن صاحب الإذن الإضافي حساب مستخدم Windows فردي معروف الاسم.", "The account with extra access could not be verified as a named individual Windows account."},
		{"permission repair existing service is unrelated", "خدمة العيادة الموجودة لا تخص هذا التثبيت.", "The existing clinic service does not belong to this installation."},
		{"permission repair service authority is untrusted", "تعذر التحقق من صلاحيات خدمة العيادة الموجودة.", "The existing clinic service permissions could not be verified."},
		{"permission repair did not recover an owned existing installation", "لم يُعثر على تثبيت موجود موثوق بعد إصلاح الصلاحيات.", "An owned existing installation was not found after permission repair."},
		{"permission repair authenticated administrator token changed", "تغيرت هوية المسؤول المتحقق منها أثناء إصلاح الصلاحيات.", "The verified administrator identity changed during permission repair."},
		{"permission repair requires an already protected authority root", "يتطلب إصلاح الصلاحيات مجلد تثبيت محميًا بالفعل.", "Permission repair requires an already protected installation folder."},
		{"permission repair requires inherited owner rights isolation", "يتطلب إصلاح الصلاحيات حماية صلاحيات المالك في الملفات والمجلدات التابعة.", "Permission repair requires isolated owner rights on child files and folders."},
		{"permission repair requires an existing private DACL", "يتطلب إصلاح الصلاحيات قائمة صلاحيات خاصة موجودة بالفعل.", "Permission repair requires an existing private access list."},
		{"permission repair refuses unsupported or denied access entries", "لا يدعم إصلاح الصلاحيات قيود الوصول الحالية؛ لم تُعتمد لإجراء الإصلاح.", "Permission repair does not support the current access restrictions; they were not accepted for repair."},
		{"permission repair refuses malformed access entries", "لا يمكن إصلاح قائمة صلاحيات غير صالحة.", "An invalid access list cannot be repaired."},
		{"permission repair service is changing state or cannot be safely restarted", "حالة خدمة العيادة تتغير أو لا يمكن إعادة تشغيلها بأمان؛ لا يتوفر الإصلاح الآن.", "The clinic service is changing state or cannot be restarted safely; repair is not available now."},
		{"permission repair requires stopped clinic services", "يتطلب إصلاح الصلاحيات توقف خدمات العيادة مؤقتًا.", "Permission repair requires the clinic services to be temporarily stopped."},
		{"permission repair full inventory is unavailable", "لا يتوفر التحقق الكامل من مسارات التثبيت لإصلاح الصلاحيات.", "The full installation path inventory is unavailable for permission repair."},
		{"permission repair protection service did not restart", "لم تُعد خدمة حماية بيانات العيادة إلى التشغيل.", "The clinic data protection service did not restart."},
		{"permission repair service is changing state", "حالة خدمة العيادة تتغير أثناء الصيانة.", "The clinic service is changing state during maintenance."},
		{"permission repair service restart did not reach running state", "لم تصل خدمة العيادة إلى حالة التشغيل بعد إعادة تشغيلها.", "The clinic service did not reach running state after restart."},
		{"permission repair service did not reach the requested maintenance state", "لم تصل خدمة العيادة إلى الحالة المطلوبة للصيانة في الوقت المحدد.", "The clinic service did not reach the requested maintenance state in time."},
	} {
		if text == diagnostic.raw || text == diagnostic.ar || text == diagnostic.en {
			if normalizedUILanguage(language) == "en" {
				return diagnostic.en, true
			}
			return diagnostic.ar, true
		}
	}
	return "", false
}

func localizedRepairDiagnosticWrapper(language, text string) (string, bool) {
	for _, wrapper := range []struct {
		raw, key string
		service  bool
	}{
		{"permission repair maintenance pause failed: ", "repairMaintenancePauseError", true},
		{"permission repair maintenance stop failed: ", "repairMaintenanceStopError", true},
		{"permission repair maintenance restart failed: ", "repairMaintenanceRestartError", true},
		{"permission repair could not verify restored permissions: ", "repairRestoredVerificationError", false},
		{"permission repair administrator token user query: ", "repairTokenUserQueryError", false},
		{"permission repair administrator group identity query: ", "repairTokenGroupIdentityError", false},
		{"permission repair administrator token groups query: ", "repairTokenGroupsQueryError", false},
		{"", "repairInspectionFailedReason", false},
	} {
		entry := installerTexts[wrapper.key]
		for _, prefix := range []string{wrapper.raw, entry.ar, entry.en} {
			if prefix == "" {
				continue
			}
			cause, found := strings.CutPrefix(text, prefix)
			if !found || cause == "" {
				continue
			}
			service := ""
			if wrapper.service {
				service, cause, found = strings.Cut(cause, ": ")
				if !found || cause == "" || (service != "PraxisRX" && service != "PraxisRXStorageGuard") {
					continue
				}
				service += ": "
			}
			return uiText(language, wrapper.key) + service + localizedStartupAuthorityCause(language, cause), true
		}
	}
	return "", false
}

var repairTokenStatisticsEvidence = regexp.MustCompile(`^(\(buffer alignment mod4=[0-3] mod8=[0-7] bytes=56\)): (.+)$`)

func localizedRepairTokenStatistics(language, text string) (string, bool) {
	entry := installerTexts["repairTokenStatisticsQueryError"]
	for _, prefix := range []string{"permission repair administrator token statistics query ", entry.ar, entry.en} {
		value, found := strings.CutPrefix(text, prefix)
		if !found {
			continue
		}
		parts := repairTokenStatisticsEvidence.FindStringSubmatch(value)
		if parts == nil {
			continue
		}
		return uiText(language, "repairTokenStatisticsQueryError") + parts[1] + ": " + localizedStartupAuthorityCause(language, parts[2]), true
	}
	return "", false
}

var repairPersonalGrantEvidence = regexp.MustCompile(`^SID=S-[0-9]+(?:-[0-9]+)+ mask=0x[0-9a-fA-F]+ flags=0x[0-9a-fA-F]+$`)

func localizedPartialRepairDiagnostic(language, text string) (string, bool) {
	for _, pattern := range []struct{ prefix, middle, key string }{
		{"permission repair stopped after restricting ", " paths; existing restrictions were retained; inspect again before retrying: ", "repairPartialStopped"},
		{"توقف إصلاح الصلاحيات بعد تقييد ", " من المسارات. احتُفظ بالقيود المطبقة؛ أعد التحقق قبل المحاولة مجددًا: ", "repairPartialStopped"},
		{"Permission repair stopped after restricting ", " paths. Applied restrictions were retained; inspect again before retrying: ", "repairPartialStopped"},
		{"permission repair stopped after restricting ", " paths; existing restrictions were retained: ", "repairPartialRetained"},
		{"توقف إصلاح الصلاحيات بعد تقييد ", " من المسارات. احتُفظ بالقيود المطبقة: ", "repairPartialRetained"},
		{"Permission repair stopped after restricting ", " paths. Applied restrictions were retained: ", "repairPartialRetained"},
		{"permission repair restricted ", " paths but final verification failed; restrictions were retained: ", "repairPartialVerification"},
		{"قُيدت صلاحيات ", " من المسارات، لكن التحقق النهائي فشل. احتُفظ بالقيود المطبقة: ", "repairPartialVerification"},
		{"Permissions on ", " paths were restricted, but final verification failed. Applied restrictions were retained: ", "repairPartialVerification"},
	} {
		rest, found := strings.CutPrefix(text, pattern.prefix)
		if !found {
			continue
		}
		digits, evidence, found := strings.Cut(rest, pattern.middle)
		if !found || evidence == "" {
			continue
		}
		count, err := strconv.Atoi(digits)
		if err != nil || count < 0 || strconv.Itoa(count) != digits {
			continue
		}
		return fmt.Sprintf(uiText(language, pattern.key), count) + evidence, true
	}
	return "", false
}

// Keep target-machine paths and SID/mask diagnostics intact. Only translate
// these known reason labels within an authenticated shortcut diagnostic;
// unrelated messages and unknown native failure details remain unchanged.
func localizedShortcutDetails(lang, details string) string {
	lines := strings.Split(details, "\r\n")
	for i, line := range lines {
		for _, reason := range []struct{ raw, key string }{
			{"clinic shortcut owner is not a verified administrator: ", "shortcutOwnerReason"},
			{"clinic shortcut grants mutation to an untrusted principal: ", "shortcutRightsReason"},
			{"Setup SID: ", "shortcutIdentityLabel"},
		} {
			entry := installerTexts[reason.key]
			for _, prefix := range []string{reason.raw, entry.ar, entry.en} {
				if value, found := strings.CutPrefix(line, prefix); found {
					lines[i] = uiText(lang, reason.key) + value
					break
				}
			}
		}
	}
	return strings.Join(lines, "\r\n")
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
		text = fmt.Sprintf("Setup completed. Open the clinic and enter its actual details.\r\nAddress: %s\r\nRecovery package: %s", result.Origin, result.RecoveryFile)
		if result.ConvertedToLAN {
			text = fmt.Sprintf("The clinic now serves other clinic devices too. Data, accounts and backups were retained.\r\nAddress: %s\r\nRecovery package: %s\r\nThe recovery phrase has not changed.", result.Origin, result.RecoveryFile)
		} else if result.Restored {
			text = uiText(lang, "restoreComplete") + "\r\n" + uiText(lang, "restoreLogin") + fmt.Sprintf("\r\nAddress: %s\r\nRecovery package: %s", result.Origin, result.RecoveryFile) + "\r\n" + uiText(lang, "restoreKeepPhrase")
		} else if result.RecoveryPassphrase != "" {
			text += "\r\nCopy the recovery phrase from its private field and store it separately from the recovery package."
		} else {
			text += "\r\nUse the recovery phrase held by the administrator who created the recovery package manually."
		}
		if result.BootstrapToken != "" {
			text += "\r\nCopy the separate setup token and paste it into the clinic setup screen."
		}
		if lan {
			if result.ClientPackageFile != "" {
				text += "\r\nClinic device setup package: " + result.ClientPackageFile + "\r\nCopy this ZIP to each clinic device, extract it and run its matching 32-bit or 64-bit setup tool."
			} else {
				text += "\r\nOn each other clinic device, map PraxisRX to this computer’s address using DNS or the hosts file, then trust the public certificate. The administrator completes these steps manually on each device."
			}
		}
	} else {
		text = fmt.Sprintf("اكتمل التثبيت. افتح العيادة وأدخل بياناتها الفعلية.\r\nالعنوان: %s\r\nحزمة الاسترداد: %s", result.Origin, result.RecoveryFile)
		if result.ConvertedToLAN {
			text = fmt.Sprintf("أصبحت العيادة تخدم أجهزة شبكة العيادة أيضًا، مع الاحتفاظ بالبيانات والحسابات والنسخ الاحتياطية.\r\nالعنوان: %s\r\nحزمة الاسترداد: %s\r\nعبارة الاسترداد لم تتغير.", result.Origin, result.RecoveryFile)
		} else if result.Restored {
			text = uiText(lang, "restoreComplete") + "\r\n" + uiText(lang, "restoreLogin") + fmt.Sprintf("\r\nالعنوان: %s\r\nحزمة الاسترداد: %s", result.Origin, result.RecoveryFile) + "\r\n" + uiText(lang, "restoreKeepPhrase")
		} else if result.RecoveryPassphrase != "" {
			text += "\r\nانسخ عبارة الاسترداد من الحقل الخاص واحفظها بعيدًا عن حزمة الاسترداد."
		} else {
			text += "\r\nاستخدم عبارة الاسترداد الموجودة لدى المسؤول الذي أنشأ حزمة الاسترداد يدويًا."
		}
		if result.BootstrapToken != "" {
			text += "\r\nانسخ رمز الإعداد المستقل والصقه في شاشة إعداد العيادة."
		}
		if lan {
			if result.ClientPackageFile != "" {
				text += "\r\nحزمة تجهيز أجهزة العيادة: " + result.ClientPackageFile + "\r\nانسخ ملف ZIP إلى أجهزة العيادة، ثم فك ضغطه وافتح أداة التجهيز المناسبة لنظام 32 أو 64 بت."
			} else {
				text += "\r\nعلى أجهزة الشبكة الأخرى، اربط الاسم PraxisRX بعنوان هذا الجهاز عبر DNS أو ملف hosts، ثم وثّق الشهادة العامة. ينجز المسؤول ذلك يدويًا على كل جهاز."
			}
		}
	}
	return localizedPublicStatus(lang, text, result)
}

// Both setup modes use HTTPS. Certificate data stays available on demand,
// separate from the completion message and the private credential fields.
func localizedTechnicalDetailsText(lang string, result setup.Result, lan bool, fingerprint string) string {
	if result.RootCertificateFile == "" && fingerprint == "" {
		return ""
	}
	var text string
	if normalizedUILanguage(lang) == "en" {
		text = "The clinic uses HTTPS on this computer. This certificate protects the secure connection to the clinic."
		if lan {
			text = "The clinic uses HTTPS on this computer and other clinic devices. Trust this certificate on each other device for a secure connection to the clinic."
		}
		if result.RootCertificateFile != "" {
			text += fmt.Sprintf("\r\nCertificate file: %s", result.RootCertificateFile)
		}
		if fingerprint != "" {
			text += fmt.Sprintf("\r\nCertificate fingerprint (SHA-256): %s", fingerprint)
		}
	} else {
		text = "تستخدم العيادة اتصال HTTPS على هذا الجهاز. تحمي هذه الشهادة الاتصال الآمن بالعيادة."
		if lan {
			text = "تستخدم العيادة اتصال HTTPS على هذا الجهاز وأجهزة شبكة العيادة الأخرى. وثّق هذه الشهادة على كل جهاز آخر للاتصال الآمن بالعيادة."
		}
		if result.RootCertificateFile != "" {
			text += fmt.Sprintf("\r\nملف شهادة الأمان: %s", result.RootCertificateFile)
		}
		if fingerprint != "" {
			text += fmt.Sprintf("\r\nبصمة شهادة الأمان (SHA-256): %s", fingerprint)
		}
	}
	return localizedPublicStatus(lang, text, result)
}
