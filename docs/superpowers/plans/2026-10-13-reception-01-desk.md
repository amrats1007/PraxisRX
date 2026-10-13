# Reception Desk Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** مكتب استقبال فعلي دون سايدبار، بصلاحيات مستقلة وبحث فوري ونافذة التسجيل والحضور والحجز.

**Architecture:** تجميع اليوم يأتي من endpoint جديد محدود الصلاحيات؛ التسجيل والحجز يستخدمان أوامر النظام الحالية مع استخراج معاملات الحجز المشتركة. مكونات صغيرة تحفظ سياق الطفل والمسودة في AppContext، وتستبدل shell الاستقبال وحده.

**Tech Stack:** Go 1.27.1، SQLite، React/TypeScript، Playwright، CSS/Lucide الموجودة.

**Spec:** [التصميم المعتمد](../specs/2026-10-13-reception-assistance-design.md). العقود والتهيئة في [الخطة الرئيسية](2026-10-13-reception-assistance.md).

## Global Constraints

- PraxisRX؛ الإصدار 1.0.0؛ مساحة الطبيب تبقى مرحلة لاحقة.
- لا تغيير هوية أصلية أو إذن ضمني أو جدول قديم؛ الاختبارات ببيانات مصطنعة.
- الصلاحيات الفعلية تحدد الوصول؛ اسم مساحة العمل لا يمنح صلاحية.
- الحجز المتوقع لا يعني حضورًا أو رسمًا أو دورًا. المتطلبات العالمية والعقود في الخطة الرئيسية تسري حرفيًا هنا.

## Review Focus

- صور الحساب المحدودة تمنع الطلب غير المصرح، وتملك تحديثات حية في نطاقها: Task 1/2/3.
- الانتقال عبر منتصف الليل والسكون لا يكرر أو يسقط صفًا أو شاغل الغرفة: Task 2/3.
- اسم طفلين وهاتف مشترك وأرقام عربية لا يسبب اختيارًا أو دمجًا آليًا: Task 1/4.
- استجابة بحث قديمة أو فشل موعد بعد تسجيل الطفل لا يمسح المدخلات أو يكرر الطفل: Task 4.
- سحب إذن أو تبديل الإدارة يحافظ على المسودة المسموح بها فقط: Task 3/4.

## File Structure

- Go: `internal/identity/search.go` للتطبيع، `internal/store/reception_schema.sql` و`reception_schema.go` للتخزين الإضافي/backfill، `internal/operations/reception_day.go` للقراءة، `reception_preferences.go` للتفضيلات، `reception_permissions.go` للإذن المركب، `appointment_update.go` للتعديل.
- React: `web/src/reception-model.ts` للعقود والسلطة، `reception-state.ts` للمسودات، `reception-command.ts` للمحاولات، `reception-shell.tsx` و`reception.css` لشريط التطبيقات، `reception-desk.tsx` و`reception-queue.tsx` و`reception-appointments.tsx` للوحتين، `patient-search.tsx`، `patient-demographics.tsx`، `registration-dialog.tsx` للنماذج.
- لا يضاف كل ذلك إلى operations.tsx؛ يُستخرج PatientForm وتبقى الصفحات القديمة مستخدمة له.

### Task 1: إضافات التخزين والبحث والصلاحيات

**Files:** Create: `internal/identity/search.go`, `internal/identity/search_test.go`, `internal/identity/patient.go`, `internal/identity/patient_test.go`, `internal/store/reception_schema.sql`, `internal/store/reception_schema.go`, `internal/store/reception_schema_test.go`, `internal/operations/reception_preferences.go`, `internal/operations/reception_permissions.go`, `internal/operations/reception_authority_test.go`, `internal/operations/reception_search_test.go`. Modify: `internal/store/store.go`, `internal/operations/registry.go`, `internal/operations/service.go`, `internal/auth/auth.go`, `internal/app/app.go`, `internal/app/event_invalidation_test.go`. Test: `internal/auth/transaction_authority_test.go`.

