# Reception and Assistance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** تنفيذ مساحة الاستقبال المعتمدة بكل تطبيقاتها، بدءًا من مكتب الحجز والتسجيل وصولًا إلى ملف الطفل والدمج والمراسلات.

**Architecture:** أربع خطط متتابعة تبني فوق عقود مشتركة ثابتة. React ينظم تجربة الاستقبال ويدير المسودات في الذاكرة؛ Go/SQLite يفرضان الصلاحيات والحالات والتزامن. عمليات الحجز والحضور والمال والنتائج تُراجع داخل معاملة core.Command واحدة عند الحاجة، دون استدعاء أوامر متداخلة.

**Tech Stack:** Go 1.27.1، SQLite/modernc الموجود، React 19، TypeScript، CSS وLucide والخطوط المحلية الموجودة، Playwright. لا اعتماديات تشغيل جديدة.

**Spec:** [التصميم المعتمد](../specs/2026-10-13-reception-assistance-design.md).

## Global Constraints

- العلامة الظاهرة تظل PraxisRX والإصدار يظل 1.0.0.
- هذا التطوير خاص بمساحة الاستقبال والمساعدة. مساحة الطبيب تبقى مرحلة لاحقة.
- الصلاحيات الفعلية تحدد الوصول؛ اسم مساحة العمل لا يمنح صلاحية.
- الوقت يتأكد عند موافقة الاستقبال على طلب البوابة؛ الطلب المنتظر لا يحجز الوقت أو السعة.
- استكمال تسوية رسوم هذه الزيارة والبيانات المطلوبة قبل دخول الغرفة. النتائج الاختيارية لا تمنع الدخول.
- حفظ العربية RTL والإنجليزية، الفاتح والداكن، بيانات العيادة والمعرفات والقيود الأصلية والمسودات المسموح بها.
- التخزين الجديد جداول إضافية وروابط؛ لا تعديل أعمدة جدول قديم ولا تغيير SchemaVersion أو عقد المثبتات في هذه الخطة. إذا استحال مطلب بدون ذلك، يوقف ذلك الجزء ويقدم تغيير العقد للمراجعة قبل تنفيذه.
- التنفيذ والاختبارات ببيانات مصطنعة فقط. لا نشر أو تركيب مثبت أو تشغيل على بيانات العيادة. قبول العيادة مرحلة مستقلة.
- التغييرات الموجودة قبل العمل ملك المستخدم؛ لا reset أو stash شامل، ولا commit لملفات غير محددة ضمن المهمة. يسجل التنفيذ حالة/hash الملفات المشتركة قبل تعديلها.

## Review Focus

| الحالة | السلوك المتوقع | الاختبار المالك |
| --- | --- | --- |
| فقد استجابة إنشاء الطفل/الحضور/التحصيل | نفس المفتاح يعيد نفس النتيجة، ولا يعاد تسجيل الطفل أو المال | 01/Task 4 و02/Task 1 |
| منتصف ليل القاهرة مع غرفة مشغولة أو انتظار قديم | الغرفة تبقى ظاهرة؛ الترحيل للانتظار القديم فقط، دون رسم ثانٍ | 01/Task 2 و02/Task 2 |
| ولي أمر بهوية مصدر مدموجة أو رابط مسحوب | العمليات التشغيلية تحل الهوية المرجعية، والوصول الأسري يظل على الأصل المتحقق | 03/Task 1 و04/Task 2 |
| نتيجة غير موقعة لها رابط ملف معروف | رابط الملف نفسه يعيد فحص أهلية القراءة؛ لا تسريب من إخفاء الواجهة فقط | 02/Task 3 |
| سحب صلاحية أثناء وجود مسودة أو إعادة مفتاح سابق | يمنع الخادم الأمر؛ تبقى فقط المدخلات التي يحق للحساب الاحتفاظ بها | 01/Task 1 و01/Task 4 و04/Task 3 |

## الخطط وترتيبها

1. [المكتب والصلاحيات والبحث](2026-10-13-reception-01-desk.md): الوصول المستقل، تجميع اليوم، البحث، شريط التطبيقات، التسجيل والحضور والحجز؛ يعمل فوق مسارات المال والنتائج الموجودة.
2. [تجهيز الزيارة والمال والنتائج](2026-10-13-reception-02-preparation.md): استكمال الصف، الدفع المقدم، تعديل التسجيل، ترحيل الانتظار، شرط الدخول، والنتائج الخارجية.
3. [طلبات البوابة وحجز الإعادة](2026-10-13-reception-03-requests-tasks.md): طلب قبل اعتماد الموعد، تطبيق المراجعة، وربط المهمة بالموعد في معاملة واحدة.
4. [ملف الطفل والدمج والمراسلات والقبول](2026-10-13-reception-04-patient-services.md): التطبيقات التفصيلية والهوية المرجعية، ثم رحلة القبول الكاملة.

