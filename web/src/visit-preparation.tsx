import { useState } from "react";
import { list, type Row } from "./api";
import { Field, money, useApp, useResource } from "./ui";
import Modal from "./modal";
import {
  type ReceptionRow,
  receptionCapabilities,
  receptionLabel,
  receptionFinanceAccess,
} from "./reception-model";
import { RegistrationDialog } from "./registration-dialog";
import { PreparationForm } from "./visit-preparation-form";
import { VisitIntake } from "./visit-intake";
import { VisitPayments } from "./visit-payments";
import { VisitResults } from "./visit-results";
export function VisitPreparation({
  clinic,
  visit,
  onClose,
}: {
  clinic: Row;
  visit: ReceptionRow;
  onClose: () => void;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    can = (p: string) => !!actor?.permissions.some((x) => x === "*" || x === p),
    [identity, setIdentity] = useState(false);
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
  if (receptionAccessPending || !eligible) return null;
  return (
    <Modal
      title={ar ? "استكمال قبل الكشف" : "Visit preparation"}
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={onClose}
    >
      <div
        className="visit-preparation"
        key={actor?.id + ":" + actor?.permissions.join(",")}
      >
        <h3>{current.patientName}</h3>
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
          <bdi>{current.patientId}</bdi>
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard.writeText(current.patientId)
            }
          >
            {ar ? "نسخ المعرّف" : "Copy identifier"}
          </button>
          {current.patientId !== current.canonicalPatientId && (
            <p>
              {ar ? "الملف المرجعي" : "Canonical record"}:{" "}
              <bdi>{current.canonicalPatientId}</bdi>
            </p>
          )}
        </details>
        <p>
          {ar ? "يوم التشغيل" : "Operating day"}: {current.operatingDay} ·{" "}
          {ar ? "الدور" : "Queue"}: {current.queueOrder ?? "—"} ·{" "}
          {receptionLabel(current.status, lang)}
        </p>
        {current.priority === "urgent" && (
          <p>{ar ? "عاجل — يحتفظ بالدور" : "Urgent — queue order retained"}</p>
        )}
        {r.error && <p role="alert">{r.error}</p>}
        {ready && (
          <div className="reception-counts">
            <span>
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
            <span>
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
              <span>
                {ar ? "تحويل ينتظر التحقق" : "Transfer awaiting verification"}
              </span>
            )}
          </div>
        )}
        {c.registryWrite && (
          <button onClick={() => setIdentity(true)}>
            {ar ? "الهوية والتسجيل" : "Identity and registration"}
          </button>
        )}
        {c.queueManage && current.status === "waiting" && r.data && (
          <details>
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
              <Field name="source" label={ar ? "المصدر" : "Source"} required />
              <Field
                name="notes"
                label={ar ? "ملاحظات التسجيل" : "Registration notes"}
                type="textarea"
              />
              <Field
                name="reason"
                label={ar ? "سبب تعديل التسجيل" : "Registration change reason"}
                required
              />
              {can("payments.record") && (
                <>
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
                </>
              )}
            </PreparationForm>
            <PreparationForm
              draftKey={key}
              stage="visit.carry"
              section="carry"
              version={current.version}
              path={"/staff/visits/" + current.visitId + "/carry-forward"}
              label={
                ar ? "ترحيل المنتظر إلى اليوم" : "Carry waiting visit to today"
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
        )}
        {c.queueManage && current.status === "waiting" && r.data && (
          <details>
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
        {c.queueManage && r.data && (
          <details>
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
        {(c.intake || c.clinicalRead) && (
          <VisitIntake visitId={current.visitId!} draftKey={key} />
        )}{" "}
        {receptionFinanceAccess(actor) && (
          <VisitPayments
            patientId={current.patientId}
            visitId={current.visitId}
            clinic={clinic}
            draftKey={key}
          />
        )}{" "}
        {(c.captureResults || c.clinicalRead || can("clinical.sign")) && (
          <VisitResults
            patientId={current.patientId}
            visitId={current.visitId}
            draftKey={key}
          />
        )}
        <p>
          {ar
            ? "الدخول يتأكد من الخادم: البيانات المطلوبة وتسوية الرسوم والدور ويوم التشغيل وخلو الغرفة. النتائج اختيارية."
            : "Server entry checks required intake, settlement, queue turn, operating day and room availability. Results are optional."}
        </p>
        {c.queueManage && current.status === "waiting" && r.data && (
          <PreparationForm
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
        {c.queueManage && current.status === "in_room" && r.data && (
          <PreparationForm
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
