import { useState, useRef, useEffect, type ReactNode } from "react";
import { api, field, list, type Row } from "./api";
import { receptionCommandPermissions } from "./reception-state";
import { isReceptionAttemptRunning } from "./reception-command";
import {
  configuredTransferType,
  type VisitPaymentMode,
  type VisitTransferType,
} from "./visit-payment-choice";
import {
  Field,
  State,
  More,
  money,
  timestamp,
  useApp,
  useResource,
} from "./ui";
import {
  PreparationForm,
  usePreparationDraft,
  existingScopedRecord,
} from "./visit-preparation-form";
export function VisitPayments({
  patientId,
  visitId,
  appointmentId,
  clinic,
  draftKey,
  preferredMethod,
  preferredTransferType,
  feeMinor,
  collapseAdministration = false,
}: {
  patientId: string;
  visitId?: string;
  appointmentId?: string;
  clinic: Row;
  draftKey: string;
  preferredMethod?: VisitPaymentMode;
  preferredTransferType?: VisitTransferType;
  feeMinor?: number;
  collapseAdministration?: boolean;
}) {
  const app = useApp(),
    { actor, lang, receptionAccessPending, receptionDrafts } = app,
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
  const registerDraft = receptionDrafts.current[draftKey + ":register"];
  const registerRecovery =
    !!registerDraft?.versions["reviewRequired:register.manage"] ||
    (registerDraft?.attempts["register.manage"] &&
      registerDraft.attempts["register.manage"].status !== "confirmed");
  const adoptedReceipt = can("payments.record")
    ? draft.sections.paymentRecord?.__adopted
    : undefined;
  const transferAttempt = can("payments.record")
    ? draft.attempts["transfer.report"]
    : undefined;
  const unresolvedCash =
    !!receiptAttempt &&
    (receiptAttempt.status === "uncertain" ||
      isReceptionAttemptRunning(receiptAttempt));
  const unresolvedTransfer =
    !!transferAttempt &&
    (transferAttempt.status === "uncertain" ||
      isReceptionAttemptRunning(transferAttempt));
  const cashRecovery =
    unresolvedCash || !!draft.versions["reviewRequired:payment.record"];
  const transferRecovery =
    unresolvedTransfer || !!draft.versions["reviewRequired:transfer.report"];
  const selectedMethod = unresolvedTransfer
    ? "transfer"
    : unresolvedCash
      ? "cash"
      : preferredMethod;
  const showCashEntry =
    selectedMethod === undefined || selectedMethod === "cash" || cashRecovery;
  const showTransferEntry =
    selectedMethod === undefined ||
    selectedMethod === "transfer" ||
    transferRecovery;
  const frozenChannelId = unresolvedTransfer
    ? String(transferAttempt?.body.channelId || "")
    : "";
  const configuredChannels = list(clinic.paymentChannels);
  const transferChannels = configuredChannels.filter(
    (channel) =>
      channel.enabled &&
      (!preferredTransferType ||
        configuredTransferType(channel.type) === preferredTransferType),
  );
  const channelOptions = transferChannels.map((channel) => ({
    value: String(channel.id),
    label: channel.label + " · " + channel.account,
  }));
  if (
    frozenChannelId &&
    !channelOptions.some((option) => option.value === frozenChannelId)
  ) {
    const original = configuredChannels.find(
      (channel) => channel.id === frozenChannelId,
    );
    channelOptions.push({
      value: frozenChannelId,
      label: original
        ? original.label + " · " + original.account
        : (ar ? "قناة الطلب السابق: " : "Original request channel: ") +
          frozenChannelId,
    });
  }
  const confirmedReceipt =
    receiptAttempt?.status === "confirmed"
      ? receiptAttempt.result?.id
      : adoptedReceipt?.id;
  const futureBooking = !!appointmentId && !visitId;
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
  const fundingMode = can("appointments.manage") ? "readable" : "unreadable";
  const fundingAllowsContinuation =
    fundingMode === "unreadable" ||
    (!appointments.loading &&
      !appointments.fetching &&
      !appointments.error &&
      Number(funding?.outstandingMinor) > 0);
  const allocations = useResource<Row>(
    read && selected ? "/staff/payments/" + selected + "/allocations" : null,
  );
  const holdAttempt = confirmedReceipt
    ? receptionDrafts.current[draftKey + ":allocate:" + confirmedReceipt]
        ?.attempts["payment.allocate"]
    : undefined;
  const allocationDraft = confirmedReceipt
    ? receptionDrafts.current[draftKey + ":allocate:" + confirmedReceipt]
    : undefined;
  const hold =
    allocationDraft?.sections.allocation?.__adopted ??
    (holdAttempt?.status === "confirmed" ? holdAttempt.result : undefined);
  const completedHold =
    futureBooking &&
    hold?.state === "held" &&
    field(hold, "appointmentId") === appointmentId &&
    field(hold, "paymentId") === confirmedReceipt &&
    Number(field(hold, "amountMinor")) ===
      Number(
        allocationDraft?.sections.allocation?.__adopted
          ? field(hold, "amountMinor")
          : holdAttempt?.body.amountMinor,
      ) &&
    Number(hold.version) > 0;
  const allocationRecovery =
    !!allocationDraft?.versions["reviewRequired:payment.allocate"];
  const proofPath =
    futureBooking &&
    can("payments.record") &&
    completedHold &&
    hold?.id &&
    !allocationRecovery &&
    !draft.versions["reviewRequired:payment.record"]
      ? "/staff/appointments/" +
        encodeURIComponent(appointmentId!) +
        "/advance-payments?patientId=" +
        encodeURIComponent(patientId) +
        "&paymentId=" +
        encodeURIComponent(confirmedReceipt) +
        "&id=" +
        encodeURIComponent(hold.id)
      : null;
  const currentProof = useResource<Row[]>(proofPath);
  const checkedHold = currentProof.data?.find((p) => p.id === hold?.id);
  const validCurrentHold =
    !!checkedHold &&
    field(checkedHold, "appointmentId") === appointmentId &&
    field(checkedHold, "paymentId") === confirmedReceipt &&
    field(checkedHold, "patientId") === patientId &&
    field(checkedHold, "paymentPatientId") === patientId &&
    !field(checkedHold, "paymentVisitId") &&
    !field(checkedHold, "visitId") &&
    field(checkedHold, "appointmentStatus") === "scheduled" &&
    Number(field(checkedHold, "appointmentVersion")) > 0 &&
    checkedHold.state === "held" &&
    checkedHold.version === hold?.version &&
    Number(field(checkedHold, "amountMinor")) ===
      Number(field(hold, "amountMinor"));
  const [continuationBusy, setContinuationBusy] = useState(false),
    [continuationError, setContinuationError] = useState("");
  const scope = [
    patientId,
    visitId,
    appointmentId,
    draftKey,
    confirmedReceipt,
    hold?.id,
  ].join("|");
  const live = useRef({ app, scope, fundingMode, fundingAllowsContinuation }),
    mounted = useRef(true),
    owner = useRef(actor?.id).current;
  live.current = { app, scope, fundingMode, fundingAllowsContinuation };
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const ownsContinuation = () =>
    mounted.current &&
    live.current.scope === scope &&
    live.current.app.actor?.id === owner &&
    !live.current.app.receptionAccessPending &&
    receptionDrafts.current[draftKey] === draft &&
    !!live.current.app.actor &&
    receptionCommandPermissions(live.current.app.actor)["payment.record"] &&
    receptionCommandPermissions(live.current.app.actor)["payment.allocate"] &&
    !draft.versions["reviewRequired:payment.record"] &&
    !allocationDraft?.versions["reviewRequired:payment.allocate"] &&
    (!receiptAttempt || receiptAttempt.status === "confirmed") &&
    (!holdAttempt || holdAttempt.status === "confirmed");
  const startAnotherReceipt = async () => {
    if (
      !ownsContinuation() ||
      continuationBusy ||
      !proofPath ||
      !checkedHold ||
      !validCurrentHold ||
      !live.current.fundingAllowsContinuation ||
      (!receiptAttempt && !adoptedReceipt)
    )
      return;
    const authority = live.current.app.actor,
      access = live.current.app.accessRevision,
      intentFundingMode = live.current.fundingMode;
    setContinuationBusy(true);
    setContinuationError("");
    try {
      const current = await existingScopedRecord(
        proofPath,
        hold.id,
        (p) =>
          field(p, "patientId") === patientId &&
          field(p, "paymentPatientId") === patientId &&
          field(p, "paymentId") === confirmedReceipt &&
          field(p, "appointmentId") === appointmentId,
      );
      if (
        !ownsContinuation() ||
        live.current.app.actor !== authority ||
        live.current.app.accessRevision !== access
      )
        return;
      if (JSON.stringify(current) !== JSON.stringify(checkedHold)) {
        if (allocationDraft)
          allocationDraft.versions["reviewRequired:payment.allocate"] = 1;
        setContinuationError(
          ar
            ? "تغير المقدم؛ راجع العملية الحالية المسجلة قبل إيصال آخر."
            : "Advance changed; review the current audited operation before another receipt.",
        );
        return;
      }
      // The exact hold can stay unchanged while other receipts cover the booking.
      // Commit only against the current funding snapshot and the user's original mode.
      if (
        live.current.fundingMode !== intentFundingMode ||
        !live.current.fundingAllowsContinuation
      ) {
        setContinuationError(
          ar
            ? "تغيرت تغطية الموعد أو تعذرت قراءتها؛ راجع التغطية الحالية قبل إيصال آخر."
            : "Booking coverage changed or is unavailable; review current coverage before another receipt.",
        );
        return;
      }
      const key = draftKey + ":receipt:" + confirmedReceipt;
      receptionDrafts.current[key] = {
        key,
        context: { patientId, visitId, appointmentId },
        completedStages: ["payment.record", "payment.allocate"],
        versions: {},
        sections: {
          ...(adoptedReceipt
            ? { paymentRecord: { __adopted: adoptedReceipt } }
            : {}),
          allocation: { __adopted: current },
        },
        attempts: {
          ...(receiptAttempt ? { "payment.record": receiptAttempt } : {}),
          ...(holdAttempt ? { "payment.allocate": holdAttempt } : {}),
        },
      };
      delete draft.attempts["payment.record"];
      delete draft.sections.paymentRecord;
      delete draft.sections.allocation;
      setSelected("");
      reload();
    } catch (e) {
      if (ownsContinuation()) setContinuationError((e as Error).message);
    } finally {
      if (mounted.current) setContinuationBusy(false);
    }
  };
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
  const checkedPayment = (id: string) =>
    existingScopedRecord(
      "/staff/payments" +
        query +
        (visitId ? "&visitId=" + encodeURIComponent(visitId) : ""),
      id,
      (p) =>
        field(p, "patientId") === patientId &&
        (field(p, "visitId") || "") === (visitId || ""),
    );
  const reportReview = (exactId?: string) => ({
    scope: [patientId, visitId, appointmentId, exactId].join("|"),
    read: async (id: string) => {
      if (exactId && id !== exactId)
        throw new Error("Transfer must retain its original report identity");
      const current = await existingScopedRecord(
        "/staff/transfer-reports" +
          query +
          (futureBooking
            ? "&appointmentId=" + encodeURIComponent(appointmentId!)
            : visitId
              ? "&visitId=" + encodeURIComponent(visitId)
              : ""),
        id,
        (r) =>
          field(r, "patientId") === patientId &&
          (field(r, "visitId") || "") === (visitId || "") &&
          (field(r, "appointmentId") || "") ===
            (futureBooking ? appointmentId : ""),
      );
      return current;
    },
    onAdopt: () => reload(),
  });
  const registerReview = {
    scope: [patientId, visitId, appointmentId].join("|"),
    read: async (id: string) => {
      const current = await api<Row>(
        "/staff/register/" + encodeURIComponent(id),
      );
      if (
        current.id !== id ||
        !field(current, "openedBy") ||
        !field(current, "openedAt") ||
        !!field(current, "closedAt") !== !!field(current, "closedBy")
      )
        throw new Error("Register audit identity mismatch");
      return current;
    },
    onAdopt: () => reload(),
  };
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
    <section className="reception-visit-payments">
      <h3>{ar ? "التحصيل والتسوية" : "Payments and settlement"}</h3>
      {feeMinor !== undefined && (
        <div className="registration-price">
          <small>{ar ? "رسوم الكشف" : "Visit fee"}</small>
          <strong>{money(feeMinor, lang)}</strong>
          <span>
            {selectedMethod === "transfer"
              ? ar
                ? "تحويل بانتظار التحقق"
                : "Transfer awaiting verification"
              : selectedMethod === "later"
                ? ar
                  ? "غير مدفوع"
                  : "Unpaid"
                : ar
                  ? "دفع نقدي"
                  : "Cash payment"}
          </span>
        </div>
      )}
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
      {futureBooking && confirmedReceipt && !completedHold && (
        <p>
          {ar
            ? "تم حفظ الإيصال؛ خصص رصيده لهذا الموعد."
            : "Receipt saved; reserve its credit for this booking."}
        </p>
      )}
      {can("payments.record") && (
        <details
          open={
            selectedMethod === "cash" ||
            (!collapseAdministration && selectedMethod === undefined) ||
            !!receiptAttempt ||
            !!adoptedReceipt ||
            !!registerRecovery ||
            !!draft.versions["reviewRequired:payment.record"]
          }
        >
          <summary>
            {ar ? "الخزنة والإيصال النقدي" : "Register and cash receipt"}
          </summary>
          <State resource={register}>
            {register.data ? (
              <>
                <p>
                  {ar ? "الخزنة مفتوحة" : "Register open"} · {register.data.id}
                </p>
                <CashRegisterAdministration
                  collapsed={collapseAdministration}
                  ar={ar}
                  recovery={!!registerRecovery}
                >
                  <PreparationForm
                    draftKey={draftKey + ":register"}
                    stage="register.manage"
                    recoveryReview={registerReview}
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
                </CashRegisterAdministration>
              </>
            ) : (
              <PreparationForm
                draftKey={draftKey + ":register"}
                stage="register.manage"
                recoveryReview={registerReview}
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
          {showCashEntry && !(futureBooking && confirmedReceipt) && (
            <PreparationForm
              draftKey={draftKey}
              stage="payment.record"
              recoveryReview={{
                scope: [patientId, visitId, appointmentId].join("|"),
                read: async (id) => {
                  const payment = await existingScopedRecord(
                    "/staff/payments" +
                      query +
                      (visitId
                        ? "&visitId=" + encodeURIComponent(visitId)
                        : ""),
                    id,
                    (p) =>
                      field(p, "patientId") === patientId &&
                      (field(p, "visitId") || "") === (visitId || "") &&
                      p.method === "cash" &&
                      Number(field(p, "amountMinor")) > 0,
                  );
                  const balance = await api<Row>(
                    "/staff/payments/" +
                      encodeURIComponent(id) +
                      "/allocations",
                  );
                  if (balance.paymentId !== id)
                    throw new Error("Receipt balance identity mismatch");
                  return { ...payment, balance };
                },
                onAdopt: (p) => {
                  draft.sections.paymentRecord = { __adopted: p };
                  setSelected(futureBooking ? p.id : "");
                  reload();
                },
              }}
              section="paymentRecord"
              initial={feeMinor ? { amount: String(feeMinor / 100) } : {}}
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
      {can("payments.record") &&
        showCashEntry &&
        completedHold &&
        !allocationRecovery &&
        !draft.versions["reviewRequired:payment.record"] &&
        validCurrentHold &&
        fundingAllowsContinuation && (
          <div>
            {!can("appointments.manage") && (
              <p>
                {ar
                  ? "تغطية الموعد المتبقية غير متاحة بصلاحيتك الحالية. سجل فقط المال المستلم فعليًا؛ ويلزم مراجعة التغطية بواسطة موظف مخول."
                  : "Remaining booking coverage is unavailable with your current access. Record only money actually received; authorized staff must review coverage."}
              </p>
            )}
            <button
              disabled={continuationBusy || !app.online}
              onClick={() => void startAnotherReceipt()}
            >
              {ar ? "بدء إيصال نقدي آخر" : "Start another cash receipt"}
            </button>
          </div>
        )}
      {proofPath && !allocationRecovery && (
        <State resource={currentProof}>
          {!validCurrentHold && (
            <div role="alert">
              <p>
                {ar
                  ? "يلزم مراجعة المقدم الموجود؛ غياب الإثبات لا يثبت عدم تنفيذ العملية."
                  : "Review the existing advance; missing proof does not establish that the operation failed."}
              </p>
              <button
                onClick={() => {
                  if (!ownsContinuation() || !allocationDraft) return;
                  allocationDraft.versions["reviewRequired:payment.allocate"] =
                    1;
                  setContinuationError(
                    ar
                      ? "راجع العملية الحالية المسجلة."
                      : "Review the current audited operation.",
                  );
                }}
              >
                {ar ? "مراجعة المقدم الحالي" : "Review current advance"}
              </button>
            </div>
          )}
        </State>
      )}
      {continuationError && <p role="alert">{continuationError}</p>}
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
      {selected &&
        can("payments.record") &&
        !(
          completedHold &&
          selected === confirmedReceipt &&
          !allocationRecovery
        ) && (
          <State resource={allocations}>
            <p>
              {ar ? "الرصيد غير المخصص" : "Unallocated credit"}:{" "}
              {money(allocations.data?.unallocatedMinor, lang)}
            </p>
            <PreparationForm
              draftKey={draftKey + ":allocate:" + selected}
              stage="payment.allocate"
              recoveryReview={{
                scope: [patientId, visitId, appointmentId, selected].join("|"),
                read: async (id) => {
                  const payment = await checkedPayment(selected);
                  if (futureBooking) {
                    const link = await existingScopedRecord(
                      "/staff/appointments/" +
                        encodeURIComponent(appointmentId!) +
                        "/advance-payments?patientId=" +
                        encodeURIComponent(patientId) +
                        "&paymentId=" +
                        encodeURIComponent(selected) +
                        "&id=" +
                        encodeURIComponent(id),
                      id,
                      (l) =>
                        field(l, "patientId") === patientId &&
                        field(l, "paymentPatientId") === patientId &&
                        field(l, "paymentId") === selected &&
                        field(l, "appointmentId") === appointmentId &&
                        (field(l, "paymentVisitId") || "") ===
                          (field(payment, "visitId") || "") &&
                        Number(l.version) > 0,
                    );
                    return { ...link, payment };
                  }
                  const balance = await api<Row>(
                    "/staff/payments/" +
                      encodeURIComponent(selected) +
                      "/allocations",
                  );
                  const allocation = balance.allocations?.find(
                    (a: Row) => a.id === id,
                  );
                  const charge =
                    allocation &&
                    (await existingScopedRecord(
                      "/staff/charges" +
                        query +
                        (visitId
                          ? "&visitId=" + encodeURIComponent(visitId)
                          : ""),
                      field(allocation, "chargeId"),
                      (c) =>
                        field(c, "patientId") === patientId &&
                        (field(c, "visitId") || "") === (visitId || "") &&
                        !field(c, "originalId"),
                    ));
                  if (
                    !allocation ||
                    balance.paymentId !== selected ||
                    field(allocation, "paymentId") !== selected ||
                    !charge
                  )
                    throw new Error(
                      "Original allocation/charge identity mismatch",
                    );
                  return { ...allocation, payment, charge, balance };
                },
                onAdopt: (record) => {
                  const target =
                    receptionDrafts.current[draftKey + ":allocate:" + selected];
                  if (target)
                    target.sections.allocation = { __adopted: record };
                  reload();
                },
              }}
              section="allocation"
              initial={
                appointmentId && selected === confirmedReceipt
                  ? {
                      amount: String(
                        (receiptAttempt?.body.amountMinor ??
                          adoptedReceipt?.amountMinor) / 100,
                      ),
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
      {can("payments.record") && showTransferEntry && (
        <details open={selectedMethod === "transfer" || transferRecovery}>
          <summary>{ar ? "تسجيل تحويل" : "Report transfer"}</summary>
          {unresolvedTransfer && (
            <p role="status">
              {ar
                ? "التحويل السابق لم تُحسم نتيجته؛ تُعاد بياناته وقناته الأصلية بنفس الطلب."
                : "The previous transfer is unresolved; retry its original details and channel with the same request."}
            </p>
          )}
          <PreparationForm
            draftKey={draftKey}
            stage="transfer.report"
            recoveryReview={reportReview()}
            section="transferReport"
            initial={feeMinor ? { amount: String(feeMinor / 100) } : {}}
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
              defaultValue={frozenChannelId || undefined}
              options={channelOptions}
            />
            {preferredTransferType && !channelOptions.length && (
              <p role="status">
                {ar
                  ? "لا توجد قناة مفعّلة لنوع التحويل المختار ضمن إعدادات العيادة."
                  : "No enabled channel for the selected transfer type is configured in the clinic."}
              </p>
            )}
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
            {can("payments.verify") &&
              (r.status === "pending" ||
                receptionDrafts.current[draftKey + ":verify:" + r.id]?.versions[
                  "reviewRequired:payment.verify"
                ]) && (
                <PreparationForm
                  draftKey={draftKey + ":verify:" + r.id}
                  stage="payment.verify"
                  recoveryReview={reportReview(r.id)}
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
            recoveryReview={{
              scope: [patientId, visitId, appointmentId].join("|"),
              read: async (id) => {
                const refund = await existingScopedRecord(
                  "/staff/refunds" + query,
                  id,
                  (r) =>
                    field(r, "patientId") === patientId &&
                    Number(r.version) > 0,
                );
                const payment = await checkedPayment(
                  field(refund, "paymentId"),
                );
                return { ...refund, payment };
              },
              onAdopt: () => reload(),
            }}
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

function CashRegisterAdministration({
  collapsed,
  ar,
  recovery,
  children,
}: {
  collapsed: boolean;
  ar: boolean;
  recovery: boolean;
  children: ReactNode;
}) {
  return collapsed ? (
    <details open={recovery}>
      <summary>
        {ar ? "إدارة وإغلاق الخزنة" : "Manage and close register"}
      </summary>
      {children}
    </details>
  ) : (
    <>{children}</>
  );
}
