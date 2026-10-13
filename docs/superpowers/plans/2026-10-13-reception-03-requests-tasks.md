# Booking Requests and Follow-up Tasks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** طلبات بوابة معلقة لا تستهلك وقتًا حتى المراجعة، وحجز إعادة مرتبط بمهمة الطبيب دون تكرار.

**Architecture:** operations تملك اعتماد الطلب وحجز المهمة وتستعمل reserveTx السابقة. helper سياسات guardian يعمل على نفس المعاملة عبر dependency يركبها app؛ clinic توفر انتقالات مهمة ضيقة دون الاعتماد العكسي على operations. شاشتا المراجعة والمهام تفتحان نافذة الحجز نفسها بسياق المصدر.

**Tech Stack:** Go/SQLite، React/TypeScript، core.Command/outbox، Playwright الموجود.

**Spec:** [التصميم المعتمد](../specs/2026-10-13-reception-assistance-design.md)، [العقود المشتركة](2026-10-13-reception-assistance.md). Requires: نجاح 01 و02.

## Global Constraints

- PraxisRX، الإصدار 1.0.0، هوية أصلية وروابط guardian محفوظة.
- الوقت يتأكد عند موافقة الاستقبال على طلب البوابة؛ الطلب المنتظر لا يحجز الوقت أو السعة.
- توصية الطبيب لا تتحول تلقائيًا إلى موعد؛ الفشل يبقي المهمة معلقة.
- أوامر AND والتحقق من ربط وسياسات guardian تسبق replay داخل المعاملة. القيود الرئيسية تسري هنا.

## Review Focus

- طلبان لنفس الوقت ينتظران دون hold؛ اعتماد أحدهما لا يعتمد الآخر: Task 1/3.
- سحب الربط/السياسة/نشاط الحساب بين precheck وreplay يمنع الحجز حتى بمفتاح قديم: Task 1.
- اعتماد موظف لا يحول مصدر guardian إلى staff ولا يتجاوز حصص البوابة: Task 1.
- فتح المهمة ليس إكمالًا؛ النقر المكرر/فشل slot لا ينتج موعدين: Task 2/4.
- تعديل/إلغاء توصية الطبيب لا يعيد أمرًا متقادمًا أو يلغي موعدًا بصمت: Task 2/4.

## File Structure

- `internal/operations/booking_requests.go` و`booking_request_authority.go` لدورة الطلب، `task_booking.go` للأمر الذري؛ `internal/clinic/followup_booking.go` لحياة المهمة.
- `web/src/booking-review.tsx`, `assistant-tasks.tsx`, `guardian-booking-requests.tsx` شاشات عرض/اختيار؛ registration-dialog يملك التأكيد المشترك.
- جداول booking_requests، task_appointments، task_booking_history، visit_intake_sources إضافية؛ الماضي المؤكد لا يرحّل إلى pending.

### Task 1: دورة طلب البوابة والاعتماد

**Files:** Create: `internal/operations/booking_requests.go`, `internal/operations/booking_request_authority.go`, `internal/operations/booking_requests_test.go`, `internal/app/booking_request_authority_test.go`. Modify: `internal/store/reception_schema.sql`, `internal/operations/service.go`, `internal/operations/command_authority.go`, `internal/operations/scheduling.go`, `internal/operations/visits.go`, `internal/auth/policies.go`, `internal/app/app.go`, `internal/app/event_projection.go`, `internal/core/messages.go`.

**Interfaces:** `BookingRequest{ID,PatientID,GuardianID,StartAt,VisitType,Priority,ChiefComplaint,Notes,Status,EffectiveStatus,AppointmentID,Reason string; Version int64}`. POST guardian يحمل `{patientId,startAt,visitType,priority,chiefComplaint?,notes?}`؛ GET lists يدعم day/status/patientId وpagination؛ approve `{version,startAt?,reason?}`، reject/cancel `{version,reason}`. `(*auth.Service).GuardianPoliciesAcknowledgedTx(ctx context.Context,tx *sql.Tx,guardianID string) (bool,error)`؛ `(*operations.Service).SetGuardianPolicyCheck(check func(context.Context,*sql.Tx,string)(bool,error))`. app يركب checker قبل Register؛ nil يرفض الاعتماد fail-closed.

