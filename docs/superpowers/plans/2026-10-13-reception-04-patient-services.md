# Patient Services and Acceptance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ملف طفل احترافي، دمج يحافظ على التشغيل والوصول، ورسائل أسرية مرتبطة بالطفل، مع قبول محلي لكل مساحة الاستقبال.

**Architecture:** الملف يجمع الموارد المصرح بها عبر APIs القائمة، دون endpoint شامل يكشف أقسامًا محظورة. الدمج يستعمل resolver الهوية من 01 ويحفظ anchors التاريخية، والمراسلات تظل عبر membership وبوابة النظام الحالية. تُربط التطبيقات بالمكتب وتُختبر رحلة متكاملة على خادم مضمّن ببيانات مصطنعة.

**Tech Stack:** Go/SQLite، React/TypeScript، APIs الملفات والrecords/chat/finance الموجودة، Playwright.

**Spec:** [التصميم المعتمد](../specs/2026-10-13-reception-assistance-design.md)، [العقود المشتركة](2026-10-13-reception-assistance.md). Requires: نجاح الخطط 01–03.

## Global Constraints

- PraxisRX، الإصدار 1.0.0؛ مساحة الطبيب خارج إعادة التصميم الحالية.
- الأصل التاريخي لا يعاد نسبه إلى الملف المرجعي. الوصول الأسري يبقى على الهوية الأصلية المتحققة.
- clinical.read شرط السجل الطبي التفصيلي؛ الأقسام المالية والمراسلات والمرفقات لها سلطتها الخاصة.
- القبول المحلي منفصل عن جهاز العيادة والمثبتات؛ لا نشر أو قناة رسائل خارج النظام. القيود الرئيسية تسري هنا.

## Review Focus

- ملف مع clinical.read ناقصة لا يستدعي records أو profiles أو طباعات غير مخولة: Task 1.
- alias مدموج متعدد المراحل يجمع التاريخ داخليًا دون تسريب للعائلة: Task 1/2.
- دمج موعد مصدر قائم لا يجعله غير قابل للحضور، وحضوران نشطان يمنعان الدمج: Task 2.
- عضوية/ربط مسحوب أو ملف مرفق معروف لا يمنح وصولًا من سياق الملف: Task 3.
- نفس الشاشات على العربية/الإنجليزية والموبايل والسكون/انقطاع الشبكة تستعمل العقود الحقيقية: Task 4.

## File Structure

- `web/src/patient-file.tsx` وتاريخ الزيارات/cards للقراءة؛ `patient-merge.tsx` للمقارنة والقرارات؛ `family-messages.tsx` للمحادثات المرتبطة بالطفل.
- `internal/operations/merge_preview.go` ومعاملة merge الحالية؛ `internal/clinic/family_recipients.go` يقدم أسماء الجهات المتحققة فقط، بدل تحميل staff/users أو staff/guardians global.
- الاختبارات تشمل reads/mutations/هوية وأحداث، ثم العقد OpenAPI والوثائق وأدلة القبول.

### Task 1: ملف الطفل حسب صلاحيات الأقسام

**Files:** Create: `web/src/patient-file.tsx`, `web/src/patient-visit-history.tsx`, `web/src/patient-record-card.tsx`, `web/src/patient-guardian-links.tsx`, `web/src/patient-file.css`, `web/tests/patient-file.spec.ts`. Modify: `web/src/clinical.tsx`, `web/src/clinical-history.tsx`, `web/src/operations.tsx`, `web/src/main.tsx`, `web/src/reception-model.ts`, `web/src/event-scopes.ts`, `web/src/reception-state.ts`, `internal/operations/registry.go`, `internal/clinic/service.go`, `internal/clinic/chat_reports.go` لمرشحات الموارد المخولة.

**Interfaces:** `PatientFile({clinic:Row})`؛ `PatientVisitHistory({patientId:string,onVisit:(visit:Row)=>void})`؛ `PatientRecordCard({record:Row,artifacts?:Row[]})` مستخرج من Record للقراءة بلا محرر ضمني؛ `PatientGuardianLinks({patient:Row,visitId?:string})` يستخرج إدارة الروابط وChildRequestReview الحالية في تبويب الأسرة. `PatientFileContext={patientId:string;canonicalPatientId:string;visitId?:string}`؛ عند اختيار زيارة patientId هو أصلها، أما canonicalPatientId فينظم التجميع فقط.

