import { useState } from "react";
import { list, type Row } from "./api";
import { Field, money, useApp, useResource } from "./ui";
import Modal from "./modal";
import {
  type ReceptionRow,
  receptionCapabilities,
  receptionLabel,
  receptionFinanceAccess,
  receptionAge,
  receptionPatientReference,
  receptionVisitActionPermissions,
  type ReceptionVisitAction,
} from "./reception-model";
import { RegistrationDialog } from "./registration-dialog";
import { PreparationForm } from "./visit-preparation-form";
import { VisitIntake } from "./visit-intake";
import { VisitPayments } from "./visit-payments";
import {
  VisitPaymentChoice,
  type VisitPaymentMode,
  type VisitTransferType,
} from "./visit-payment-choice";
import { isReceptionAttemptRunning } from "./reception-command";
import { VisitResults } from "./visit-results";
import { PatientIdentity } from "./patient-search";
export function VisitPreparation({
  clinic,
  visit,
  focus,
  onClose,
}: {
  clinic: Row;
  visit: ReceptionRow;
  focus?: ReceptionVisitAction;
  onClose: () => void;
}) {
  const { actor, lang, receptionAccessPending, receptionDrafts } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    can = (p: string) => !!actor?.permissions.some((x) => x === "*" || x === p),
    [identity, setIdentity] = useState(false),
    [paymentMode, setPaymentMode] = useState<VisitPaymentMode>("later"),
    [transferType, setTransferType] = useState<VisitTransferType>("instapay"),
    [choiceRevision, setChoiceRevision] = useState(0),
    [saveTarget, setSaveTarget] = useState<HTMLElement | null>(null),
    [roomTarget, setRoomTarget] = useState<HTMLElement | null>(null);
  const eligible = [
    "queue.read",
    "queue.manage",
    "visits.manage",
    "visits.intake",
    "results.capture",
    "payments.record",
    "payments.verify",
    "refunds.request",
    "refunds.approve",
    "refunds.execute",
    "reports.read",
    "clinical.read",
    "clinical.write",
  ].some(can);
  const r = useResource<Row>(
    !receptionAccessPending && eligible && visit.visitId
      ? "/staff/reception/visits/" +
          encodeURIComponent(visit.visitId) +
          "/preparation"
      : null,
  );
  const current = (r.data?.visit || visit) as ReceptionRow,
    key = "preparation:" + visit.visitId,
    ready = r.data?.visit.readiness;
  const sources = Array.from(
    new Set(
      [
        "walk-in",
        "phone",
        "guardian",
        "staff",
        "doctor-followup",
        current.source,
        receptionDrafts.current[key]?.sections.registrationFinancial?.source,
        receptionDrafts.current[key]?.sections.registration?.source,
      ].filter(
        (value): value is string => typeof value === "string" && !!value,
      ),
    ),
  );
  const patient = useResource<Row>(
    c.registryRead && !receptionAccessPending
      ? "/staff/patients/" + encodeURIComponent(current.patientId)
      : null,
  );
  const paymentChoiceLocked = () =>
    ["payment.record", "transfer.report"].some((stage) => {
      const attempt = receptionDrafts.current[key]?.attempts[stage];
      return (
        attempt &&
        (attempt.status === "uncertain" || isReceptionAttemptRunning(attempt))
      );
    });
  const show = (section: ReceptionVisitAction) => !focus || focus === section;
  const measurementsOnly = focus === "measurements";
  const intakeForm = (
    <VisitIntake
      visitId={current.visitId!}
      draftKey={key}
      formId={"reception-intake-" + current.visitId}
      submitTarget={saveTarget}
      measurementsOnly={measurementsOnly}
    />
  );
  const titles: Record<ReceptionVisitAction, [string, string]> = {
    measurements: ["الشكوى والقياسات", "Complaint and measurements"],
    results: ["نتائج الفحوصات", "Test results"],
    refund: ["استرداد", "Refund"],
    cancel: ["إلغاء الزيارة", "Cancel visit"],
    edit: ["تعديل الزيارة", "Edit visit"],
  };
  if (
    receptionAccessPending ||
    !eligible ||
    (focus && !receptionVisitActionPermissions(actor)[focus])
  )
    return null;
  return (
    <Modal
      id="reception-preparation-dialog"
      title={
        focus
          ? titles[focus][ar ? 0 : 1]
          : ar
            ? "استكمال بيانات قبل الكشف"
            : "Complete pre-visit details"
      }
      subtitle={
        measurementsOnly
          ? undefined
          : focus
            ? current.patientName
            : ar
              ? "مراجعة المريض والتسجيل والتجهيز في نافذة واحدة"
              : "Review the patient, registration and preparation in one window"
      }
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={onClose}
    >
      <div
        className="visit-preparation"
        key={actor?.id + ":" + actor?.permissions.join(",")}
      >
        {!measurementsOnly && (
          <>
            <div className="reception-dialog-identity">
              {patient.data ? (
                <PatientIdentity patient={patient.data} />
              ) : (
                <>
                  <strong>{current.patientName}</strong>
                  <bdi dir="ltr">{receptionPatientReference(current)}</bdi>
                  <span>
                    {current.dobEstimated ? "≈ " : ""}
                    {receptionAge(current.dob, current.operatingDay, lang)}
                  </span>
                </>
              )}
            </div>
            {current.patientId !== current.canonicalPatientId && (
              <p>
                {ar
                  ? "الزيارة مرتبطة بملف المصدر قبل دمج الهوية؛ تبقى البيانات على مصدرها الأصلي."
                  : "This visit retains its original source record after identity merging."}
              </p>
            )}
            <details>
              <summary>
                {ar ? "معرّف المريض الحالي" : "Current patient identifier"}
              </summary>
              <bdi dir="ltr">{receptionPatientReference(current)}</bdi>
              <button
                type="button"
                disabled={receptionPatientReference(current) === "—"}
                onClick={() =>
                  void navigator.clipboard.writeText(
                    receptionPatientReference(current),
                  )
                }
              >
                {ar ? "نسخ المعرّف" : "Copy identifier"}
              </button>
              {current.patientId !== current.canonicalPatientId && (
                <p>
                  {ar ? "الملف المرجعي" : "Canonical record"}:{" "}
                  <bdi dir="ltr">
                    {receptionPatientReference({
                      patientNumber: current.canonicalPatientNumber,
                    })}
                  </bdi>
                </p>
              )}
            </details>
            <p>
              {ar ? "يوم التشغيل" : "Operating day"}: {current.operatingDay} ·{" "}
              {ar ? "الدور" : "Queue"}: {current.queueOrder ?? "—"} ·{" "}
              {receptionLabel(current.status, lang)}
            </p>
            {current.priority === "urgent" && (
              <p>
                {ar ? "عاجل — يحتفظ بالدور" : "Urgent — queue order retained"}
              </p>
            )}
            {ready && (
              <div className="reception-counts">
                <span data-readiness={ready.paymentStatus}>
                  {ready.paymentStatus === "unavailable"
                    ? ar
                      ? "تحتاج الرسوم إلى مراجعة مالية"
                      : "Financial readiness unavailable — financial review required"
                    : ready.paymentStatus === "settled"
                      ? ar
                        ? "تمت تسوية رسوم الزيارة"
                        : "Visit fee settled"
                      : ar
                        ? "رسوم الزيارة غير مكتملة"
                        : "Payment outstanding"}
                </span>
                <span data-readiness={ready.preparationStatus}>
                  {ready.preparationStatus === "complete"
                    ? ar
                      ? "التجهيز مكتمل"
                      : "Preparation complete"
                    : ready.preparationStatus === "not_started"
                      ? ar
                        ? "لم يبدأ التجهيز"
                        : "Preparation not started"
                      : ar
                        ? "التجهيز غير مكتمل"
                        : "Preparation incomplete"}
                </span>
                {ready.hasPendingTransfer && (
                  <span data-readiness="transfer_pending">
                    {ar
                      ? "تحويل ينتظر التحقق"
                      : "Transfer awaiting verification"}
                  </span>
                )}
              </div>
            )}
          </>
        )}
        {r.error && <p role="alert">{r.error}</p>}
        {show("edit") && c.registryWrite && (
          <button onClick={() => setIdentity(true)}>
            {ar ? "الهوية والتسجيل" : "Identity and registration"}
          </button>
        )}
        {show("edit") &&
          c.queueManage &&
          current.status === "waiting" &&
          r.data && (
            <details className="reception-preparation-registration" open>
              <summary>
                {ar ? "تعديل تسجيل الزيارة" : "Edit visit registration"}
              </summary>
              <PreparationForm
                draftKey={key}
                stage={
                  can("payments.record")
                    ? "visit.registration.financial"
                    : "visit.registration"
                }
                section={
                  can("payments.record")
                    ? "registrationFinancial"
                    : "registration"
                }
                version={current.version}
                initial={{
                  visitType: current.visitType,
                  priority: current.priority,
                  source: current.source,
                  notes: current.notes,
                }}
                path={"/staff/visits/" + current.visitId + "/registration"}
                label={ar ? "حفظ التسجيل" : "Save registration"}
                onSaved={() => r.reload()}
                body={(v) => ({
                  version: v.__version,
                  visitType: v.visitType,
                  priority: v.priority,
                  source: v.source,
                  notes: v.notes || "",
                  reason: v.reason,
                  ...(v.priceAdjustmentMinor !== "" &&
                  v.priceAdjustmentMinor !== undefined
                    ? { priceAdjustmentMinor: Number(v.priceAdjustmentMinor) }
                    : {}),
                })}
              >
                <Field
                  name="visitType"
                  label={ar ? "نوع الزيارة" : "Visit type"}
                  required
                  options={list(clinic.visitTypes).map((x) => ({
                    value: x.id,
                    label: x[ar ? "nameAr" : "nameEn"],
                  }))}
                />
                <Field
                  name="priority"
                  label={ar ? "الأولوية" : "Priority"}
                  options={[
                    { value: "normal", label: ar ? "عادي" : "Normal" },
                    { value: "urgent", label: ar ? "عاجل" : "Urgent" },
                  ]}
                />
                <Field
                  name="source"
                  label={ar ? "المصدر" : "Source"}
                  options={sources.map((value) => ({
                    value,
                    label: receptionLabel(value, lang),
                  }))}
                  required
                />
                <Field
                  name="notes"
                  label={ar ? "ملاحظات التسجيل" : "Registration notes"}
                  type="textarea"
                />
                <Field
                  name="reason"
                  label={
                    ar ? "سبب تعديل التسجيل" : "Registration change reason"
                  }
                  required
                />
                {can("payments.record") && (
                  <details className="wide">
                    <summary>
                      {ar
                        ? "مراجعة فرق رسوم الزيارة"
                        : "Review visit fee difference"}
                    </summary>
                    <p>
                      {ar
                        ? "قيمة الرسوم الحالية بعد التعديلات"
                        : "Current adjusted fee"}
                      : {money(r.data.payment?.adjustedMinor, lang)}.{" "}
                      {ar
                        ? "تغيير النوع أو الأولوية قد يتطلب تأكيد فرق السعر بالإشارة؛ اتركه فارغًا للتعديلات الوصفية."
                        : "Type or priority changes may require explicit signed price difference in minor units. Leave blank for metadata edits."}
                    </p>
                    <Field
                      name="priceAdjustmentMinor"
                      label={
                        ar
                          ? "فرق السعر المؤكد بالقروش"
                          : "Confirmed price difference (minor units)"
                      }
                      type="number"
                      step="1"
                    />
                  </details>
                )}
              </PreparationForm>
              <details>
                <summary>
                  {ar ? "ترحيل زيارة منتظرة" : "Carry forward a waiting visit"}
                </summary>
                <PreparationForm
                  draftKey={key}
                  stage="visit.carry"
                  section="carry"
                  version={current.version}
                  path={"/staff/visits/" + current.visitId + "/carry-forward"}
                  label={
                    ar
                      ? "ترحيل المنتظر إلى اليوم"
                      : "Carry waiting visit to today"
                  }
                  body={(v) => ({ version: v.__version, reason: v.reason })}
                  onSaved={() => r.reload()}
                >
                  <Field
                    name="reason"
                    label={ar ? "سبب الترحيل" : "Carry-forward reason"}
                    required
                  />
                </PreparationForm>
              </details>
            </details>
          )}
        {show("edit") &&
          c.queueManage &&
          current.status === "waiting" &&
          r.data && (
            <details className="reception-preparation-queue" open>
              <summary>
                {ar ? "ترتيب الانتظار يدويًا" : "Manual queue order"}
              </summary>
              <PreparationForm
                draftKey={key}
                stage="visit.queue"
                section="queue"
                version={current.version}
                initial={{ queueOrder: String(current.queueOrder || 1) }}
                path={"/staff/visits/" + current.visitId + "/queue"}
                label={ar ? "حفظ ترتيب الانتظار" : "Save queue order"}
                body={(v) => ({
                  version: v.__version,
                  queueOrder: Number(v.queueOrder),
                  reason: v.reason,
                })}
                onSaved={() => r.reload()}
              >
                <Field
                  name="queueOrder"
                  label={ar ? "الموضع في الدور" : "Queue position"}
                  type="number"
                  min={1}
                  required
                />
                <Field
                  name="reason"
                  label={ar ? "سبب تعديل الدور" : "Queue change reason"}
                  required
                />
              </PreparationForm>
            </details>
          )}
        {show("cancel") &&
          c.queueManage &&
          r.data &&
          (!focus || current.status === "waiting") && (
            <details
              className="reception-preparation-cancel"
              open={focus === "cancel" || undefined}
            >
              <summary>{ar ? "إلغاء الحضور" : "Cancel attendance"}</summary>
              <PreparationForm
                draftKey={key}
                stage="visit.cancel"
                section="cancel"
                version={current.version}
                path={"/staff/visits/" + current.visitId + "/cancel"}
                label={
                  ar ? "تأكيد إلغاء الحضور" : "Confirm attendance cancellation"
                }
                body={(v) => ({ version: v.__version, reason: v.reason })}
                onSaved={() => onClose()}
              >
                <Field
                  name="reason"
                  label={ar ? "سبب إلغاء الحضور" : "Cancellation reason"}
                  required
                />
              </PreparationForm>
            </details>
          )}
        {focus === "cancel" && current.status !== "waiting" && (
          <p role="status">
            {ar
              ? "إلغاء الزيارة متاح للمرضى في الانتظار فقط."
              : "Only waiting visits can be cancelled."}
          </p>
        )}
        {!focus && receptionFinanceAccess(actor) && (
          <div className="registration-price">
            <div>
              <small>{ar ? "رسوم الكشف" : "Visit fee"}</small>
              <strong>
                {r.data?.payment?.adjustedMinor == null &&
                ready?.payment?.adjustedMinor == null
                  ? ar
                    ? "تحتاج الرسوم إلى مراجعة مالية"
                    : "Visit fee needs financial review"
                  : money(
                      r.data?.payment?.adjustedMinor ??
                        ready?.payment?.adjustedMinor,
                      lang,
                    )}
              </strong>
            </div>
            <VisitPaymentChoice
              mode={paymentMode}
              transferType={transferType}
              disabled={!c.recordPayment || paymentChoiceLocked()}
              onModeChange={(mode) => {
                if (!paymentChoiceLocked()) setPaymentMode(mode);
                else setChoiceRevision(choiceRevision + 1);
              }}
              onTransferTypeChange={(type) => {
                if (!paymentChoiceLocked()) setTransferType(type);
                else setChoiceRevision(choiceRevision + 1);
              }}
            />
          </div>
        )}
        {show("measurements") &&
          (c.intake || c.clinicalRead) &&
          (measurementsOnly ? (
            intakeForm
          ) : (
            <details className="registration-intake-details" open>
              <summary>
                {ar
                  ? "الشكوى والبيانات قبل الكشف"
                  : "Complaint and pre-visit details"}
                <span className="reception-dialog-pill pending">
                  {ar ? "حسب المطلوب للكشف" : "Visit requirements"}
                </span>
              </summary>
              {intakeForm}
            </details>
          ))}{" "}
        {show("refund") && receptionFinanceAccess(actor) && (
          <VisitPayments
            patientId={current.patientId}
            visitId={current.visitId}
            clinic={clinic}
            draftKey={key}
            preferredMethod={paymentMode}
            preferredTransferType={transferType}
            collapseAdministration
            refundOnly={focus === "refund"}
          />
        )}{" "}
        {show("results") &&
          (c.captureResults || c.clinicalRead || can("clinical.sign")) && (
            <details
              className="registration-results-details"
              open={focus === "results" || undefined}
            >
              <summary>
                {ar
                  ? "نتائج الفحوصات والمرفقات"
                  : "Test results and attachments"}
                <span className="reception-dialog-pill">
                  {ar ? "اختياري" : "Optional"}
                </span>
              </summary>
              <VisitResults
                patientId={current.patientId}
                visitId={current.visitId}
                draftKey={key}
              />
            </details>
          )}
        {!focus && (
          <p>
            {ar
              ? "الدخول يتأكد من الخادم: البيانات المطلوبة وتسوية الرسوم والدور ويوم التشغيل وخلو الغرفة. النتائج اختيارية."
              : "Server entry checks required intake, settlement, queue turn, operating day and room availability. Results are optional."}
          </p>
        )}
        {!focus && c.queueManage && current.status === "waiting" && r.data && (
          <PreparationForm
            formId={"reception-room-" + current.visitId}
            submitTarget={roomTarget}
            draftKey={key}
            stage="visit.room"
            section="room"
            version={current.version}
            path={"/staff/visits/" + current.visitId + "/room-entry"}
            label={ar ? "دخول الغرفة" : "Enter room"}
            body={(v) => ({ version: v.__version })}
            onSaved={() => r.reload()}
          >
            <span />
          </PreparationForm>
        )}
        {!focus && c.queueManage && current.status === "in_room" && r.data && (
          <PreparationForm
            formId={"reception-exit-" + current.visitId}
            submitTarget={roomTarget}
            draftKey={key}
            stage="visit.exit"
            section="exit"
            version={current.version}
            path={"/staff/visits/" + current.visitId + "/room-exit"}
            label={ar ? "خروج من الغرفة" : "Exit room"}
            body={(v) => ({ version: v.__version })}
            onSaved={() => onClose()}
          >
            <span />
          </PreparationForm>
        )}
        {(!focus || focus === "measurements") && (
          <div className="reception-dialog-footer reception-preparation-footer">
            <div
              className="reception-preparation-secondary-actions"
              ref={setRoomTarget}
            />
            <div
              className="reception-preparation-save-action"
              ref={setSaveTarget}
            />
          </div>
        )}
        {identity && (
          <RegistrationDialog
            clinic={clinic}
            visit={current}
            initialMode="arrival"
            onClose={() => setIdentity(false)}
            onSaved={() => {
              setIdentity(false);
              r.reload();
            }}
          />
        )}
      </div>
    </Modal>
  );
}