تنفذ بالترتيب. يمكن توزيع اختبارات الواجهة والخادم في ملفات منفصلة داخل مهمة واحدة؛ لا تتوازى تعديلات ملف مشترك أو انتقالات تعتمد على عقد لم يكتمل بعد. كل خطة تعطي برنامجًا قابلًا للاختبار دون تعطيل وظائفه القديمة؛ واجهات الوظائف التي لم يكتمل عقدها لا تعرض نجاحًا صوريًا.

## العقود المشتركة المحسومة

**المسارات:** المكتب `/staff/reception` مع section اختياري `intake|payments|results` للحسابات المحدودة. التطبيقات `/staff/booking-review`، `/staff/assistant-tasks`، `/staff/patient-file`، `/staff/patient-merge`، `/staff/family-messages`. doctor/admin/guardian يحتفظون بمساراتهم الحالية. روابط assistant القديمة dashboard/queue/appointments/patients/results/finance/tasks/chat تتحول إلى التطبيق/القسم الموافق مع سياق الطفل والزيارة؛ الروابط القديمة للطبيب تبقى على صفحاتها.

**تنقل الواجهة:** `ReceptionCapabilities` في `web/src/reception-model.ts` يتضمن `queueRead, queueManage, booking, review, registryRead, registryWrite, intake, captureResults, uploadAttachments, recordPayment, verifyPayment, tasks, merge, messaging, clinicalRead`. كل قيمة مشتقة من Actor فقط. `visits.manage` يدعم قراءة وإدارة الدور القديمة؛ `visits.intake` وحده يملك قائمة تجهيز الحاضرين المحدودة ولا يملك المتوقعين أو إدارة الدور.

**صف اليوم:** النوع Go `ReceptionRow` والنوع TypeScript مطابقان: `{id, kind:'expected'|'visit', patientId, canonicalPatientId, patientName, dob, appointmentId?, visitId?, version, status, slotAt, arrivedAt?, operatingDay, queueOrder?, visitType, priority, source, notes, readiness?}`. المفتاح `appointment:<id>` عندما توجد appointmentId، وإلا `visit:<id>`؛ انتقال المتوقع إلى حاضر لا يضاعف الصف. الشكوى والقياسات لا تأتي في صف تشغيل غير مخول. readiness تعرض حالات تشغيلية؛ تفاصيل المبالغ لا تأتي دون إذن مالي.

**اليوم:** `ReceptionDay = {day,serverNow,nextDayAt,rows,counts:{expected,waiting,inRoom,previous},room,hasMore}`. `nextDayAt` لحظة UTC لبداية يوم القاهرة التالي باستخدام AddDate، لا now+24h. `day` اختياري، وإذا أرسل يجب مساواة يوم القاهرة الحالي؛ زيارة السجل التاريخي تتم من ملف المريض. الصفوف القديمة waiting تحمل operatingDay القديم في مجموعة واضحة؛ الغرفة لا تختفي بالصفحات.

**الصلاحيات الجديدة:** `queue.read` و`queue.manage` و`appointments.review`. لا توسعة تلقائية لحساب قائم. الحساب `*` يشملها، والإدارة تعرضها للمنح الصريح. اعتماد طلب البوابة يتطلب appointments.review **و** appointments.manage؛ حجز مهمة يتطلب tasks.manage **و** appointments.manage. القراءة/القياسات/المال/الملفات تبقى منفصلة.

**الحجز المشترك:** داخل operations تبقى `appointmentInput` وتضاف `reservationOptions{WalkIn bool; ExcludeAppointmentID string}` إلى `reserveTx(ctx context.Context, tx *sql.Tx, bookingActor core.Actor, in appointmentInput, opts reservationOptions) (map[string]any,error)`. تُستخرج من reserve الحالية وتُحدث جميع مستدعيها. BookingActor هو أصل الحجز؛ core.Command Actor هو منفذ الأمر. إنشاء موعد من طلب بوابة يحتفظ بهوية ولي الأمر في actor_id/source، بينما التدقيق يسجل موظف الاعتماد. الحصص والتوفر يُفحصان على الأصل مع استثناء الموعد ذاته عند التعديل.

