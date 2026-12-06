import { emptyDataText } from "../shared/i18n";
import { useState } from "react";
import { api, type Row } from "../shared/api";
import { Field, State, money, useApp, useResource } from "../shared/ui";
import Modal from "../shared/modal";
import {
  receptionLabel,
  receptionVisitActionPermissions,
} from "./reception-model";
import { visitPaymentLabel } from "../finance/visit-payment-choice";
import { PreparationForm, usePreparationDraft } from "../visits/visit-preparation-form";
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
  const amountMessage = (input: HTMLInputElement) => {
    const { validity } = input;
    if (validity.valueMissing || validity.badInput)
      return ar ? "أدخل مبلغ الاسترداد." : "Enter the refund amount.";
    if (validity.rangeUnderflow)
      return ar
        ? "يجب أن يكون مبلغ الاسترداد أكبر من صفر."
        : "The refund amount must be greater than zero.";
    if (validity.rangeOverflow)
      return ar
        ? `يجب أن يكون مبلغ الاسترداد الجزئي أقل من المتاح للاسترداد (${money(available, lang)}). لاسترداد المبلغ كاملًا اختر «استرداد كلي».`
        : `A partial refund must be less than the amount available to refund (${money(available, lang)}). To refund it all, choose "Full refund".`;
    if (validity.stepMismatch)
      return ar
        ? "أدخل المبلغ بحد أقصى رقمين بعد العلامة العشرية."
        : "Enter the amount with at most two decimal places.";
    return "";
  };
  const type = clinic.visitTypes?.find(
    (value: Row) => value.id === current?.visitType,
  );
  return (
    <Modal
      id="reception-refund-dialog"
      title={ar ? "استرداد" : "Refund"}
      subtitle={
        ar
          ? "المبالغ المدفوعة وتسجيل الاسترداد"
          : "Paid amounts and refund entry"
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
                <dt>{ar ? "نوع الزيارة" : "Visit Type"}</dt>
                <dd>{type?.[ar ? "nameAr" : "nameEn"] || current.visitType}</dd>
              </div>
              <div data-refund-priority>
                <dt>{ar ? "أولوية الزيارة" : "Visit Priority"}</dt>
                <dd>{receptionLabel(current.priority, lang)}</dd>
              </div>
              <div data-refund-fee>
                <dt>{ar ? "سعر الكشف" : "Visit Fee"}</dt>
                <dd>{money(current.feeMinor, lang)}</dd>
              </div>
              <div data-refund-payment>
                <dt>{ar ? "طريقة الدفع" : "Payment Method"}</dt>
                <dd>
                  {current.paymentMode === "mixed"
                    ? ar
                      ? "طرق دفع متعددة"
                      : "Multiple Payment Methods"
                    : visitPaymentLabel(current, lang)}
                </dd>
              </div>
              <div>
                <dt>{ar ? "المسترد سابقًا" : "Previously Refunded"}</dt>
                <dd>{money(current.refundedMinor, lang)}</dd>
              </div>
              <div data-refund-available>
                <dt>{ar ? "المتاح للاسترداد" : "Available to Refund"}</dt>
                <dd>{money(current.refundableMinor, lang)}</dd>
              </div>
            </dl>
          </>
        )}
      </State>
      {done && !recovery ? (
        <>
          <p className="visually-hidden" role="status">
            {ar ? "تم تسجيل الاسترداد." : "Refund recorded."}
          </p>
          {ready && available > 0 && (
            <button
              type="button"
              className="reception-refund-another"
              onClick={startAnother}
            >
              {ar ? "استرداد آخر" : "Another Refund"}
            </button>
          )}
        </>
      ) : (ready && available > 0) || unresolved || recovery ? (
        <fieldset
          disabled={!unresolved && !recovery && !ready}
          className="reception-refund-form"
          onInvalidCapture={(event) => {
            const input = event.target;
            if (input instanceof HTMLInputElement && input.name === "amount")
              input.setCustomValidity(amountMessage(input));
          }}
          onInputCapture={(event) => {
            const input = event.target;
            if (input instanceof HTMLInputElement && input.name === "amount")
              input.setCustomValidity("");
          }}
        >
          <PreparationForm
            draftKey={key}
            stage="refund.execute"
            section="refundExecution"
            initial={{ kind }}
            path={base + "/refunds"}
            label={ar ? "تسجيل الاسترداد" : "Record Refund"}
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
              label={ar ? "نوع الاسترداد" : "Refund Type"}
              defaultValue={kind}
              options={[
                { value: "full", label: ar ? "استرداد كلي" : "Full Refund" },
                {
                  value: "partial",
                  label: ar ? "استرداد جزئي" : "Partial Refund",
                },
              ]}
              onValue={setKind}
              required
            />
            {kind === "partial" && (
              <Field
                name="amount"
                label={ar ? "مبلغ الاسترداد بالجنيه" : "Refund Amount (EGP)"}
                type="number"
                min={0.01}
                // Partial must stay below the available amount; the whole remainder is a full refund.
                max={ready ? (available - 1) / 100 : undefined}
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
          <h3>{ar ? "الاسترداد السابق" : "Previous Refunds"}</h3>
          {current.refunds.map((refund: Row) => (
            <dl key={refund.id} className="reception-refund-entry">
              <div>
                <dt>{ar ? "المبلغ:" : "Amount:"}</dt>
                <dd>
                  <strong>{money(refund.amountMinor, lang)}</strong>
                </dd>
              </div>
              <div>
                <dt>{ar ? "نوع الاسترداد:" : "Refund Type:"}</dt>
                <dd>
                  {receptionLabel(refund.kind, lang) === refund.kind
                    ? refund.kind === "full"
                      ? ar
                        ? "كلي"
                        : "Full"
                      : ar
                        ? "جزئي"
                        : "Partial"
                    : receptionLabel(refund.kind, lang)}
                </dd>
              </div>
              <div>
                <dt>{ar ? "السبب:" : "Reason:"}</dt>
                <dd>{refund.reason}</dd>
              </div>
            </dl>
          ))}
        </section>
      )}
    </Modal>
  );
}
