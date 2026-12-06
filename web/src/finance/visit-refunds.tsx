import { emptyDataText } from "../shared/i18n";
import { useState } from "react";
import { field, type Row } from "../shared/api";
import { receptionCommandPermissions } from "../reception/reception-state";
import { isReceptionAttemptRunning } from "../reception/reception-command";
import { Field, State, More, money, useApp, useResource } from "../shared/ui";
import {
  PreparationForm,
  usePreparationDraft,
  existingScopedRecord,
} from "../visits/visit-preparation-form";

export function VisitRefunds({
  patientId,
  visitId,
  draftKey,
}: {
  patientId: string;
  visitId: string;
  draftKey: string;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) =>
    !receptionAccessPending &&
    !!actor?.permissions.some((p) => p === "*" || p === permission);
  const query = "?patientId=" + encodeURIComponent(patientId);
  const draft = usePreparationDraft(draftKey, { patientId, visitId });
  const legacy =
    !!draft.attempts["refund.request"] ||
    !!draft.versions["reviewRequired:refund.request"];
  const receipts = useResource<Row[]>(
    can("refunds.request") && legacy ? "/staff/payments" + query : null,
  );
  const refunds = useResource<Row[]>(
    can("refunds.request") && legacy ? "/staff/refunds" + query : null,
  );
  const reload = () => {
    receipts.reload();
    refunds.reload();
  };
  const checkedPayment = (id: string) =>
    existingScopedRecord(
      "/staff/payments" + query + "&visitId=" + encodeURIComponent(visitId),
      id,
      (p) =>
        field(p, "patientId") === patientId &&
        (field(p, "visitId") || "") === visitId,
    );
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
  const legacyRefundAttempt = draft.attempts["refund.request"];
  const legacyRefundRecovery =
    !!draft.versions["reviewRequired:refund.request"] ||
    (legacyRefundAttempt?.path === "/staff/refunds" &&
      (legacyRefundAttempt.status === "uncertain" ||
        isReceptionAttemptRunning(legacyRefundAttempt)));
  const refundSection =
    can("refunds.request") &&
    (visitId && !legacyRefundRecovery ? (
      <VisitRefundRequest
        patientId={patientId}
        visitId={visitId}
        draftKey={draftKey + ":visit-refund"}
        onSaved={reload}
      />
    ) : (
      <details className="reception-refund-section" open>
        <summary>{ar ? "طلب استرداد" : "Request Refund"}</summary>
        <PreparationForm
          draftKey={draftKey}
          stage="refund.request"
          recoveryReview={{
            scope: [patientId, visitId, undefined].join("|"),
            read: async (id) => {
              const refund = await existingScopedRecord(
                "/staff/refunds" + query,
                id,
                (r) =>
                  field(r, "patientId") === patientId && Number(r.version) > 0,
              );
              const payment = await checkedPayment(field(refund, "paymentId"));
              return { ...refund, payment };
            },
            onAdopt: () => reload(),
          }}
          section="refundRequest"
          path="/staff/refunds"
          label={ar ? "تقديم طلب استرداد" : "Submit Refund Request"}
          body={(v) => ({
            paymentId: v.paymentId,
            amountMinor: Math.round(Number(v.amount) * 100),
            reason: v.reason,
          })}
          onSaved={reload}
        >
          <Field
            name="paymentId"
            label={ar ? "الإيصال الأصلي" : "Original Payment"}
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
    ));
  return can("refunds.request") ? (
    <section className="reception-visit-refunds">
      <h3>{ar ? "استرداد" : "Refund"}</h3>
      {refundSection}
    </section>
  ) : null;
}