**الهوية:** `identity.Queryer` يقدم QueryContext/QueryRowContext؛ `identity.CanonicalPatient(ctx context.Context,q Queryer,id string) (string,error)` يستخدم SQL recursive ويعيد sql.ErrNoRows لهوية غير موجودة وErrIdentityCycle لسلسلة بلا مرجع. الحزمة تعتمد stdlib وx/text الموجودة فقط، ولا تستورد core/store. يتحول الخطأ إلى envelope المجال في المستدعي. الحضور المحجوز يحفظ patientId الأصلي للموعد في visit/charge ويستعمل canonicalPatientId لفحص تكرار التشغيل؛ الكتابة السريرية والبوابة تستعمل الأصل الصحيح. حجز staff الجديد يبدأ المرجع؛ حجز guardian يبقى للهوية الأصلية المرتبطة.

**الجسر المالي:** `clinic.VisitPaymentReadiness{ChargeID string; AdjustedMinor,AllocatedMinor,OutstandingMinor int64; Settled bool}`، مع JSON chargeId/adjustedMinor/allocatedMinor/outstandingMinor/settled. `(*clinic.Service).VisitPaymentReadinessTx(ctx context.Context,tx *sql.Tx,visitID string) (VisitPaymentReadiness,error)`؛ `(*clinic.Service).ApplyAppointmentAdvancesTx(ctx context.Context,tx *sql.Tx,appointmentID,visitID string) error`. تُستدعى عبر clinic.New(s.e) داخل معاملة operations القائمة، ولا تنشئ Engine.Command داخليًا. لا import من clinic إلى operations.

**التفضيلات:** `ReceptionPreferences = {version,layout:'split'|'queue'|'appointments'|'bookings-overlay'|'queue-overlay',queueShare:40..65,density:'comfortable'|'compact',columns:string[],views:SavedReceptionView[]}`؛ SavedReceptionView `{id,name,panel:'queue'|'appointments',filters,sort}`. حد 20 عرضًا واسم 80 حرفًا وحجم JSON 32KiB، مفاتيح وفلاتر معتمدة فقط، ولا patientId/أسماء/ملاحظات أو مسودة. PUT يحمل النسخة؛ الخادم يملك userId من الجلسة.

**الفلاتر:** query keys status/visitType/priority/source/search/fromTime/toTime/payment/preparation/sort. status=all|expected|waiting|in_room|post_consultation|previous، priority=all|normal|urgent، payment=all|settled|outstanding|transfer_pending، preparation=all|not_started|incomplete|complete، sort=queue|slot|arrival|name. visitType من الإعدادات أو all، source قيمة تشغيلية محددة بطول 100 حرف كحد أقصى أو all، الوقت HH:mm صالح. البحث الحالي transient ولا يُحفظ في SavedReceptionView. الفلاتر المالية/القياسات لا تقبلها حسابات غير مخولة ويعاد 403، والsort لا يغير ترتيب العمل.

**المسودات والأوامر:** `ReceptionDraft` في reception-state.ts يحمل المفتاح والسياق والمراحل المكتملة والنسخ ومدخلات الأقسام وإجراءات إعادة المحاولة، داخل ref في AppContext فقط. `CommandAttempt = {idempotencyKey,path,method,body,status:'pending'|'uncertain'|'confirmed',result?}`؛ إعادة جسم مطابق تستخدم المفتاح نفسه، وتعديل الجسم ينشئ محاولة أخرى. api الحالية تقبل extraHeaders، لذلك المفتاح يمرر عبرها. تضاف `requestOptions?: {signal?:AbortSignal}` كمعامل سادس مع حفظ توقيع المعاملات الخمسة الحالية.

**نسخ الجداول الجديدة:** كل handler يفحص version باستعلام SQL ثابت ومملوك للوحدة داخل المعاملة؛ لا يمرر اسم جدول من المستخدم إلى core.Version أو SQL. تفضيلات المستخدم تستخدم user_id، والنتائج والطلبات تستخدم id. يرفض stale update بـ409 conflict قبل أي كتابة.

**القراءة والآثار:** GET طلب منتهٍ يعرض effectiveStatus=expired دون كتابة خفية. أوامر الطلب تطبق انتقال expiry مدققًا عند التعامل معه؛ لا scheduler ليلي مطلوب. events جديدة scoped إلى نوع المورد وتكفي لتحديث الصف/طلب/نتيجة دون كشف الجسم أو معرف عنصر مخفي.

## إعداد التنفيذ والتحقق