- [ ] **اختبارات الفشل:** `patient file registry reader never fetches clinical or finance`, `clinical reader sees paged visits and historical record details`, `alias resolves entire family internally without changing visit anchors`, `selected visit returns to same desk row`, `hidden tab never requests its resource`؛ `expect(forbiddenReads).toEqual([])`.
- [ ] **تشغيل أحمر:** `npm.cmd run test -- tests/patient-file.spec.ts --project=chromium`؛ واجهة مبتناة/served كما في الرئيسية.
- [ ] **التنفيذ:** identity header وعمر محسوب/contact/bindings المخولة، تبويبات تفاصيل/زيارات/مواعيد/نتائج ومرفقات/مهام/حساب/مراسلات. resource path=null قبل صلاحية القسم وتبديل التبويب، pagination في كل تاريخ، تحميل detail by ID للقديم. clinical profile وrecord cards لا تمنح write/sign. history registry مستقل عن history السريري. إدارة روابط الأسرة وطلبات ربط الطفل القديمة تبقى متاحة بـ guardians.manage داخل تبويب الأسرة؛ verification تبقى في زيارة حضرت فعلًا ومراجعة هوية حضورية، ولا تتحول مراجعة طلب حجز إلى تحقق علاقة تلقائي.
- [ ] **التجميع:** استعلامات staffPatientFamily تبدأ المرجع بعد CanonicalPatient؛ IDs الناتجة تبقى أصلية. API guardian لا تستخدم العائلة المرجعية. live patient.merge يبطل records/tasks/finance/attachments/chat/المكتب، مع الاحتفاظ بالمدخلات وعدم استعادة طفل مُسح صراحةً لاحقًا.
- [ ] **أخضر:** suite الملف + staff-workflow والتاريخ السريري الحالي؛ اختبار source/target restricted record وبوابة source/target لا تتوسع، و`guardian binding verification remains in-person at attended visit` يرفض future appointment ويتيح الطلب القديم دون كشفه لحساب غير مخول. `npm.cmd run build`، ثم commit محدد بعد مراجعة الأجزاء المستخرجة.

### Task 2: تطبيق الدمج والتزامات الملفات النشطة

**Files:** Create: `internal/operations/merge_preview.go`, `internal/operations/merge_reception_test.go`, `internal/app/merge_reception_authority_test.go`, `web/src/patient-merge.tsx`, `web/tests/patient-merge.spec.ts`. Modify: `internal/operations/registry.go`, `internal/operations/service.go`, `internal/operations/reception_day.go`, `internal/operations/scheduling.go`, `internal/operations/visits.go`, `internal/clinic/allocations.go`, `web/src/reception-model.ts`, `web/src/main.tsx`, `web/src/event-scopes.ts`.

**Interfaces:** `GET /staff/patients/{id}/merge-preview?targetId=` → `{source,target,activeAppointments,openVisits,pendingTaskCounts,bindingDecisions,conflicts}`؛ gate patients.merge AND patients.read. bindingDecisions تعرض bindingId/اسم جهة الاتصال/العلاقة فقط، لا بيانات هوية guardian كاملة بدون guardians.manage. merge POST القديم يحتفظ contract targetId/version/reason/bindingResolutions.