function VisitRefundRequest({
  patientId,
  visitId,
  draftKey,
  onSaved,
}: {
  patientId: string;
  visitId: string;
  draftKey: string;
  onSaved: () => void;
}) {
  const app = useApp(),
    { actor, lang, receptionAccessPending, receptionDrafts } = app,
    ar = lang === "ar";
  const draft = usePreparationDraft(draftKey, { patientId, visitId });
  const [kind, setKind] = useState(
      () =>
        draft.sections.refundRequest?.kind ||
        draft.attempts["refund.request"]?.body.kind ||
        "full",
    ),
    [, render] = useState(0);
  const allowed =
    !receptionAccessPending &&
    !!actor &&
    receptionCommandPermissions(actor)["refund.request"];
  const base = "/staff/visits/" + encodeURIComponent(visitId);
  const options = useResource<Row>(allowed ? base + "/refund-options" : null),
    groups = useResource<Row[]>(allowed ? base + "/refund-requests" : null);
  const attempt = draft.attempts["refund.request"],
    unresolved =
      !!attempt &&
      (attempt.status === "uncertain" || isReceptionAttemptRunning(attempt)),
    recovery = !!draft.versions["reviewRequired:refund.request"];
  const done =
    attempt?.status === "confirmed"
      ? attempt.result
      : draft.sections.refundRequest?.__adopted;
  const amount = Number(options.data?.refundableMinor),
    ready =
      !options.loading &&
      !options.fetching &&
      !options.error &&
      Number.isSafeInteger(amount) &&
      amount >= 0;
  const reload = () => {
    options.reload();
    groups.reload();
    onSaved();
  };
  const startAnother = () => {
    const current = draft.attempts["refund.request"];
    if (
      !allowed ||
      receptionDrafts.current[draftKey] !== draft ||
      draft.versions["reviewRequired:refund.request"] ||
      (current &&
        (current.status !== "confirmed" || isReceptionAttemptRunning(current)))
    )
      return;
    delete draft.attempts["refund.request"];
    delete draft.sections.refundRequest;
    draft.completedStages = draft.completedStages.filter(
      (stage) => stage !== "refund.request",
    );
    setKind("full");
    render((x) => x + 1);
  };
  if (!allowed) return null;
  return (
    <details className="reception-refund-section" open>
      <summary>{ar ? "طلب استرداد" : "Request Refund"}</summary>
      <State resource={options}>
        {ready && (
          <div className="registration-price">
            <div data-refund-fee>
              <small>{ar ? "رسوم الكشف" : "Visit Fee"}</small>
              <strong>
                {money(Number(options.data?.feeMinor) || 0, lang)}
              </strong>
            </div>
            <div data-refund-available>
              <small>{ar ? "المتاح للاسترداد" : "Available to Refund"}</small>
              <strong>{money(amount, lang)}</strong>
            </div>
          </div>
        )}
        {ready &&
          (options.data?.payments || []).filter(
            (p: Row) => Number(p.refundableMinor) > 0,
          ).length > 1 && (
            <p>
              {ar
                ? "يشمل الطلب المدفوعات المرتبطة بالزيارة، في عملية واحدة."
                : "One request covers the payments linked to this visit."}
            </p>
          )}
      </State>
      {unresolved && (
        <p className="callout" role="status">
          {ar ? "مبلغ الطلب السابق: " : "Original Requested Amount: "}
          {money(Number(attempt?.body.amountMinor) || 0, lang)}
        </p>
      )}
      {done && !recovery ? (
        <>
          <p className="callout" role="status">
            {ar
              ? "تم تقديم طلب الاسترداد للمراجعة."
              : "Refund request submitted for review."}
          </p>
          {ready && amount > 0 && (
            <button type="button" onClick={startAnother}>
              {ar ? "طلب استرداد آخر" : "New Refund Request"}
            </button>
          )}
        </>
      ) : (ready && amount > 0) || unresolved || recovery ? (
        <PreparationForm
          draftKey={draftKey}
          stage="refund.request"
          section="refundRequest"
          initial={{ kind }}
          path={base + "/refund-requests"}
          label={ar ? "تقديم طلب استرداد" : "Submit Refund Request"}
          recoveryReview={{
            scope: [patientId, visitId].join("|"),
            read: async (id) =>
              existingScopedRecord(
                base + "/refund-requests",
                id,
                (g) =>
                  g.visitId === visitId &&
                  g.patientId === patientId &&
                  Array.isArray(g.requests) &&
                  g.requests.length > 0 &&
                  g.requests.every((r: Row) => r.visitId === visitId),
              ),
            onAdopt: reload,
          }}
          body={(v) => ({
            kind: v.kind || "full",
            amountMinor:
              (v.kind || "full") === "full"
                ? amount
                : Math.round(Number(v.amount) * 100),
            reason: v.reason,
          })}
          onSaved={reload}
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
              max={ready ? amount / 100 : undefined}
              step="0.01"
              required
            />
          )}
          <Field
            name="reason"
            label={ar ? "السبب" : "Reason"}
            type="textarea"
            required
          />
        </PreparationForm>
      ) : (
        <>
          {ready && (
            <p data-empty-state="true">
              {emptyDataText(ar, "visitRefundablePayments")}
            </p>
          )}
          <button type="button" disabled>
            {ar ? "تقديم طلب استرداد" : "Submit Refund Request"}
          </button>
        </>
      )}
      <State resource={groups}>
        {(groups.data || []).map((group) => (
          <p key={group.id}>
            {money(Number(group.amountMinor), lang)} ·{" "}
            {(
              {
                requested: ar ? "بانتظار المراجعة" : "Awaiting Review",
                approved: ar ? "تمت الموافقة" : "Approved",
                executed: ar ? "تم الاسترداد" : "Refunded",
                rejected: ar ? "مرفوض" : "Rejected",
                mixed: ar ? "قيد المعالجة" : "In Progress",
              } as Record<string, string>
            )[group.status] || group.status}
          </p>
        ))}
        <More resource={groups} />
      </State>
    </details>
  );
}