- [ ] قبل المنتج: مراجعة worktree الحالي والملفات المتسخة، استخدام البيئة المناسبة وفق using-git-worktrees دون إسقاط العمل الموجود، وحفظ مرجع المصدر النهائي للتنفيذ. هذه خطوة تهيئة في أول مهمة، وليست تصريحًا لنقل أو حذف ملفات العيادة.
- [ ] لكل مهمة: اختبار سلوك يفشل أولًا، تنفيذ الحد المطلوب، نجاح الاختبار المختص، مراجعة الفروق؛ commit من قائمة ملفات المهمة فقط عندما يسمح سياق Git بذلك. لا commit إجمالي للشجرة الحالية.
- [ ] بيئة Go: `GOTOOLCHAIN=local`، `CGO_ENABLED=0`، Go 1.27.1. اختبارات المتصفح من web مع `PLAYWRIGHT_BROWSERS_PATH=C:\Users\amrat\AppData\Local\ms-playwright`؛ تستخدم الحزم المقفلة الحالية.
- [ ] مخدم الاختبارات المصطنعة: بناء `go build -o .local/reception-acceptance/clinic-server.exe ./cmd/clinic-server` بعد `npm.cmd run build` داخل web. تشغيل `serve --dev --data-dir .local/reception-acceptance/data --backup-dir .local/reception-acceptance/backups --listen 127.0.0.1:8080` في عملية مملوكة للمهمة وWindowStyle Hidden. يجب أن يكون المنفذ خاليًا أو خدمة اختبار مملوكة لهذه المهمة؛ لا توقف عملية غير معروفة.
- [ ] suites المموهة تعمل على مخدم التطوير/الواجهة حسب fixtures الحالية؛ رحلة clinic.spec.ts تعمل على الخادم المبني والواجهة المضمّنة، وتتحقق من development=true قبل كتابة البيانات. قاعدة كل مشروع Chromium/Firefox/WebKit مستقلة، أو إعادة تشغيل fixtures مصطنعة معروفة دون حذف مسار غير متحقق.
- [ ] آخر مرحلة تشغل `go test ./... -count=1 -timeout=300s` و`go vet ./...`، `npm.cmd run build`، suites المستهدفة عبر المحركات الثلاثة، ثم رحلة مصطنعة كاملة وصور عربية/إنجليزية وفاتح/داكن. سجل الفشل البيئي منفصلًا عن عيب التطبيق.

## مراجعة الخطة والمراحل

تغطية التصميم بعد المراجعة الذاتية:

| مطلب التصميم | المراحل/المهام التي تنفذه |
| --- | --- |
| شريط التطبيقات، الروابط، الصلاحيات، الحسابات المحدودة والتحديث الحي | 01/1–3 |
| لوحتان مستقلتان، الطي والتوسيع وكلا اتجاهي التراكب والفلاتر والعروض المحفوظة | 01/2–3 |
| البحث المباشر والعنوان/التواصل/الأرقام العربية والتشابه والهوية الكاملة | 01/1 و01/4 |
| نافذة تسجيل طفل/حضور/حجز مع السعر والنوع والمصدر والملاحظات وإعادة المحاولة | 01/2 و01/4 و02/4 |
| يوم القاهرة والمتوقعون وإثبات الحضور والدور وترحيل waiting القديم | 01/2–3 و02/2 |
| التجهيز الجزئي والتحصيل المؤجل والمقدم وشروط دخول الغرفة | 02/1–2 و02/4 |
| طلبات الطبيب السابقة والنتائج الخارجية/المرفقات/المراجعة/الظهور | 02/3–4 |
| طلبات البوابة دون hold واعتماد/رفض/إلغاء/انتهاء ونقل الشكوى | 03/1 و03/3 |
| مهام الطبيب والإعادة والموعد المرتبط وتعديل/إلغاء المصدر | 03/2 و03/4 |
| ملف الطفل والزيارة السابقة وروابط guardian والتحقق الحضوري الموجود | 04/1 |
| الدمج والهوية المرجعية والالتزامات والخصوصية | 01/1–2 و04/2 |
| رسائل الأسرة والعضوية والقنوات الحالية | 04/3 |
| RTL/إنجليزي/فاتح/داكن/موبايل/keyboard/conflict/offline/قاعدة قديمة | اختبارات 01–04، والقبول 04/4 |

المراجعة الذاتية تثبت تغطية الخطة واتساق العقود والملفات فقط. لم تُشغّل اختبارات المنتج ولم تُنفّذ خطواته في مرحلة التخطيط.

اعتماد المستخدم في 13 أكتوبر 2026 يخص التصميم المكتوب. هذه الخطة والخطط الأربع التابعة معدّة للمراجعة قبل التنفيذ؛ خطوات المنتج كلها غير منفذة. يُراجع المستخدم أنها تغطي مراده ويختار التنفيذ بمساعدين مع مراجعة لكل مهمة، أو التنفيذ المباشر مع مراجعة نهائية مستقلة.

التوصية: مساعدون لكل مهمة مع مراجعة منفصلة، لأن التغيير يمس صلاحيات وحضورًا ومالًا وهوية، ولأن الحدود المحددة أعلاه تسمح بفحص كل جزء قبل ربطه بما بعده. لا تنشأ محادثات جديدة؛ العمل ضمن هذا الحوار.
