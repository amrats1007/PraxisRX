import { useState } from "react";
import { field, list, type Row } from "./api";
import {
  Field,
  State,
  More,
  money,
  timestamp,
  useApp,
  useResource,
} from "./ui";
import { PreparationForm, usePreparationDraft } from "./visit-preparation-form";
export function VisitPayments({
  patientId,
  visitId,
  appointmentId,
  clinic,
  draftKey,
}: {
  patientId: string;
  visitId?: string;
  appointmentId?: string;
  clinic: Row;
  draftKey: string;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    can = (p: string) =>
      !receptionAccessPending &&
      !!actor?.permissions.some((x) => x === "*" || x === p);
  const read = [
      "payments.record",
      "payments.verify",
      "refunds.request",
      "refunds.approve",
      "refunds.execute",
    ].some(can),
    query = "?patientId=" + encodeURIComponent(patientId);
  const receipts = useResource<Row[]>(read ? "/staff/payments" + query : null),
    charges = useResource<Row[]>(read ? "/staff/charges" + query : null),
    reports = useResource<Row[]>(
      can("payments.record") || can("payments.verify")
        ? "/staff/transfer-reports" + query
        : null,
    ),
    register = useResource<Row>(
      can("payments.record") ? "/staff/register" : null,
    ),
    refunds = useResource<Row[]>(
      can("refunds.request") ? "/staff/refunds" + query : null,
    );
  const draft = usePreparationDraft(draftKey, {
    patientId,
    visitId,
    appointmentId,
  });
  const [selection, setSelected] = useState("");
  const receiptAttempt = can("payments.record")
    ? draft.attempts["payment.record"]
    : undefined;
  const confirmedReceipt =
    receiptAttempt?.status === "confirmed"
      ? receiptAttempt.result?.id
      : undefined;
  const selected =
    selection ||
    (appointmentId && !visitId ? confirmedReceipt : "") ||
    draft.sections.allocation?.paymentId ||
    "";
  const appointments = useResource<Row[]>(
    appointmentId && can("appointments.manage")
      ? "/staff/appointments?patientId=" +
          encodeURIComponent(patientId) +
          "&status=all"
      : null,
  );
  const funding = appointments.data?.find(
    (a) => (a.appointmentId || a.id) === appointmentId,
  )?.appointmentFunding;
  const allocations = useResource<Row>(
    read && selected ? "/staff/payments/" + selected + "/allocations" : null,
  );
  if (!read) return null;
  const amount = (
    <Field
      name="amount"
      label={ar ? "المبلغ بالجنيه" : "Amount (EGP)"}
      type="number"
      min={0.01}
      step="0.01"
      required
    />
  );
  const reload = () => {
    receipts.reload();
    charges.reload();
    reports.reload();
    register.reload();
    allocations.reload();
    refunds.reload();
    appointments.reload();
  };
  return (
    <section>
      <h3>{ar ? "التحصيل والتسوية" : "Payments and settlement"}</h3>
      <p>
        {ar
          ? "التحويل المبلغ عنه لا يسوي رسوم الزيارة حتى التحقق والتخصيص."
          : "A reported transfer does not settle visit charges until verified and allocated."}
      </p>
      {appointmentId && funding && (
        <p>
          {
            (
              {
                no_fee: ar ? "لا رسوم لهذا الموعد" : "No fee for this booking",
                unfunded: ar
                  ? "لا يوجد مقدم محجوز"
                  : "No booking advance reserved",
                partial: ar
                  ? "مقدم جزئي محجوز"
                  : "Partial booking advance reserved",
                covered: ar
                  ? "مقدم يغطي الموعد"
                  : "Advance covers this booking",
              } as Record<string, string>
            )[funding.status]
          }
          {funding.hasPendingTransfer &&
            (ar
              ? " · تحويل ينتظر التحقق"
              : " · Transfer awaiting verification")}
        </p>
      )}
      {appointmentId && confirmedReceipt && (
        <p>
          {ar
            ? "تم حفظ الإيصال؛ خصص رصيده لهذا الموعد."
            : "Receipt saved; reserve its credit for this booking."}
        </p>
      )}
      {can("payments.record") && (
        <details open>
          <summary>
            {ar ? "الخزنة والإيصال النقدي" : "Register and cash receipt"}
          </summary>
          <State resource={register}>
            {register.data ? (
              <>
                <p>
                  {ar ? "الخزنة مفتوحة" : "Register open"} · {register.data.id}
                </p>
                <PreparationForm
                  draftKey={draftKey + ":register"}
                  stage="register.manage"
                  section="register"
                  path={"/staff/register/" + register.data.id + "/close"}
                  label={ar ? "إغلاق الخزنة" : "Close register"}
                  body={(v) => ({
                    countedMinor: Math.round(Number(v.amount) * 100),
                    reason: v.reason,
                  })}
                  onSaved={reload}
                >
                  <Field
                    name="amount"
                    label={ar ? "المبلغ المعدود" : "Counted cash"}
                    type="number"
                    min={0}
                    step="0.01"
                    required
                  />
                  <Field
                    name="reason"
                    label={ar ? "ملاحظة الإغلاق" : "Closing note"}
                  />
                </PreparationForm>
              </>
            ) : (
              <PreparationForm
                draftKey={draftKey + ":register"}
                stage="register.manage"
                section="register"
                path="/staff/register/open"
                label={ar ? "فتح الخزنة" : "Open register"}
                body={(v) => ({
                  openingMinor: Math.round(Number(v.amount) * 100),
                })}
                onSaved={reload}
              >
                <Field
                  name="amount"
                  label={ar ? "رصيد الافتتاح" : "Opening cash"}
                  type="number"
                  min={0}
                  step="0.01"
                  required
                />
              </PreparationForm>
            )}
          </State>
          {!(appointmentId && confirmedReceipt) && (
            <PreparationForm
              draftKey={draftKey}
              stage="payment.record"
              section="paymentRecord"
              path="/staff/payments/cash"
              label={ar ? "تسجيل إيصال نقدي" : "Record cash receipt"}
              body={(v) => ({
                patientId,
                visitId: visitId || undefined,
                amountMinor: Math.round(Number(v.amount) * 100),
                reference: v.reference,
              })}
              onSaved={reload}
            >
              {amount}
              <Field
                name="reference"
                label={ar ? "مرجع الإيصال" : "Receipt reference"}
              />
            </PreparationForm>
          )}
        </details>
      )}
      <State resource={receipts}>
        <h4>{ar ? "الإيصالات الحالية" : "Existing receipts"}</h4>
        {(receipts.data || []).map((p) => (
          <p key={p.id}>
            {p.id} · {money(field(p, "amountMinor"), lang)}{" "}
            {can("payments.record") && (
              <button
                onClick={() => {
                  setSelected(p.id);
                  draft.sections.allocation = { paymentId: p.id };
                }}
              >
                {ar ? "اختيار للتخصيص" : "Select for allocation"}
              </button>
            )}
          </p>
        ))}
        <More resource={receipts} />
      </State>
      {selected && can("payments.record") && (
        <State resource={allocations}>
          <p>
            {ar ? "الرصيد غير المخصص" : "Unallocated credit"}:{" "}
            {money(allocations.data?.unallocatedMinor, lang)}
          </p>
          <PreparationForm
            draftKey={draftKey + ":allocate:" + selected}
            stage="payment.allocate"
            section="allocation"
            initial={
              appointmentId && selected === confirmedReceipt
                ? {
                    amount: String(receiptAttempt!.body.amountMinor / 100),
                    reason: ar
                      ? "مقدم لهذا الموعد"
                      : "Advance for this booking",
                  }
                : {}
            }
            path={
              appointmentId && !visitId
                ? "/staff/appointments/" + appointmentId + "/advance-payments"
                : "/staff/payments/" + selected + "/allocations"
            }
            label={
              appointmentId && !visitId
                ? ar
                  ? "حجز مقدم للموعد"
                  : "Reserve booking advance"
                : ar
                  ? "تخصيص الإيصال"
                  : "Allocate receipt"
            }
            body={(v) =>
              appointmentId && !visitId
                ? {
                    paymentId: selected,
                    amountMinor: Math.round(Number(v.amount) * 100),
                    reason: v.reason,
                  }
                : {
                    chargeId: v.chargeId,
                    amountMinor: Math.round(Number(v.amount) * 100),
                    reason: v.reason,
                  }
            }
            onSaved={reload}
          >
            {!(appointmentId && !visitId) && (
              <Field
                name="chargeId"
                label={ar ? "الرسوم الأصلية" : "Original charge"}
                required
                options={(charges.data || [])
                  .filter((c) => !field(c, "originalId"))
                  .map((c) => ({
                    value: c.id,
                    label:
                      (c.description || c.id) +
                      " · " +
                      money(field(c, "outstandingMinor"), lang),
                  }))}
              />
            )}
            <Field
              name="amount"
              label={ar ? "مبلغ التخصيص" : "Allocation amount"}
              type="number"
              step="0.01"
              required
            />
            <Field name="reason" label={ar ? "السبب" : "Reason"} required />
          </PreparationForm>
        </State>
      )}
      {can("payments.record") && (
        <details>
          <summary>{ar ? "تسجيل تحويل" : "Report transfer"}</summary>
          <PreparationForm
            draftKey={draftKey}
            stage="transfer.report"
            section="transferReport"
            path="/staff/transfer-reports"
            label={ar ? "إرسال للتحقق" : "Submit for verification"}
            body={(v) => ({
              patientId,
              visitId: visitId || undefined,
              appointmentId: !visitId ? appointmentId : undefined,
              amountMinor: Math.round(Number(v.amount) * 100),
              channelId: v.channelId,
              reference: v.reference,
              transferredAt: timestamp(v.transferredAt),
              proofId: v.proofId || undefined,
            })}
            onSaved={reload}
          >
            {amount}
            <Field
              name="channelId"
              label={ar ? "قناة الدفع" : "Payment channel"}
              required
              options={list(clinic.paymentChannels)
                .filter((c) => c.enabled)
                .map((c) => ({
                  value: c.id,
                  label: c.label + " · " + c.account,
                }))}
            />
            <Field
              name="reference"
              label={ar ? "مرجع التحويل" : "Transfer reference"}
              required
            />
            <Field
              name="transferredAt"
              label={ar ? "وقت التحويل" : "Transfer time"}
              type="datetime-local"
              required
            />
            <Field
              name="proofId"
              label={ar ? "معرف مرفق الإثبات" : "Proof attachment ID"}
            />
          </PreparationForm>
        </details>
      )}
      <State resource={reports}>
        {(reports.data || []).map((r) => (
          <article key={r.id}>
            <p>
              {r.reference} · {r.status} ·{" "}
              {money(field(r, "amountMinor"), lang)}
            </p>
            {can("payments.verify") && r.status === "pending" && (
              <PreparationForm
                draftKey={draftKey + ":verify:" + r.id}
                stage="payment.verify"
                section="paymentVerify"
                version={r.version}
                path={"/staff/transfer-reports/" + r.id + "/verify"}
                label={
                  ar ? "التحقق من وصول التحويل" : "Verify received transfer"
                }
                body={(v) => ({ reason: v.reason })}
                onSaved={reload}
              >
                <Field
                  name="reason"
                  label={ar ? "ملاحظة التحقق" : "Verification note"}
                />
              </PreparationForm>
            )}
          </article>
        ))}
        <More resource={reports} />
      </State>
      {can("refunds.request") && (
        <details>
          <summary>{ar ? "طلب استرداد" : "Request refund"}</summary>
          <PreparationForm
            draftKey={draftKey}
            stage="refund.request"
            section="refundRequest"
            path="/staff/refunds"
            label={ar ? "تقديم طلب استرداد" : "Submit refund request"}
            body={(v) => ({
              paymentId: v.paymentId,
              amountMinor: Math.round(Number(v.amount) * 100),
              reason: v.reason,
            })}
            onSaved={reload}
          >
            <Field
              name="paymentId"
              label={ar ? "الإيصال الأصلي" : "Original payment"}
              options={(receipts.data || []).map((p) => ({
                value: p.id,
                label: p.id,
              }))}
              required
            />
            {amount}
            <Field name="reason" label={ar ? "السبب" : "Reason"} required />
          </PreparationForm>
          <State resource={refunds}>
            {(refunds.data || []).map((r) => (
              <p key={r.id}>
                {r.id} · {r.status} · {money(field(r, "amountMinor"), lang)}
              </p>
            ))}
            <More resource={refunds} />
          </State>
        </details>
      )}
    </section>
  );
}