**Interfaces:** `identity.NormalizeSearch(string) string` و`identity.Queryer/CanonicalPatient` من الرئيسية؛ `store.applyReceptionSchema(context.Context,*sql.Tx) error`; `(*operations.Service).receptionRoutes(*http.ServeMux,core.Middleware)`؛ DTO ReceptionPreferences في الخطة الرئيسية. يبقى Open/New وتوقيع المسارات الحالية صالحًا.

- [ ] **اختبارات الفشل:** `TestReceptionSchemaPreservesExistingSchemaOne` يعيد فتح قاعدة قديمة؛ `SchemaVersion==1`, patient.id/record.body/payment.amount/binding.patient_id لم تتغير. `TestPatientSearchNormalizesArabicDigitsAndName` يثبت `NormalizeSearch("أَحْمَد ٠١۲") == "احمد 012"`، ويجد الاسم/العنوان/جهة التواصل/رقم المصدر القديم مع limit/offset. `TestPatientSearchTreatsWildcardLiterally` يبحث `%` و`_` حرفيًا. `TestReceptionPreferencesBelongToCurrentActor` يمنع userId آخر وversion قديمة وpatientId في JSON.
- [ ] **تشغيل أحمر:** `go test ./internal/identity ./internal/store ./internal/operations -run 'Test(ReceptionSchema|PatientSearch|ReceptionPreferences)' -count=1`؛ المطلوب فشل assertions أو غياب العقود، لا فشل أدوات التشغيل.
- [ ] **التنفيذ:** إضافة جداول patient_search_terms(patient_id PK,normalized_text)، reception_preferences(user_id PK,body,version)، visit_registration(visit_id PK,operating_day,source,notes). Open ينفذ DDL/backfill داخل معاملته بعد Schema، دون ALTER. تطبيع البحث باستخدام NFKC من golang.org/x/text الموجود، حذف التشكيل وتوحيد الألف والأرقام والمسافات، وحفظ الأصل. backfill يجمع هوية كل ملف مع aliases المصدر؛ عمليات إنشاء/تعديل/دمج الهوية تُحدث صف البحث في نفس معاملتها. لا تُقرأ ملفات البوابة غير المرتبطة.
- [ ] **الإذن والأحداث:** إضافة الأذونات الثلاثة، وبوابات queue.read|queue.manage|visits.manage، visits.intake لقائمة التجهيز الحاضرة فقط. تحديث visibleEvent/projectEvent حتى يتلقى المصرح تغيير قائمته دون محتوى سريري/مالي. حفظ تحقق auth قبل replay؛ جميع فحوص AND تُكتب صراحةً وداخل WithCommandAuthorization، لأن `|` في middleware تعني OR.
- [ ] **التحقق الأخضر:** الاختبارات أعلاه ثم `go test ./internal/auth ./internal/app -run 'Test(CommandRevalidates|CommandCompares|ReceptionEvent)' -count=1`. إضافة `TestReceptionEventScopesFollowPanelPermissions` واختبار HTTP بجلسة حقيقية لسحب إذن قبل replay؛ fixtures operations التي تمرر middleware وهميًا لا تثبت ذلك.
- [ ] **مراجعة/commit محدد:** قائمة ملفات هذه المهمة فقط؛ تحقق من تغيرات المستخدم السابقة داخل الملفات المشتركة قبل تسجيل أي commit.

### Task 2: قائمة اليوم وتعديل الحجز والحضور

**Files:** Create: `internal/operations/reception_day.go`, `internal/operations/reception_day_test.go`, `internal/operations/appointment_update.go`, `internal/operations/appointment_update_test.go`. Modify: `internal/operations/scheduling.go`, `internal/operations/visits.go`, `internal/operations/queue.go`, `internal/operations/command_authority.go`, `internal/operations/daily_limits_test.go`, `internal/operations/http_test.go`. Test: `internal/operations/queue_test.go`.

