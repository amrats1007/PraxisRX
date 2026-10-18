import { useState } from "react";
import { list, type Row } from "./api";
import { Field, useApp, useResource } from "./ui";
import Modal from "./modal";
import {
  type ReceptionRow,
  receptionCapabilities,
  receptionLabel,
  receptionVisitActionPermissions,
  type ReceptionVisitAction,
} from "./reception-model";
import { PreparationForm } from "./visit-preparation-form";
import { VisitIntake } from "./visit-intake";
import { VisitPaymentMethod } from "./visit-payment-method";
import { VisitResults } from "./visit-results";
import { PatientName } from "./patient-name";
import { RoomExitForm } from "./room-exit";
export function VisitPreparation({
  clinic,
  visit,
  focus,
  onClose,
}: {
  clinic: Row;
  visit: ReceptionRow;
  focus: ReceptionVisitAction;
  onClose: () => void;
}) {
  const { actor, lang, receptionAccessPending, receptionDrafts, notify } =
      useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    can = (p: string) => !!actor?.permissions.some((x) => x === "*" || x === p),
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
    key = "preparation:" + visit.visitId;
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
  const show = (section: ReceptionVisitAction) => focus === section;
  const measurementsOnly = focus === "measurements";
  const entryOnly = focus === "entry";
  const exitOnly = focus === "exit";
  const cancelOnly = focus === "cancel";
  const paymentOnly = focus === "payment";
  const editOnly = focus === "edit";
  const intakeForm = (
    <VisitIntake
      visitId={current.visitId!}
      draftKey={key}
      formId={"reception-intake-" + current.visitId}
      submitTarget={saveTarget}
      measurementsOnly={measurementsOnly}
      onSaved={onClose}
    />
  );
  const resultsSection = (
    <VisitResults
      patientId={current.patientId}
      visitId={current.visitId}
      draftKey={key}
    />
  );
  const titles: Record<ReceptionVisitAction, [string, string]> = {
    measurements: ["الشكوى والقياسات", "Complaint and measurements"],
    results: ["نتائج الفحوصات", "Test results"],
    payment: ["تعديل طريقة الدفع", "Edit payment method"],
    cancel: ["إلغاء الزيارة", "Cancel visit"],
    edit: ["تعديل الزيارة", "Edit visit"],
    entry: ["دخول الغرفة", "Enter room"],
    exit: ["خروج من الغرفة", "Exit room"],
  };
  if (
    receptionAccessPending ||
    !eligible ||
    !focus ||
    !receptionVisitActionPermissions(actor)[focus]
  )
    return null;
  return (
    <Modal
      id="reception-preparation-dialog"
      title={titles[focus][ar ? 0 : 1]}
      subtitle={
        measurementsOnly ? undefined : (
          <PatientName>{current.patientName}</PatientName>
        )
      }
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={onClose}
    >
      <div
        className="visit-preparation"
        key={actor?.id + ":" + actor?.permissions.join(",")}
      >
        {r.error && <p role="alert">{r.error}</p>}
        {show("edit") &&
          c.queueManage &&
          current.status === "waiting" &&
          r.data && (
            <div className="reception-preparation-registration">
              <PreparationForm
                editFirst
                formId={"reception-edit-" + current.visitId}
                submitTarget={saveTarget}
                submitClassName="primary"
                draftKey={key}
                stage="visit.registration"
                section="registration"
                version={current.version}
                initial={{
                  visitType: current.visitType,
                  priority: current.priority,
                  source: current.source,
                  notes: current.notes,
                }}
                path={"/staff/visits/" + current.visitId + "/registration"}
                label={ar ? "حفظ" : "Save"}
                onSaved={onClose}
                body={(v) => ({
                  version: v.__version,
                  visitType: v.visitType,
                  priority: v.priority,
                  source: v.source,
                  notes: v.notes || "",
                  reason: ar ? "تعديل بيانات الزيارة" : "Visit details updated",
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
                <div className="wide">
                  <Field
                    name="notes"
                    label={ar ? "ملاحظات التسجيل" : "Registration notes"}
                    type="textarea"
                  />
                </div>
              </PreparationForm>
            </div>
          )}
        {show("cancel") &&
          c.queueManage &&
          r.data &&
          current.status === "waiting" && (
            <div className="reception-preparation-cancel">
              <PreparationForm
                formId={"reception-cancel-" + current.visitId}
                submitTarget={saveTarget}
                submitClassName="primary"
                draftKey={key}
                stage="visit.cancel"
                section="cancel"
                version={current.version}
                path={"/staff/visits/" + current.visitId + "/cancel"}
                label={ar ? "حفظ" : "Save"}
                body={(v) => ({ version: v.__version, reason: v.reason })}
                onSaved={() => onClose()}
              >
                <div className="wide">
                  <Field
                    name="reason"
                    label={ar ? "سبب إالغاء الزيارة" : "Cancellation reason"}
                    required
                  />
                </div>
              </PreparationForm>
            </div>
          )}
        {focus === "cancel" && current.status !== "waiting" && (
          <p role="status">
            {ar
              ? "إلغاء الزيارة متاح للمرضى في الانتظار فقط."
              : "Only waiting visits can be cancelled."}
          </p>
        )}
        {show("measurements") && (c.intake || c.clinicalRead) && intakeForm}{" "}
        {show("payment") && c.queueManage && current.visitId && r.data && (
          <VisitPaymentMethod
            visit={current}
            draftKey={key}
            onSaved={onClose}
            submitTarget={saveTarget}
          />
        )}
        {show("results") &&
          (c.captureResults || c.clinicalRead || can("clinical.sign")) &&
          resultsSection}
        {entryOnly &&
          c.queueManage &&
          ["waiting", "post_consultation"].includes(current.status) &&
          r.data && (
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
              onSaved={(result) => {
                if (result.entryWarnings?.includes("out_of_turn"))
                  notify(
                    ar
                      ? "تم دخول المريض مع تجاوز ترتيب الدور"
                      : "Patient entered out of queue order",
                  );
                onClose();
              }}
            >
              <p>
                {ar
                  ? "تأكيد دخول المريض إلى غرفة الكشف؟"
                  : "Confirm that the patient can enter the consultation room?"}
              </p>
              {r.data?.entryWarnings?.includes("out_of_turn") && (
                <p className="callout" role="alert">
                  {ar
                    ? "هذه الزيارة ليست التالية في الدور. يمكنك المتابعة لتسجيل دخول المريض."
                    : "This visit is not next in the queue. You can continue to admit the patient."}
                </p>
              )}
            </PreparationForm>
          )}
        {exitOnly &&
          c.queueManage &&
          current.status === "in_room" &&
          r.data && (
            <RoomExitForm
              visitId={current.visitId!}
              version={current.version}
              submitTarget={roomTarget}
              onSaved={onClose}
            />
          )}
        {(measurementsOnly ||
          entryOnly ||
          exitOnly ||
          cancelOnly ||
          paymentOnly ||
          editOnly) && (
          <div className="reception-dialog-footer reception-preparation-footer">
            {(cancelOnly || paymentOnly || exitOnly || editOnly) && (
              <button type="button" onClick={onClose}>
                {ar ? "إلغاء" : "Cancel"}
              </button>
            )}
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
      </div>
    </Modal>
  );
}