- [ ] **اختبارات الفشل:** `TestBookingRequestPendingDoesNotReserveSlotOrCapacity` ينشئ طلبين لنفس الوقت؛ COUNT appointments==0 والslots ما زالت متاحة. `TestBookingRequestApprovalKeepsGuardianQuotaOrigin` يتحقق source guardian وactor_id guardian بينما audit actor staff. `TestBookingRequestConcurrentApprovalOneReservation` نتيجتان لا تتجاوزان موعدًا واحدًا وappointmentId واحدًا.
- [ ] **تشغيل أحمر:** `go test ./internal/operations ./internal/app -run 'TestBookingRequest' -count=1`.
- [ ] **التنفيذ:** new table مع الأصل/الوقت/النوع/شكوى/نسخة وحالات pending/approved/rejected/cancelled/expired. إنشاء/إلغاء guardian يخضع exact bound وهوية صاحب الطلب، staff review قراءته appointments.review؛ اعتماد يتطلب AND appointments.manage. checker الجلسة وbinding/active guardian/policy ومطابقة المصدر والنسخة قبل replay. مرور approval إلى reserveTx بbookingActor guardian يحفظ السعر/المدة/الحدود؛ أي تعارض يبقي pending دون نقل تلقائي.
- [ ] **الانتهاء والقديم:** GET يعرض effectiveStatus expired دون UPDATE. أمر مراجعة/إلغاء pending انتهى ينفذ انتقال expiry مدققًا ويعيد `{request,appointment:null,outcome:'expired'}` بنجاح انتقال الحالة، دون نجاح حجز؛ الواجهة تتعامل مع outcome. الموافقة approved قديمة لا تصبح expired. تعديل/إلغاء approved يجري عبر موعده، ويرى guardian status الموعد. `POST /guardian/appointments` القديم يرفض إنشاء جديد بـ409 booking_review_required، ولا يظل بابًا للحجز المباشر؛ guardian الجديدة تستخدم booking-requests. الحجوزات المؤكدة القديمة تبقى على GET/cancel الحاليين.
- [ ] **نقل الشكوى:** عند الحضور من موعد approved تُحمّل شكوى الطلب إن لم توجد شكوى أحدث، وتكتب visit_intake_sources(visit_id PK,request_id,original_complaint,guardian_id,submitted_at). أي تعديل استقبال يبقي هذه اللقطة ويضيف history. لا يُحضر الطفل عند approve.
- [ ] **أخضر مع authority الحقيقي:** الاختبارات السابقة و`TestBookingRequestRechecksBindingPolicyBeforeReplay`, `TestExpiredBookingRequestCannotCreateAppointment`, `TestLegacyGuardianBookingCannotBypassReview`, `TestApprovedRequestCancellationReleasesAppointment`, `TestGuardianSourceComplaintSurvivesIntakeEdit`. fixtures app.cookies/CSRF/policies تؤكد الجلسة؛ عمليات الاختبار الدنيا تضبط checker true صراحةً ولا تثبت سلطة auth.
- [ ] **مراجعة/commit محدد:** ملفات الوحدة فقط، وفحص outbox للمستخدم الثاني ولصاحب guardian الطلب دون كشف طلب أسرة أخرى.

### Task 2: حجز المهمة وحفظ تاريخ التنسيق

**Files:** Create: `internal/operations/task_booking.go`, `internal/operations/task_booking_test.go`, `internal/clinic/followup_booking.go`, `internal/clinic/followup_booking_test.go`, `internal/app/task_booking_authority_test.go`. Modify: `internal/store/reception_schema.sql`, `internal/operations/service.go`, `internal/operations/scheduling.go`, `internal/clinic/post_tasks.go`, `internal/clinic/service.go`, `internal/clinic/integration.go`، `internal/clinic/clinical_types.go` عند الحاجة لتمييز المهمة الحالية من مصدر متابعة موقع.

