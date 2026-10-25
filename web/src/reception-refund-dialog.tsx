import { emptyDataText } from "./i18n";
import { RegistrationSourceName } from "./registration-sources";
import { useState } from "react";
import { api, type Row } from "./api";
import { Field, State, money, useApp, useResource } from "./ui";
import Modal from "./modal";
import { PatientName } from "./patient-name";
import {
  receptionLabel,
  receptionVisitActionPermissions,
} from "./reception-model";
import { visitPaymentLabel } from "./visit-payment-choice";
import { PreparationForm, usePreparationDraft } from "./visit-preparation-form";
import { isReceptionAttemptRunning } from "./reception-command";
import "./reception-refund.css";

export function ReceptionRefundDialog({
  row,
  clinic,
  onClose,
  onSaved,
}: {
  row: Row;
  clinic: Row;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar";
  const allowed =
    receptionVisitActionPermissions(actor).refund && !receptionAccessPending;
  const appointmentId = row.appointmentId || (row.visitId ? "" : row.id);
  const base = `/staff/reception/${row.visitId ? "visits" : "appointments"}/${encodeURIComponent(row.visitId || row.id)}`;
  const options = useResource<Row>(allowed ? base + "/refund-options" : null);
  const key = `reception-refund:${appointmentId || row.visitId}`;
  const draft = usePreparationDraft(key, {
    patientId: row.patientId,
    appointmentId,
    visitId: row.visitId,
  });
  const attempt = draft.attempts["refund.execute"];
  const unresolved =
    !!attempt &&
    (attempt.status === "uncertain" || isReceptionAttemptRunning(attempt));
  const recovery = !!draft.versions["reviewRequired:refund.execute"];
  const done = attempt?.status === "confirmed";
  const [kind, setKind] = useState(
    draft.sections.refundExecution?.kind || "full",
  );
  const [, render] = useState(0);
  const current = options.data;
  const ready =
    !!current &&
    !options.fetching &&
    !options.error &&
    Number.isSafeInteger(current.refundableMinor);
  const available = ready ? current.refundableMinor : 0;
  const reload = () => {
    options.reload();
    onSaved();
  };
  const startAnother = () => {
    if (
      !allowed ||
      attempt?.status !== "confirmed" ||
      isReceptionAttemptRunning(attempt) ||
      recovery
    )
      return;
    delete draft.attempts["refund.execute"];
    delete draft.sections.refundExecution;
    draft.completedStages = draft.completedStages.filter(
      (stage) => stage !== "refund.execute",
    );
    setKind("full");
    render((value) => value + 1);
  };
  if (!allowed) return null;
  const type = clinic.visitTypes?.find(
    (value: Row) => value.id === current?.visitType,
  );
  return (
    <Modal
      id="reception-refund-dialog"
      title={ar ? "استرداد" : "Refund"}
      subtitle={
        <PatientName>{current?.patientName || row.patientName}</PatientName>
      }
      onClose={onClose}
      closeLabel={ar ? "إغلاق" : "Close"}
      className="reception-refund-dialog"
    >
      <State resource={options}>
        {current && (
          <>
            <dl className="reception-refund-details">
              <div>
                <dt>{ar ? "نوع الزيارة" : "Visit type"}</dt>
                <dd>{type?.[ar ? "nameAr" : "nameEn"] || current.visitType}</dd>
              </div>
              <div data-refund-priority>
                <dt>{ar ? "أولوية الزيارة" : "Visit priority"}</dt>
                <dd>{receptionLabel(current.priority, lang)}</dd>
              </div>
              <div data-refund-source>
                <dt>
                  {ar ? "مصدر التسجيل/الحجز" : "Registration/booking source"}
                </dt>
                <dd>{<RegistrationSourceName value={current.source} />}</dd>
              </div>
              <div data-refund-fee>
                <dt>{ar ? "سعر الكشف" : "Visit fee"}</dt>
                <dd>{money(current.feeMinor, lang)}</dd>
              </div>
              <div data-refund-payment>
                <dt>{ar ? "طريقة الدفع" : "Payment method"}</dt>
                <dd>
                  {current.paymentMode === "mixed"
                    ? ar
                      ? "طرق دفع متعددة"
                      : "Multiple payment methods"
                    : current.paymentMode === "transfer" &&
                        !current.transferType
                      ? ar
                        ? "تحويل"
                        : "Transfer"
                      : visitPaymentLabel(current, lang)}
                </dd>
              </div>
              <div>
                <dt>{ar ? "المسترد سابقًا" : "Previously refunded"}</dt>
                <dd>{money(current.refundedMinor, lang)}</dd>
              </div>
              <div data-refund-available>
                <dt>{ar ? "المتاح للاسترداد" : "Available to refund"}</dt>
                <dd>{money(current.refundableMinor, lang)}</dd>
              </div>
            </dl>
          </>
        )}
      </State>
      {done && !recovery ? (
        <>
          <p className="callout" role="status">
            {ar ? "تم تسجيل الاسترداد." : "Refund recorded."}
          </p>
          {ready && available > 0 && (
            <button type="button" onClick={startAnother}>
              {ar ? "استرداد آخر" : "Another refund"}
            </button>
          )}
        </>
      ) : (ready && available > 0) || unresolved || recovery ? (
        <fieldset
          disabled={!unresolved && !recovery && !ready}
          className="reception-refund-form"
        >
          <PreparationForm
            draftKey={key}
            stage="refund.execute"
            section="refundExecution"
            initial={{ kind }}
            path={base + "/refunds"}
            label={ar ? "تسجيل الاسترداد" : "Record refund"}
            recoveryReview={{
              scope: key,
              read: async (id) => {
                const value = await api<Row>(
                  base + "/refund-options?refundId=" + encodeURIComponent(id),
                );
                if (
                  (appointmentId && value.appointmentId !== appointmentId) ||
                  (!appointmentId && value.visitId !== row.visitId)
                )
                  return null;
                return (
                  value.refunds.find((refund: Row) => refund.id === id) || null
                );
              },
              onAdopt: reload,
            }}
            body={(values) => ({
              kind: values.kind || "full",
              amountMinor:
                (values.kind || "full") === "full"
                  ? available
                  : Math.round(Number(values.amount) * 100),
              reason: values.reason,
              snapshot: current?.snapshot,
            })}
            onSaved={reload}
            onError={() => {
              options.reload();
              return false;
            }}
          >
            <Field
              name="kind"
              label={ar ? "نوع الاسترداد" : "Refund type"}
              defaultValue={kind}
              options={[
                { value: "full", label: ar ? "استرداد كلي" : "Full refund" },
                {
                  value: "partial",
                  label: ar ? "استرداد جزئي" : "Partial refund",
                },
              ]}
              onValue={setKind}
              required
            />
            {kind === "partial" && (
              <Field
                name="amount"
                label={ar ? "مبلغ الاسترداد بالجنيه" : "Refund amount (EGP)"}
                type="number"
                min={0.01}
                max={ready ? available / 100 : undefined}
                step="0.01"
                required
              />
            )}
            <Field
              name="reason"
              label={ar ? "السبب" : "Reason"}
              type="textarea"
              maxLength={2000}
              required
            />
          </PreparationForm>
        </fieldset>
      ) : (
        ready && (
          <p data-empty-state="true">
            {emptyDataText(ar, "receptionRefundablePayments")}
          </p>
        )
      )}
      {!!current?.refunds?.length && (
        <section className="reception-refund-history">
          <h3>{ar ? "الاستردادات السابقة" : "Previous refunds"}</h3>
          {current.refunds.map((refund: Row) => (
            <div key={refund.id}>
              <strong>{money(refund.amountMinor, lang)}</strong>
              <span>
                {receptionLabel(refund.kind, lang) === refund.kind
                  ? refund.kind === "full"
                    ? ar
                      ? "كلي"
                      : "Full"
                    : ar
                      ? "جزئي"
                      : "Partial"
                  : receptionLabel(refund.kind, lang)}
              </span>
              <p>{refund.reason}</p>
            </div>
          ))}
        </section>
      )}
    </Modal>
  );
}
