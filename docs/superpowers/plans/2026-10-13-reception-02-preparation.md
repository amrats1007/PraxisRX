# Visit Preparation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** استكمال الشكوى والقياسات والتحصيل والنتائج من صف الانتظار، وفرض الجاهزية الحقيقية عند دخول الغرفة.

**Architecture:** helpers مالية صغيرة تعمل على المعاملة القائمة، metadata إضافية للزيارة، ومسار مستقل للنتائج الخارجية. الواجهة تفتح نفس نافذة التجهيز وتحافظ على النسخة والمسودة؛ الخادم يعيد فحص الجاهزية والدور والغرفة.

**Tech Stack:** Go/SQLite، React/TypeScript، vault والملفات والledger الحالي، Playwright.

**Spec:** [التصميم المعتمد](../specs/2026-10-13-reception-assistance-design.md)، [العقود المشتركة](2026-10-13-reception-assistance.md). Requires: نجاح خطة 01.

## Global Constraints

- PraxisRX والإصدار 1.0.0؛ بيانات أصلية ومعرفات وقيود مالية محفوظة.
- استكمال تسوية رسوم هذه الزيارة والبيانات المطلوبة قبل دخول الغرفة. النتائج الاختيارية لا تمنع الدخول.
- المراجعة والتوقيع بـ clinical.sign؛ الالتقاط results.capture أو clinical.write، والملفات attachments.upload.
- الفحص الجزئي قابل للحفظ؛ لا قياس صفر بدل معلومة مفقودة. العقود والقيود الرئيسية تسري هنا.

## Review Focus

- رصيد مقدم واحد لا يُربط بما يفوق المتاح لعدة مواعيد ولا يُعاد إصدار الدفعة: Task 1.
- Refund/adjustment/تحويل غير متحقق لا يعطي جاهزية خاطئة: Task 1/2.
- الغرفة عند منتصف الليل/ترحيل انتظار قديم تحفظ الحضور الأصلي والرسم: Task 2.
- رابط نتيجة خارجية لا يُقرأ عبر مستند عام أو إثبات تحويل أو PDF قبل التأهيل: Task 3.
- تحديث حي/تعارض نسخة أثناء كتابة التجهيز لا يمحو المدخلات أو يعطي نجاحًا مبكرًا: Task 4.

## File Structure

- `internal/clinic/reception_finance.go` رصيد رسوم الزيارة وربط المقدم؛ `internal/operations/visit_registration.go` تعديل التسجيل والترحيل؛ `internal/clinic/external_results.go` الالتقاط/الإصدارات/المراجعة.
- `web/src/visit-preparation.tsx`, `visit-intake.tsx`, `visit-payments.tsx`, `visit-results.tsx`, `external-result-form.tsx`: أجزاء نافذة واحدة، دون نسخ صفحة clinical/finance كاملة.
- إضافات DDL في reception_schema.sql؛ ربط الملفات في app/files.go والظهور في clinic/documents/events.

### Task 1: المقدم وميزان رسوم الزيارة

**Files:** Create: `internal/clinic/reception_finance.go`, `internal/clinic/reception_finance_test.go`, `internal/app/reception_finance_test.go`. Modify: `internal/store/reception_schema.sql`, `internal/clinic/service.go`, `internal/clinic/allocations.go`, `internal/clinic/finance.go`, `internal/clinic/integration.go`, `internal/operations/visits.go`, `internal/operations/reception_day.go`. Test: `internal/clinic/allocations_test.go`, `internal/clinic/financial_summary_test.go`.

**Interfaces:** VisitPaymentReadinessTx وApplyAppointmentAdvancesTx في الرئيسية. `(*clinic.Service).AdjustConsultationTx(ctx context.Context,tx *sql.Tx,visitID string,amountMinor int64,reason string) (map[string]any,error)` يستخرج append adjustment الحالية؛ لا يبدأ أمرًا. `POST /staff/appointments/{id}/advance-payments` يحمل `{paymentId,amountMinor,reason}`، ويعيد `{id,appointmentId,paymentId,amountMinor,state,version}`. رابط لا عملية إصدار دفعة جديدة.