**Interfaces:** `clinic.FollowupTask{TaskID,PatientID,VisitID,RecordID,TargetDate,Timeframe,Instructions string; Version int64}`؛ `(*clinic.Service).FollowupTaskTx(ctx,*sql.Tx,taskID string,version int64) (FollowupTask,error)`؛ `CompleteTaskBookingTx(ctx,*sql.Tx,taskID,appointmentID string) error`؛ `ReopenBookingTaskTx(ctx,*sql.Tx,appointmentID,reason string) error`. `POST /staff/tasks/{id}/book` body `{version,startAt,visitType,priority,source?,notes?,capacityOverride?}`؛ returns `{task,appointment}`.

- [ ] **اختبارات الفشل:** `TestTaskBookingAtomicFailureLeavesTaskPending` يحجز slot تعارض؛ task.pending وCOUNT task_appointments==0. `TestTaskBookingReplayReturnsSameAppointment` وسباق مفتاحين يثبت موعدًا واحدًا. `TestTaskBookingRequiresBothPermissionsBeforeReplay` بجلسة app حقيقية، لا OR string.
- [ ] **تشغيل أحمر:** `go test ./internal/operations ./internal/clinic ./internal/app -run 'Test(TaskBooking|FollowupBooking)' -count=1`.
- [ ] **التنفيذ:** operations helper يقرأ pending task، مصدر متابعة signed وصالح بعد خروج الغرفة، ثم reserveTx والربط والانتقال completed في core.Command نفسها. جدول task_appointments يحتفظ links التاريخية مع active flag وunique partial index للمهمة النشطة، task_booking_history يحتفظ بإكمال/إعادة فتح/مراجعة المصدر. لا توافقات طبية جديدة ضمن خطة الاستقبال.
- [ ] **حياة المصدر:** EmitPostTasks يستخرج مهمة تنسيق followup واحدة للمصدر، بدون تكرار postTask صريح مماثل. الموعد الملغى يعيد التنسيق فقط إذا بقيت التوصية صالحة. مصدر استُبدل/أُلغي يولد مهمة مراجعة تربط الموعد القديم والمصدر الجديد، ولا يحذف/يلغي الموعد. completed generic followup يحتاج رابط حجز أو status declined/cancelled مع reason؛ بقية المهام تبقى بسلوكها.
- [ ] **التحقق الأخضر:** `TestFollowupBookingCancellationReopensSameValidTask`, `TestFollowupSourceRevisionCreatesReviewNotDuplicateBooking`, `TestFollowupCancelledSourceCannotReopen`, `TestSignedFollowupAfterRoomExitCreatesOneCoordinationTask`؛ ثم post_tasks/vaccination/task regressions الحالية، لمنع تغيير مصدر أو إكمال مهمة لقاح بغير عقدها.
- [ ] **مراجعة/commit:** helpers تعمل على tx الموجودة؛ لا Engine.Command/Exec أو استيراد operations داخل clinic.

### Task 3: بوابة طلب الموعد وتطبيق المراجعة

**Files:** Create: `web/src/booking-review.tsx`, `web/src/guardian-booking-requests.tsx`, `web/tests/booking-review.spec.ts`, `web/tests/guardian-booking-requests.spec.ts`. Modify: `web/src/reception-model.ts`, `web/src/registration-dialog.tsx`, `web/src/main.tsx`, `web/src/operations.tsx`, `web/src/guardian-home.tsx`, `web/tests/guardian-workspace.spec.ts`, `web/tests/booking-capacity.spec.ts`, `web/src/event-scopes.ts`.

**Interfaces:** `BookingReview({clinic:Row})`، `GuardianBookingRequests({clinic:Row,patientId?:string})`؛ RegistrationDialog يضيف `bookingRequest?:BookingRequest`. هوية المصدر ثابتة عند review؛ onSaved يحمل الموعد المؤكد فقط عندما outcome approved.