- [ ] **اختبارات الفشل:** `TestMergeSourceAppointmentRemainsAttendable`، `TestMergeMultipleStageAliasesPreserveOriginalVisitAndPayment`، `TestMergeRejectsTwoOpenVisitsTransactionally`, `TestMergeRetainedSourceBindingNeverGrantsTargetRecord`, `TestMergePreviewDoesNotExposeFinancialOrGuardianIdentityFields`.
- [ ] **تشغيل أحمر:** `go test ./internal/operations ./internal/clinic ./internal/app -run 'TestMerge' -count=1`؛ تحقق fixtures القديمة قبل تغييرها.
- [ ] **التنفيذ:** مقارنة المصدر والهدف مع obligations قبل الأمر؛ معاملة merge تعيد الفحص، تمنع cycle/self/two-open، وتحفظ canonical_id/history كما الآن. لا تلغى مواعيد سليمة، ولا تحوّل original anchors أو روابط الأسرة. resolver ومساواة المرجع التشغيلية من 01 يحلان موعد المصدر الحالي؛ الكتابة السريرية تبقى بأصل زيارة المصدر. staff مالية تجمع العائلة، guardian مالية exact identity.
- [ ] **UI:** خيار من duplicates أو بحث عام، مقارنة هوية مفصلة، اختيار الملف المرجعي وسبب، قرار retain-source/revoke لكل رابط نشط؛ لا auto merge بسبب هاتف أو اسم. تغير obligations/version أثناء المراجعة يعرض reload قبل الاستمرار. لا بيانات مالية في preview للحساب غير المالي.
- [ ] **أخضر:** الاختبارات السابقة + `npm.cmd run test -- tests/patient-merge.spec.ts --project=chromium`؛ مساران متزامنان للحضور بعد الدمج ينتجان حاضرًا واحدًا، وتعذر الالتزام يمنع الدمج ويحفظ المصدر/الهدف دون كتابة جزئية. تحديث مستخدم ثانٍ يُثبت إبطال جميع أقسام الملف.
- [ ] **مراجعة/commit محدد:** ملفات المهمة، مع تأكيد عدم تعديل patient IDs/records/payments/binding anchors في SQL، وعدم توسيع visitPatient العام للguardian.

### Task 3: رسائل العائلة واختيار المتلقي

**Files:** Create: `internal/clinic/family_recipients.go`, `internal/clinic/family_recipients_test.go`, `web/src/family-messages.tsx`, `web/tests/family-messages.spec.ts`. Modify: `internal/clinic/chat_reports.go`, `internal/clinic/command_authority.go`, `internal/app/app.go`, `internal/app/event_projection.go`, `web/src/communication.tsx`, `web/src/event-scopes.ts`, `web/src/reception-model.ts`, `web/src/main.tsx`.

**Interfaces:** `GET /staff/chat/recipients?patientId=` → `[{id,name,relationship,patientId}]` المتحققين فقط؛ chat.use مع patient.read لاختيار هوية جديدة، أو عضوية محادثة قائمة لهذه الهوية. لا وجود لهذا المسار الآن؛ guardian recipients الحالي يبقى كما هو. `FamilyMessages({clinic:Row})`؛ استخراج `Conversation({thread:Row,patientId?:string})` من Chat مع حفظ guardian wrapper.

- [ ] **اختبارات الفشل:** `TestFamilyRecipientsReturnOnlyVerifiedOriginalBindings`, `TestFamilyMessageRechecksMembershipBeforeReplay`, `messages only account opens existing conversations without registry user lists`, `patient selection anchors message recipient`, `merge does not add target guardian to source thread`.
- [ ] **تشغيل أحمر:** `go test ./internal/clinic ./internal/app -run 'TestFamily' -count=1` و`npm.cmd run test -- tests/family-messages.spec.ts --project=chromium`.
- [ ] **التنفيذ:** منع staff/users وglobal guardians fetch في شاشة المراسلات دون users.manage/guardians.manage؛ endpoint أسماء محدودة ومرتبط بالطفل. الحساب chat.use فقط يملك محادثاته القائمة، وينقصه patients.read لإنشاء اختيار طفل جديد؛ عرض قيد واضح لا طلب ممنوع. الإرسال يراجع العضوية/الهوية exact في WithCommandAuthorization قبل replay؛ الملفات scoped إلى المحادثة الأصلية.
- [ ] **UI:** قائمة محادثات مرتبطة بالطفل وشارة اسم جهة الاتصال، صياغة رسالة حرة وقالب تنظيمي اختياري، زر إرسال صريح قبل أي إرسال، typed draft ومفتاح attempt ثابت. تبديل الطفل لا يرسل المسودة السابقة للمتلقي الجديد؛ يحتفظ بها تحت threadId في الذاكرة. لا آلية SMS/WhatsApp أو إرسال آلي من الواجهة.
- [ ] **أخضر:** tests + ChatMembershipRevocationAndExplicitClinicalSave/recipients الحالية؛ اختبار readonly clinic المصدر عند حفظ chat source لا يمنح صلاحية clinical.write لموظف المراسلات. build ومراجعة/commit الملفات المحددة.