- [ ] **اختبارات الفشل:** `TestVisitReadinessUsesAllocatedConsultationCharge` يثبت unpaid مع رصيد عام 10000 غير مخصص، وsettled بعد تخصيص 10000، وunpaid مع pending transfer. `TestAdvanceLinkDoesNotIssuePayment` يثبت COUNT payments لا يتغير. `TestAdvancePledgesCannotExceedUsableCredit` يربط 6000 ثم يرفض 5000 من دفعة 10000، بما فيها طلبان متزامنان.
- [ ] **تشغيل أحمر:** `go test ./internal/clinic ./internal/app -run 'Test(VisitReadiness|Advance)' -count=1`.
- [ ] **التنفيذ:** جدول appointment_advances له id، appointment_id/payment_id، amount_minor، state held|allocated|released، version، actor/time/reason. ربط held يقيد إجمالي التخصيصات/الوعود إلى net usable payment؛ التخصيص اليدوي لا يستهلك رصيدًا محجوزًا لآخر. عند الحضور، تحرير الوعود وإضافة allocations عادية في نفس معاملة الحضور؛ excess يبقى رصيدًا حقيقيًا. Refund/adjustment/cancel يُحدث الروابط وسببها وتاريخ انتقالها دون تعديل payment/charge الأصلي، ويحدث readiness/أحداث المواعيد.
- [ ] **الجاهزية:** حساب original consultation charge مع تعديلاته/net allocations، صفر السعر settled بدون payment وهمية. كاش readiness لا يصبح مصدر سلطة. projection صف الانتظار دون إذن مالي يحمل settled/status فقط؛ مبالغ charge/allocations حسب التصريح.
- [ ] **اختبارات إضافية/أخضر:** `TestAdvanceAttendanceAllocatesExactlyOnce`, `TestAdvanceRefundReducesPledgeAndReadiness`, `TestAdvanceCancellationReleasesOnlyPledge`, `TestZeroPriceVisitRequiresNoReceipt`, `TestAdvanceStalePermissionReplayRejected` بجلسة app فعلية. `go test ./internal/clinic ./internal/operations ./internal/app -run 'Test(.*Allocation|.*Advance|.*Financial|.*Readiness)' -count=1`.
- [ ] **مراجعة/commit:** ملفات المهمة فقط؛ assertions على ledger كامل وحالات التزامن، لا مقارنة balance الأسرة لتقرير دفع زيارة.

### Task 2: التسجيل والترحيل وشرط الدخول

**Files:** Create: `internal/operations/visit_registration.go`, `internal/operations/visit_registration_test.go`, `internal/operations/room_readiness_test.go`. Modify: `internal/operations/visits.go`, `internal/operations/queue.go`, `internal/operations/reception_day.go`, `internal/core/messages.go`, `internal/clinic/integration.go`، اختبارات دخول الغرفة الحالية.

**Interfaces:** `VisitRegistrationInput{Version int64; VisitType,Priority,Source,Notes,Reason string; PriceAdjustmentMinor *int64}`. `POST /staff/visits/{id}/registration` يأخذ العقد ويعيد Visit مع registration؛ PriceAdjustmentMinor تغيير صريح يطابق الفرق المطلوب لا إعادة كتابة السعر. `POST /staff/visits/{id}/carry-forward` يأخذ `{version,reason}`. RoomEntry توقيعه العام يبقى كما هو.