**Interfaces:** `ReceptionRow`, `ReceptionDay`، `reserveTx(...reservationOptions)` كما في الخطة الرئيسية. `(*Service).readReceptionDay(ctx context.Context,a core.Actor,day string,limit,offset int,filters receptionFilters) (ReceptionDay,error)`؛ receptionFilters `{Status,VisitType,Priority,Source,Search,FromTime,ToTime,Payment,Preparation,Sort string}` بقائمة قيم مسموح بها. `PUT /staff/appointments/{id}` يحمل `{version,startAt,visitType,priority,source,notes,reason,capacityOverride?}`.

- [ ] **اختبارات الفشل:** `TestReceptionDayExpectedDoesNotCreateVisitOrCharge`: `h.post("appointments",body,"book",200)` ثم GET اليوم؛ `kind=="expected"`, queueOrder غائب، SQL COUNT visits/charges == 0. `TestReceptionDayArrivalReplacesExpectedRow`: الحضور يعيد نفس row.id وواحدًا فقط. `TestReceptionDayKeepsRoomOutsidePaginationAndMidnight`: room غير null مع limit=1 ووقت القاهرة الجديد. `TestReceptionDayHidesExpectedFromIntakeOnly`: لا appointmentId مستقبلية ولا مبالغ/قياسات غير مخولة.
- [ ] **تشغيل أحمر:** `go test ./internal/operations -run 'Test(ReceptionDay|AppointmentUpdate|MultipleFuture|ArrivalFuture)' -count=1`.
- [ ] **التنفيذ:** تجميع appointments اليوم مع optional visit، waiting الأيام السابقة والغرفة، بترقيم صفحات وعد كامل. sorting وقت الموعد ثم الوصول/الدور دون تغيير queueOrder. operatingDay من sidecar أو يوم arrivedAt القديم. أول وصول قديم future appointment يرفض `arrival_before_appointment_day`؛ الحضور المتأخر الموثق يحفظ سياسته. identity.CanonicalPatient لفحص حضورين مفتوحين في العائلة؛ حضور موعد المصدر بعد الدمج يحفظ patientId الأصلي في الزيارة والرسم ويقبل اختيار المرجع في المكتب بعد فحص المساواة، دون توسيع أهلية الأسرة أو تغيير visitPatient السريري العام. حماية حضور نفس appointmentId مرة أخرى.
- [ ] **الحجز المشترك:** استخراج reserveTx وتحديث مستدعيه؛ السماح بحجوزات الطفل غير المتداخلة مع إزالة الحظر العام patient_reservation_active. التعديل يستثني موعده من overlap والحصص، ويحفظ actor_id وأصل البوابة. تعديل موعد حضر بالفعل يرفض `appointment_already_attended` ويقود لتعديل التسجيل في المرحلة 02. source guardian لا يغير أصل الممثل. ترتيب اليوم المحسوب مستقل عن فرز الشاشة.
- [ ] **اختبارات إضافية ثم أخضر:** `TestMultipleFutureAppointmentsWithoutOverlap` يقبل يومي 13/14 أكتوبر ويرفض نفس الفاصل؛ `TestAppointmentUpdateRechecksCapacityAndKeepsOrigin`، `TestAppointmentUpdateConcurrentOneWinner`، `TestArrivalFutureDayRejected` و`TestConcurrentAttendanceOneVisitOneCharge`. أعد اختبار `TestDailyLimitsLegacyIdempotencyReplayKeepsDefaultPayloadHash`؛ الحقول المضافة للمدخلات القديمة omitempty ولا يتغير hash جسم قديم.
- [ ] **مراجعة/commit محدد:** ملفات المهمة فقط، مع سجل أثر تعديل قاعدة الحجوزات واختبارات النظام القديمة التي كانت تتوقع رفض الموعد الثاني.

### Task 3: شريط التطبيقات والمكتب والتخصيص