- [ ] **اختبارات الفشل:** `guardian submits a request and sees unconfirmed wording`, `reviewer approves only after available slot recheck`, `occupied requested slot keeps pending and offers alternatives`, `expired request cannot be confirmed`, `approved legacy booking remains confirmed and cancellable`؛ assert النص العربي «طلب حجز بانتظار مراجعة العيادة؛ الوقت غير مؤكد».
- [ ] **تشغيل أحمر:** `npm.cmd run test -- tests/booking-review.spec.ts tests/guardian-booking-requests.spec.ts --project=chromium`.
- [ ] **التنفيذ:** guardian booking form يرسل الطلب لا الموعد؛ home/request history تعرض pending/expired/قرار العيادة، والتقويم يتضمن confirmed فقط. review app تعرض الطفل/شكوى/وقت/ملاحظات، فتح modal للمراجعة، رفض/إلغاء بأسباب، اعتماد منفصل. البدائل تحتاج اختيارًا وموافقة تنظيمية موثقة، لا تغيير وقت في background. source guardian يُفرض ولا يبدله الموظف في النموذج.
- [ ] **التحديث والقبول:** request→appointment event يحدّث counters/المكتب والبوابة للمستخدم الثاني. stale version يظهر اختلاف البيانات ولا يمسح الملاحظات. اختبار فشل سياسة/ربط في approval، وعدم وجود appointment عند pending أو expired. ثم suites guardian/booking-capacity وبناء الواجهة.
- [ ] **مراجعة/commit:** تحديث اختبارات guardian التي كانت تتوقع حجزًا مباشرًا إلى العقد المعتمد، مع الاحتفاظ بحصص البوابة وفحصها عند الاعتماد.

### Task 4: تطبيق المهام وفتح حجز الإعادة

**Files:** Create: `web/src/assistant-tasks.tsx`, `web/tests/assistant-tasks.spec.ts`. Modify: `web/src/clinical.tsx`, `web/src/registration-dialog.tsx`, `web/src/reception-model.ts`, `web/src/main.tsx`, `web/src/event-scopes.ts`, `web/src/reception-state.ts`.

**Interfaces:** `AssistantTasks({clinic:Row})`؛ RegistrationDialog يضيف `followupTask?:Row`، ويستخدم tasks/{id}/book بدل appointment POST ثم task.complete. الحقول targetDate/timeframe تأتي من helper/source؛ لا تحويل وصف زمني مبهم إلى تاريخ مزعوم.

- [ ] **اختبارات الفشل:** `followup opens child and target in booking dialog`, `opening task does not complete it`, `booking failure keeps task pending and draft`, `task only staff cannot book but retain other work`, `source revision shows existing appointment for review`.
- [ ] **تشغيل أحمر:** `npm.cmd run test -- tests/assistant-tasks.spec.ts --project=chromium`.
- [ ] **التنفيذ:** فلاتر kind/status/المستحق/المتأخر/الطفل/history مع pagination، شارات مصدر الطبيب والزيارة والتاريخ. followup button يفتح نافذة مكتملة السياق وينفذ الأمر الذري. بقية task completion/vaccine constraints تستعمل المكونات الحالية دون نقلها إلى حجز. مسودة المهمة والموعد المرتبط تبقى عند التبديل للإدارة أو وصول حدث.
- [ ] **التحقق الأخضر:** tests مع تسجيل mutations: لا task.complete أو appointments POST مستقلين لحجز إعادة؛ فقط tasks/{id}/book مرة واحدة لكل attempt. إلغاء موعد/تغيير source ينعكس في same task/history. build وسلوك مهام الغرفة القديمة.
- [ ] **مراجعة/commit:** التطبيقات الجديدة وسياقها فقط، مع تحقق أن الطبيب لا يتغير تصميم مساحته.