- [ ] **اختبارات الفشل:** `TestRegistrationEditRequiresWaitingVersionAndFinancialConsent` يرفض stale/post-entry وفرق سعر دون payments.record وتأكيد الفرق؛ يبقى الرسم القديم وتضاف adjustment فقط. `TestCarryForwardOnlyPriorWaiting` يرفض in_room/post_consultation/cancelled/نفس اليوم، ويحفظ arrived_at وCOUNT charges==1. `TestRoomEntryRechecksPaymentTurnAndOperatingDay` يرفض unpaid/non-head/يوم قديم دون ترحيل حتى لو الواجهة قالت ready.
- [ ] **تشغيل أحمر:** `go test ./internal/operations -run 'Test(RegistrationEdit|CarryForward|RoomEntryRechecks)' -count=1`.
- [ ] **التنفيذ:** الأذونات queue.manage أو visits.manage، وجميع شروط AND المالية قبل Command وقبل replay. تعديل النوع قبل الدخول يعيد snapshot متطلبات النوع الجديد ويحتفظ بالقديم في history؛ قياسات موجودة صالحة لا تمحى، والنواقص الجديدة ظاهرة. source/notes/operatingDay في sidecar؛ increments على visits.version. تغيير موعد حضر لا يغير start/end التاريخيين للحجز.
- [ ] **الترتيب والدخول:** autoOrderWaiting يعزل cohort يوم التشغيل الحالي ويعرض القديم منفصلًا. carry-forward يضيف waiting القديم آخر الدور الحالي بفعل وسبب موثقين. RoomEntry في معاملة واحدة: waiting، operatingDay الحالي، أول الدور، مطلوب القياسات، settled charge، غرفة فارغة. erreurs المجال `visit_payment_incomplete`, `visit_not_next`, `visit_operating_day_mismatch` مع نص عربي/إنجليزي واضح؛ معلومات النواقص من endpoint مخول وليست تسريبًا عامًا. RoomExit لا يتقيد باليوم الحالي.
- [ ] **التحقق الأخضر:** الاختبارات أعلاه و`TestMidnightOccupiedRoomCanExitWithoutCarryForward` وسباق دخولين. أعد اختبارات الفصل بين التوقيع والخروج والمهام؛ fixtures التي كانت تدخل دون دفع يجب أن تنشئ وتسوي رسمًا حقيقيًا، لا تعطيل الشرط للاختبارات.
- [ ] **مراجعة/commit:** الملفات فقط؛ تحقق أن مسار الطبيب يستدعي نفس RoomEntry ويستقبل الحالة الواضحة دون إعادة تصميم مساحته.

### Task 3: النتائج الخارجية وقراءة الملفات

**Files:** Create: `internal/clinic/external_results.go`, `internal/clinic/external_results_test.go`, `internal/app/external_result_files_test.go`. Modify: `internal/store/reception_schema.sql`, `internal/clinic/service.go`, `internal/clinic/clinical_types.go`, `internal/clinic/command_authority.go`, `internal/clinic/finance.go`, `internal/app/files.go`, `internal/app/app.go`, `internal/app/event_projection.go`, `internal/documents/timeline.go`, `internal/documents/service.go`, `internal/core/messages.go`.

**Interfaces:** `ExternalResult{ID,PatientID,VisitID,Name,Category,TestDate,Source,Provider,Status,RecordID,SourceID string; Result json.RawMessage; Version int64; AttachmentIDs []string}`. GET/POST `/staff/external-results`, GET detail، POST `{id}/correct` `{version,result,reason,...metadata}`، POST `{id}/review` `{version,restricted}`؛ guardian read مؤهل فقط. Multipart upload يضيف externalResultId اختياريًا ويربط عبر external_result_files(attachment_id UNIQUE,external_result_id)، دون ALTER attachments.

- [ ] **اختبارات الفشل:** `TestExternalResultCaptureNeedsNoDoctorOrder` يقبل results.capture ويرفض إنشاء test-order لنفس الحساب. `TestExternalResultReviewSignsOnceAndCorrectionRestartsReview` يحفظ ancestry/reason، وينتج captured جديدة. `TestExternalResultDirectFileAndPDFRequireReviewedSignedEligibility` يفحص القائمة/detail/attachment/download/issued documents لطرف مخول وغير مخول.
- [ ] **تشغيل أحمر:** `go test ./internal/clinic ./internal/app ./internal/documents -run 'TestExternalResult' -count=1`.
- [ ] **التنفيذ:** جداول external_results وexternal_result_files، version ثابت الاستعلام. captured يرتبط بسجل draft kind `external_test_result` لا يصنع order. review بـ clinical.sign يوقع النسخة الدقيقة ويغير reviewed_signed في نفس المعاملة؛ restriction تغييره يحتاج clinical.restrict مثل النتائج الحالية. corrected ancestor immutable، وتصحيح الموقع يحفظ توقيعه التاريخي ويعيد الرؤية المؤهلة بحسب سياسة الأسلاف والمراجعة.
- [ ] **منع تجاوز المسار:** generic create/sign/revise/finalize لا ينشئ أو يوقع external_test_result خارج workflow؛ أضف النوع لاستثناء finalize من draft selection وUPDATE. visibleRecord/guardianRecordVisibility/documents/print/fileScope كلها تتحقق من النتيجة الأصلية والهوية exact/restrictions. GET ملف لا يعتمد على canonical link وحده.
- [ ] **استثناء الإثبات المالي:** finance.transferReport وfileScope proof لا يعدان مرفق external_result_files ملفًا unlinked؛ NOT EXISTS ثابت على الرابط الخارجي مع اختبار `TestExternalResultCannotBeTransferProof` بحساب payments.verify فقط. إضافة ملف وتصحيحه تسجل حدثًا مدققًا، وإشارات guardian تخفي ID النتيجة غير المؤهلة. اختبارات revoke-binding أثناء replay/download تستعمل fileFixture الحقيقي.
- [ ] **التحقق الأخضر:** suites الخارجية ثم results/files/upload PDF الحالية؛ limits النوع/الحجم وvault ACL لا تتغير. مراجعة/commit محدد.

