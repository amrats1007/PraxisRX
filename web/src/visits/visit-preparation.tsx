import { canRegisterIntoRoom, examinationContext } from "../reception/register-and-enter";
import { ActionButton } from "../shared/action-button";
import { useState } from "react";
import { ClipboardList, CreditCard } from "lucide-react";
import { list, type Row } from "../shared/api";
import { Field, useApp, useResource } from "../shared/ui";
import Modal from "../shared/modal";

import {
  type ReceptionRow,
  receptionCapabilities,
  receptionLabel,
  receptionVisitActionPermissions,
  type ReceptionVisitAction,
} from "../reception/reception-model";
import { PreparationForm, usePreparationDraft } from "./visit-preparation-form";
import { VisitIntake } from "./visit-intake";
import { VisitPaymentMethod } from "../finance/visit-payment-method";
import { VisitPaymentChoice } from "../finance/visit-payment-choice";
import { VisitResults } from "../investigations/visit-results";
import { RoomExitForm } from "../reception/room-exit";
import { useRegistrationSources } from "../registration/registration-sources";
import { visitTypeChoiceLabel, visitTypeChoices } from "./visit-type-choices";
import "./visit-preparation.css";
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
  const {
      actor,
      lang,
      receptionAccessPending,
      receptionDrafts,
      notify,
      navigate,
    } = useApp(),
    // The combined workflow admits directly and continues to the examination.
    direct = canRegisterIntoRoom(actor),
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
  const sourceSettings = useRegistrationSources();
  const sources = Array.from(
    new Set(
      [
        ...sourceSettings.options(current.source).map((source) => source.id),
        current.source,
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
  const fixedFooter = measurementsOnly || editOnly || entryOnly;
  const registrationEditable =
    r.data?.registrationEditable ?? current.status === "waiting";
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
      compact
      patientId={current.patientId}
      visitId={current.visitId}
      draftKey={key}
    />
  );
  const titles: Record<ReceptionVisitAction, [string, string]> = {
    measurements: ["الشكوى والقياسات", "Complaint and Measurements"],
    results: ["نتائج الفحوصات", "Test Results"],
    payment: ["تعديل طريقة الدفع", "Edit Payment Method"],
    refund: ["استرداد", "Refund"],
    cancel: ["إلغاء الزيارة", "Cancel Visit"],
    unarrive: ["إلغاء تسجيل الحضور", "Undo Attendance"],
    edit: ["تعديل الزيارة", "Edit Visit"],
    entry: ["دخول الغرفة", "Enter Room"],
    exit: ["خروج من الغرفة", "Exit Room"],
  };
  const subtitles: Record<ReceptionVisitAction, [string, string]> = {
    measurements: [
      "الشكوى الرئيسية والقياسات قبل الكشف",
      "Chief complaint and measurements before the consultation",
    ],
    results: [
      "نتائج الفحوصات المطلوبة لهذه الزيارة",
      "Results of the tests requested for this visit",
    ],
    payment: [
      "طريقة الدفع المسجلة للزيارة",
      "Payment method recorded for the visit",
    ],
    refund: [
      "المبالغ المدفوعة وتسجيل الاسترداد",
      "Paid amounts and refund entry",
    ],
    cancel: [
      "سبب الإلغاء وتأكيد إلغاء الزيارة",
      "Cancellation reason and confirmation",
    ],
    unarrive: [
      "إعادة الزيارة إلى قائمة الحجوزات",
      "Return the visit to the bookings list",
    ],
    edit: ["بيانات الزيارة ونوعها وموعدها", "Visit details, type and schedule"],
    entry: ["إدخال المريض إلى غرفة الكشف", "Send the patient into the room"],
    exit: [
      "اختر ما يحدث للزيارة عند الخروج",
      "Choose what happens to the visit",
    ],
  };
  const footer = (
    <div className="reception-dialog-footer reception-preparation-footer">
      {(entryOnly || exitOnly) && (
        <ActionButton action="cancel" type="button" onClick={onClose}>
          {ar ? "إلغاء" : "Cancel"}
        </ActionButton>
      )}
      {cancelOnly && (
        <ActionButton action="close" type="button" onClick={onClose}>
          {ar ? "رجوع" : "Back"}
        </ActionButton>
      )}
      {!fixedFooter && (
        <div
          className="reception-preparation-secondary-actions"
          ref={setRoomTarget}
        />
      )}
      <div className="reception-preparation-save-action" ref={setSaveTarget} />
    </div>
  );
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
      loading={r.loading}
      className={
        measurementsOnly
          ? "reception-measurements-dialog"
          : editOnly
            ? "reception-visit-edit-dialog"
            : entryOnly
              ? "reception-room-entry-dialog"
              : focus === "results"
                ? "reception-results-dialog"
                : undefined
      }
      title={titles[focus][ar ? 0 : 1]}
      subtitle={subtitles[focus][ar ? 0 : 1]}
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={onClose}
      footer={fixedFooter ? footer : undefined}
    >
      <div
        className="visit-preparation"
        key={actor?.id + ":" + actor?.permissions.join(",")}
      >
        {r.error && <p role="alert">{r.error}</p>}
        {show("edit") && c.queueManage && registrationEditable && r.data && (
          <div className="reception-preparation-registration">
            <PreparationForm
              editFirst
              formId={"reception-edit-" + current.visitId}
              submitTarget={saveTarget}
              submitClassName="primary"
              draftKey={key}
              stage="visit.registration"
              submitAction="save"
              section="registration"
              version={current.version}
              initial={{
                visitType: current.visitType,
                priority: current.priority,
                source: current.source,
                notes: current.notes,
                doctorNote: current.doctorNote || "",
                paymentMode: current.paymentMode || "later",
                transferType: current.transferType || "",
              }}
              path={"/staff/visits/" + current.visitId + "/registration"}
              label={ar ? "حفظ" : "Save"}
              onSaved={onClose}
              body={(v) => {
                if (!sourceSettings.ready || !sources.includes(v.source))
                  throw new Error(
                    ar
                      ? "اختر مصدرًا فعّالًا أو احتفظ بالمصدر المسجل للزيارة."
                      : "Select an enabled source or retain the visit's recorded source.",
                  );
                return {
                  version: v.__version,
                  visitType: v.visitType,
                  priority: v.priority,
                  source: v.source,
                  notes: v.notes || "",
                  doctorNote: v.doctorNote ?? current.doctorNote ?? "",
                  paymentMode: v.paymentMode,
                  ...(v.transferType ? { transferType: v.transferType } : {}),
                  reason: ar ? "تعديل بيانات الزيارة" : "Visit details updated",
                };
              }}
            >
              <section
                className="reception-visit-edit-section wide"
                aria-labelledby="visit-edit-details-title"
              >
                <h3
                  id="visit-edit-details-title"
                  className="reception-visit-edit-section-title"
                >
                  <ClipboardList size={18} aria-hidden="true" />
                  {ar ? "بيانات الزيارة" : "Visit Details"}
                </h3>
                <div className="reception-visit-edit-fields">
                  <Field
                    name="visitType"
                    label={ar ? "نوع الزيارة" : "Visit Type"}
                    required
                    options={visitTypeChoices(
                      list(clinic.visitTypes),
                      current,
                    ).map((x) => ({
                      value: x.id,
                      label: visitTypeChoiceLabel(x, ar),
                    }))}
                  />
                  <Field
                    name="priority"
                    label={ar ? "الأولوية" : "Priority"}
                    options={[
                      {
                        value: "normal",
                        label: receptionLabel("normal", lang),
                      },
                      {
                        value: "urgent",
                        label: receptionLabel("urgent", lang),
                      },
                    ]}
                  />
                  <Field
                    name="source"
                    label={ar ? "المصدر" : "Source"}
                    disabled={!sourceSettings.ready}
                    options={sources.map((value) => ({
                      value,
                      label: sourceSettings.label(value),
                    }))}
                    required
                  />
                </div>
              </section>
              <section
                className="reception-visit-edit-section wide"
                aria-labelledby="visit-edit-payment-title"
              >
                <h3
                  id="visit-edit-payment-title"
                  className="reception-visit-edit-section-title"
                >
                  <CreditCard size={18} aria-hidden="true" />
                  {ar ? "بيانات الدفع" : "Payment Details"}
                </h3>
                <RegistrationPaymentChoice draftKey={key} recorded={current} />
              </section>
              <section
                className="reception-visit-edit-section reception-visit-edit-notes-grid wide"
                aria-label={ar ? "ملاحظات الزيارة" : "Visit Notes"}
              >
                <div className="reception-visit-edit-notes">
                  <Field
                    name="notes"
                    label={ar ? "ملاحظات" : "Notes"}
                    type="textarea"
                    rows={2}
                    placeholder={
                      ar
                        ? "ملاحظات تنظيمية للزيارة"
                        : "Organizational visit notes"
                    }
                  />
                </div>
                <div className="reception-visit-edit-notes">
                  <Field
                    name="doctorNote"
                    label={ar ? "ملاحظة للطبيب" : "Note to Doctor"}
                    type="textarea"
                    rows={1}
                    defaultValue={current.doctorNote || ""}
                  />
                </div>
              </section>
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
                submitAction="save"
                section="cancel"
                version={current.version}
                path={"/staff/visits/" + current.visitId + "/cancel"}
                label={ar ? "تأكيد الإلغاء" : "Confirm Cancellation"}
                body={(v) => ({ version: v.__version, reason: v.reason })}
                onSaved={() => {
                  notify(ar ? "تم إلغاء الزيارة" : "Visit cancelled");
                  onClose();
                }}
              >
                <div className="wide">
                  <Field
                    name="reason"
                    label={ar ? "سبب إلغاء الزيارة" : "Cancellation Reason"}
                    required
                  />
                </div>
              </PreparationForm>
            </div>
          )}
        {focus === "cancel" && current.status !== "waiting" && (
          <p className="callout" role="status">
            {ar
              ? "إلغاء الزيارة متاح للمرضى في الانتظار فقط."
              : "Only waiting visits can be cancelled."}
          </p>
        )}
        {show("measurements") && (c.intake || c.clinicalRead) && intakeForm}{" "}
        {(show("payment") || (editOnly && !registrationEditable)) &&
          c.queueManage &&
          current.visitId &&
          r.data && (
            <div
              className={editOnly ? "reception-visit-edit-section" : undefined}
            >
              {editOnly && (
                <h3 className="reception-visit-edit-section-title">
                  <CreditCard size={18} aria-hidden="true" />
                  {ar ? "بيانات الدفع" : "Payment Details"}
                </h3>
              )}
              <VisitPaymentMethod
                visit={current}
                draftKey={key}
                onSaved={onClose}
                submitTarget={saveTarget}
              />
            </div>
          )}
        {show("results") &&
          (c.resultsRead ||
            c.resultsCreate ||
            c.captureResults ||
            c.clinicalRead) &&
          resultsSection}
        {entryOnly &&
          current.lifecycle !== "closed" &&
          c.queueManage &&
          ["waiting", "post_consultation"].includes(current.status) &&
          r.data && (
            <PreparationForm
              formId={"reception-room-" + current.visitId}
              submitTarget={saveTarget}
              submitClassName="primary"
              draftKey={key}
              stage="visit.room"
              section="room"
              version={current.version}
              path={"/staff/visits/" + current.visitId + "/room-entry"}
              label={ar ? "دخول الغرفة" : "Enter Room"}
              body={(v) => ({
                version: v.__version,
                ...(direct ? { direct: true } : {}),
              })}
              onSaved={(result) => {
                if (result.entryWarnings?.includes("out_of_turn"))
                  notify(
                    ar
                      ? "تم دخول المريض مع تجاوز ترتيب الدور"
                      : "Patient entered out of queue order",
                  );
                onClose();
                if (direct)
                  navigate?.(
                    "clinical",
                    examinationContext(
                      { ...result, patientId: current.patientId },
                      current.patientName,
                    ),
                  );
              }}
            >
              <div className="wide reception-room-entry-copy">
                <p>
                  {ar
                    ? "تأكيد دخول المريض إلى غرفة الكشف؟"
                    : "Allow the patient to enter the consultation room?"}
                </p>
                {r.data?.entryWarnings?.includes("out_of_turn") && (
                  <p>
                    {ar
                      ? "هذه الزيارة ليست التالية في الدور. يمكنك المتابعة لتسجيل دخول المريض."
                      : "This visit is not next in the queue. You can continue to admit the patient."}
                  </p>
                )}
              </div>
            </PreparationForm>
          )}
        {exitOnly &&
          current.lifecycle !== "closed" &&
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
        {(exitOnly || cancelOnly || paymentOnly) && footer}
      </div>
    </Modal>
  );
}

function RegistrationPaymentChoice({
  draftKey,
  recorded,
}: {
  draftKey: string;
  recorded: Row;
}) {
  const draft = usePreparationDraft(draftKey);
  const [, render] = useState(0);
  const fields = draft.sections.registration || {};
  const edit = (change: Record<string, string>) => {
    draft.sections.registration = { ...fields, ...change };
    draft.versions["dirty:registration"] = 1;
    render((value) => value + 1);
  };
  return (
    <VisitPaymentChoice
      mode={fields.paymentMode || "later"}
      transferType={fields.transferType}
      recorded={recorded}
      onModeChange={(paymentMode, transferType) =>
        edit({ paymentMode, transferType: transferType || "" })
      }
    />
  );
}