**Files:** Create: `web/src/reception-model.ts`, `web/src/reception-state.ts`, `web/src/reception-shell.tsx`, `web/src/reception-desk.tsx`, `web/src/reception-queue.tsx`, `web/src/reception-appointments.tsx`, `web/src/reception.css`, `web/tests/reception-workspace.spec.ts`, `web/tests/reception-layout.spec.ts`, `web/tests/helpers/reception-fixture.ts`. Modify: `web/src/main.tsx`, `web/src/ui.tsx`, `web/src/workspace-model.ts`, `web/src/event-scopes.ts`, `web/src/workspace-shell.css`, `web/src/staff-home.tsx`, `web/src/settings.tsx`; tests workspace-navigation/shared-header/staff-workflow.

**Interfaces:** `receptionCapabilities(actor:Actor|null):ReceptionCapabilities`; `ReceptionShell({children:ReactNode})`; `ReceptionDesk({clinic:Row,section?:'intake'|'payments'|'results'})`; `QueuePanel({day:ReceptionDay,onSelect:(row:ReceptionRow)=>void})`; `AppointmentsPanel({clinic:Row,onSelect:(appointment:Row)=>void})`. `AppContext.receptionDrafts` ref map، والعقود المشتركة السابقة. `receptionFixture(page:Page,{permissions,lang?,theme?,path?})` يعيد `{requests,mutations,pushEvent,setDay}`؛ يبنى من fixtures الخاصة الحالية دون تغييرها للطبيب.

- [ ] **اختبارات الفشل:** Playwright باسم `assistant has one header and app strip without sidebar`, `queue only never requests appointments`, `booking only never requests reception day`, `intake payment and result only accounts retain their work entry`, `legacy assistant links preserve child context`, `doctor guardian and administration keep current shell`؛ تحقق `expect(requests.filter(path=>forbidden.test(path))).toEqual([])` لا إخفاء زر فقط.
- [ ] **تشغيل أحمر:** من web: `npm.cmd run test -- tests/reception-workspace.spec.ts --project=chromium` على مخدم الواجهة المصطنع حسب الرئيسية؛ غياب webServer في config ليس عيبًا في التطبيق.
- [ ] **التنفيذ:** دمج الروابط/الأسماء/defaults من الرئيسية؛ resolveWorkspaceLocation يحتفظ section للمكتب فقط. شريط تحت SystemHeader؛ لا تغير API الهيدر. queue/appointment hooks path=null دون الإذن. التاريخ يأتي من serverNow/nextDayAt مع refresh عند السكون وvisibilitychange؛ لا توجيه المستخدم أو تغيير تاريخ الحجوزات عند live room event.
- [ ] **التخصيص:** split 55/45، separator قابل للكيبورد بالسهمين RTL ومقبض سحب، نسب 40..65. كلا اتجاهي overlay، الطي والاستعادة، 320px تبويب واحد، saved views/columns/density في endpoint التفضيلات. filter للمال/القياسات دون الإذن لا يظهر؛ تغيير الفلتر يعيد الصفحة الأولى. فرز الاسم لا يرسل أمر ترتيب الدور.
- [ ] **التحقق الأخضر:** `reception-workspace.spec.ts` و`reception-layout.spec.ts`؛ assertions عرضي 320/390/736/1024 لا overflow، حفظ التفضيلات و409 لا يمسح العرض، طي اللوحة لا يمسح مسودة، browsing 14 أكتوبر لا يغير يوم 13، سكون/منتصف ليل يحدث مرة واحدة، UI عربي/إنجليزي فاتح/داكن. ثم suites الهيدر/التنقل/العمل المختصة؛ عدّل assertions السايدبار للاستقبال فقط.
- [ ] **مراجعة/commit محدد:** التغييرات الخاصة بالمكتب واستدعاءاته فقط؛ لا تسجيل كل main.tsx القديم كعمل جديد دون مراجعة الفرق.

### Task 4: البحث والنافذة ومحاولات الحفظ