### Task 4: نافذة استكمال قبل الكشف

**Files:** Create: `web/src/visit-preparation.tsx`, `web/src/visit-intake.tsx`, `web/src/visit-payments.tsx`, `web/src/visit-results.tsx`, `web/src/external-result-form.tsx`, `web/tests/reception-preparation.spec.ts`, `web/tests/reception-results.spec.ts`. Modify: `web/src/registration-dialog.tsx`, `web/src/reception-queue.tsx`, `web/src/reception-model.ts`, `web/src/reception-state.ts`, `web/src/event-scopes.ts`, `web/src/finance.tsx`, `web/src/clinical.tsx`, `web/src/communication.tsx`, `web/src/operations.tsx`.

**Interfaces:** `VisitPreparation({clinic:Row,visit:ReceptionRow,onClose:()=>void})`؛ `VisitIntake({visitId:string,draftKey:string})`؛ `VisitPayments({patientId:string,visitId?:string,appointmentId?:string,clinic:Row,draftKey:string})`؛ `VisitResults({patientId:string,visitId?:string,draftKey:string})`؛ `ExternalResultForm({patientId:string,visitId?:string,result?:ExternalResult,onSaved:()=>void})`. طلب النتيجة القائمة يستخدم Tests/Attachments بعد استخراج واجهة capture دون أمر إنشاء طبيب.

- [ ] **اختبارات الفشل:** `row preparation allows partial save then completion`, `unverified transfer is not paid`, `live intake keeps edited version`, `optional external result never blocks room entry`, `pending result cannot be signed by receptionist`, `payment and result only sections retain register and work queues`؛ request log لا clinical.read ممنوعة.
- [ ] **تشغيل أحمر:** `npm.cmd run test -- tests/reception-preparation.spec.ts tests/reception-results.spec.ts --project=chromium`.
- [ ] **التنفيذ:** زر صف حاضر يفتح هوية/تسجيل، intake مطلوب/اختياري، التحصيل، نتائج الطبيب/external. reuse المالية: cash/register/transfer verification/allocations/refund request تظل في حدود الصلاحية. كل جزء يحمل نسخه ومفتاحه؛ بعد save يتحدث الصف من الخادم وتبقى الأقسام الأخرى. عرض شكاوى المصدر/سجل تعديلها محفوظ. تغيير النسخة أثناء التحرير يتطلب مراجعة واضحة، لا تغيير version تلقائيًا.
- [ ] **الدخول:** readiness badges بالنص، توضيح نواقص البيانات والدفع والدور والغرفة؛ button يعيد الأمر للخادم ويعرض فشله دون انتقال وهمي. حفظ الملف والقياسات منفصل عن دخول الغرفة؛ ملفات اختيارية بلا التزام رفع.
- [ ] **التحقق الأخضر:** suites المختصة ثم build؛ تجربة request lost/retry لمفتاح التحصيل، mobile modal internal scroll/focus/Escape، العربية/الإنجليزية وحقول الوحدة والوقت، نتيجة مسندة لهوية المصدر المدموجة. مراجعة/commit الملفات فقط.