### Task 4: العقد والرحلة الكاملة والقبول المحلي

**Files:** Create: `web/tests/reception-journey.spec.ts`, `docs/RECEPTION-WORKSPACE-AR.md`. Modify: `internal/app/openapi-v1.json`, `web/tests/clinic.spec.ts`, `web/tests/shared-header.spec.ts`, `web/tests/staff-workflow.spec.ts`, `web/tests/workspace-navigation.spec.ts`, `web/tests/guardian-workspace.spec.ts`, `docs/operations-api.md`, `docs/clinic-api.md`, `docs/VERIFICATION.md`.

**Interfaces:** لا عقد جديد؛ هذه المهمة تثبت العقود المنجزة 01–03 وTasks 1–3. OpenAPI يصف permissions/origin/versions/errors/new DTOs، ولا يعلن version منتج جديدًا. helper الرحلة يستعمل auth/session/CSRF الحالية وdevelopment guard في clinic.spec.ts.

- [ ] **اختبار الفشل قبل تحديث العقد:** `reception journey covers request approval arrival preparation room and followup` يسجل child→request pending→staff approval→day expected→arrival→charge/partial intake→cash allocation/full intake→room entry→doctor finalization→room exit→followup task→future booking. asserts IDs/مرة واحدة/آخر الحالة من API فعلية، لا responses mocked.
- [ ] **رحلات موازية بالاختبار:** queue-only وbooking-only في حسابين، مراجع طلب دون تحصيل، capture-only، refund/transfer/revoke-policy، merge source future appointment، optional external document وبعد review/تصحيح، message recipient scope. اثنان من staff يشاهدان التحديثات مع timestamps دون انتظار تعسفي.
- [ ] **تحديث العقد والguide:** documentation تعكس ما نُفذ فقط، وتحفظ clinical sign/room exit/payment distinctions. دليل عربي: تخصيص اللوحتين، البحث/تسجيل جديد، إثبات الحضور، استكمال لاحق، مراجعة الطلب، حجز الإعادة، الدمج، المراسلات، والقيود بحسب الحساب. لا عنوان release أو تعليمات تثبيت 1.0.0 مختلفة البايتات.
- [ ] **التحقق النهائي:** `go test ./... -count=1 -timeout=300s` ثم `go vet ./...`، `npm.cmd run build`. مع خادم مضمّن مبني على المصدر النهائي وأدلة hash: `npm.cmd run test -- tests/reception-workspace.spec.ts tests/reception-layout.spec.ts tests/reception-registration.spec.ts tests/reception-preparation.spec.ts tests/reception-results.spec.ts tests/booking-review.spec.ts tests/guardian-booking-requests.spec.ts tests/assistant-tasks.spec.ts tests/patient-file.spec.ts tests/patient-merge.spec.ts tests/family-messages.spec.ts` عبر المحركات الثلاثة؛ ثم `reception-journey.spec.ts` وclinic.spec.ts بقاعدة مصطنعة مستقلة لكل محرك. لا إعادة بناء مثبتات هنا.
- [ ] **فحص مرئي ومراجعة:** screenshots عربية/إنجليزية/fاتح/داكن/320/390/736/1024، modal/لوحة overlay/open-close/resizer/جدول طويل. مراجع مستقل يقارن المتطلبات بالفرق الفعلي؛ أصلح مشكلات السلطة/التزامن/الهوية قبل إعلان اكتمال التنفيذ.
- [ ] **تقرير الأدلة:** docs/VERIFICATION يسجل commit/diff المرجعي، commands والنتائج والأرقام/hash الخادم، الفشل البيئي إن حدث، وما لم يُختبر. لا نجاح جهاز العيادة بناءً على build/preview. commit للملفات المحددة فقط، وإظهار المنتج في معاينة مصطنعة قابلة للمراجعة للمستخدم بعد التنفيذ.