**Files:** Create: `web/src/patient-search.tsx`, `web/src/patient-demographics.tsx`, `web/src/registration-dialog.tsx`, `web/src/reception-command.ts`, `web/tests/reception-registration.spec.ts`. Modify: `web/src/api.ts`, `web/src/operations.tsx`, `web/src/reception-state.ts`, `web/src/ui.tsx`, `web/src/main.tsx`, `web/src/reception-desk.tsx`; tests booking-capacity/staff-workflow.

**Interfaces:** `PatientSearch({value:string,onSelect:(patient:Row)=>void,onNew:()=>void})`; `PatientDemographics({patient?:Row,onSubmit:(values:Row)=>Promise<unknown>})` مستخرج من PatientForm دون فقد الحقول. `RegistrationDialog({clinic:Row,patient?:Row,appointment?:Row,visit?:ReceptionRow,initialMode:'arrival'|'booking',onClose:()=>void,onSaved:(context:Row)=>void})`. `runReceptionAttempt<T>(attempt:CommandAttempt):Promise<T>` يستخدم api وIdempotency-Key الثابت؛ `makeReceptionAttempt(path:string,method:string,body:unknown):CommandAttempt`؛ يثبت الجسم ويولد key مرة واحدة.

- [ ] **اختبارات الفشل:** `search ignores late response and aborts previous request`, `horizontal match includes identity age phone address`, `siblings share phone without automatic merge`, `new registration contains gender contacts temporary identity reason`, `patient creation succeeds before unavailable booking and retry reuses patient`, `uncertain arrival response replays same key`, `permission change retains only still authorized drafts`.
- [ ] **تشغيل أحمر:** `npm.cmd run test -- tests/reception-registration.spec.ts --project=chromium`؛ fixtures تسجل المفتاح والجسم وعدد POST؛ callback في onSaved لا يدعي نجاح تحصيل.
- [ ] **التنفيذ:** حقل combobox حقيقي ببحث 250ms وAbortController/تجاهل القديم، ARIA/Enter/Escape، كل نتيجة identity كاملة وقابلة للقراءة وLTR للمعرف والهاتف. api تضيف signal بالمعامل السادس دون تعديل error copy الموجود. abort عمدي لا يعرض offline. `PatientDemographics` يحفظ كامل العقد القديم وكشف التشابه أثناء الإدخال وعند الحفظ؛ لا رقم RX وهمي في التطبيق.
- [ ] **النافذة:** native Modal الموجودة؛ identity موجودة أو الحقول كاملة. arrival فقط للqueueManage، booking فقط appointments.manage؛ الأسعار/الوقت/capacityOverride من العقد الحالي، نسخة التعديل لا تُستبدل بتحديث حي قبل مراجعة. حفظ stages patient→appointment/arrival→اختياري تجهيز/تحصيل؛ لا معاملة واجهة وهمية. نسخة confirmed تبقى عند فشل المرحلة التالية، uncertain تمنع إنشاء مفتاح آخر حتى تحقق/إعادة نفس المحاولة.
- [ ] **المسودات:** في AppContext وhistory opaque tokens فقط، دون localStorage/URL للبيانات. سحب صلاحية يتخلص من أقسام الهوية/القياسات/المال التي لم تعد مخولة ويحتفظ بالأقسام التي يملكها الحساب نفسه؛ logout/تغير actor يمسحها كلها. clinical drafts للطبيب تبقى بسلوكها الحالي.
- [ ] **التحقق الأخضر:** suite التسجيل وbooking-capacity/staff-workflow، ثم `npm.cmd run build`. اختبار Escape/focus return/التنقل للإدارة ونواقص الصلاحية واستعادة بعد حالة وصول uncertain.
- [ ] **مراجعة/commit محدد:** ملفات المهمة فقط؛ التسليم النهائي لهذه المرحلة مكتب فعلي يظل موصلًا لوظائف النتائج/الدفع القديمة لحين اكتمال المرحلة 02.
