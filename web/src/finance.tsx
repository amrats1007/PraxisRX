import { hasOperation } from "./permissions";
import { useEffect, useState } from "react";
import { PatientName } from "./patient-name";
import { ApplicationScope } from "./application-access";
import { api, field, list, children, type Row } from "./api";
import { Attachments } from "./communication";
import {
  AdministrationSection,
  AdministrationStatus,
  AdministrationSummary,
  AdministrationToolbar,
  useAdministrationDesign,
} from "./administration-design";
import "./administration-operations.css";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  Field,
  money,
  More,
  Rows,
  SelectPatient,
  State,
  timestamp,
  useApp,
  useResource,
} from "./ui";
function PaymentAllocations({
  payment,
  charges,
}: {
  payment: Row;
  charges: Row[];
}) {
  const { lang, t } = useApp();
  const r = useResource<Row>("/staff/payments/" + payment.id + "/allocations");
  return (
    <Card
      title={
        lang === "ar" ? "تخصيص الإيصال للرسوم" : "Allocate receipt to charges"
      }
    >
      <State resource={r}>
        <p className="callout">
          {payment.reference || payment.id} ·{" "}
          {lang === "ar" ? "رصيد متاح" : "Available credit"}:{" "}
          {money(r.data?.unallocatedMinor, lang)}
        </p>
        <Rows
          emptyContext="paymentAllocations"
          rows={r.data?.allocations || []}
          columns={[
            {
              key: "chargeId",
              title: lang === "ar" ? "الرسوم الأصلية" : "Original charge",
              render: (row) =>
                charges.find((c) => c.id === row.chargeId)?.description ||
                row.chargeId,
            },
            {
              key: "amountMinor",
              title: t("amount"),
              render: (row) => money(row.amountMinor, lang),
            },
            { key: "reason", title: t("reason") },
            {
              key: "createdAt",
              title: t("date"),
              render: (row) => date(row.createdAt, lang),
            },
          ]}
        />
        <CommandForm
          onSubmit={(v) =>
            api("/staff/payments/" + payment.id + "/allocations", "POST", {
              chargeId: v.chargeId,
              amountMinor: Math.round(Number(v.amount) * 100),
              reason: v.reason,
            })
          }
        >
          <Field
            name="chargeId"
            label={lang === "ar" ? "الرسوم الأصلية" : "Original charge"}
            required
            options={charges
              .filter((c) => !c.originalId)
              .map((c) => ({
                value: c.id,
                label: c.description + " · " + money(c.outstandingMinor, lang),
              }))}
          />
          <Field
            name="amount"
            label={t("amount")}
            type="number"
            step="0.01"
            required
            help={
              lang === "ar"
                ? "موجب لتخصيص الرصيد، سالب لتحرير تخصيص سابق."
                : "Positive allocates credit; negative releases an existing allocation."
            }
          />
          <Field name="reason" label={t("reason")} required />
        </CommandForm>
      </State>
    </Card>
  );
}
export function Finance({
  guardian = false,
  administrative = false,
  administrativeView,
  clinic,
}: {
  guardian?: boolean;
  administrative?: boolean;
  administrativeView?: "payments" | "charges" | "refunds";
  clinic: Row;
}) {
  const { t, lang, actor, workflowContext, updateWorkflowContext } = useApp();
  const administrationDesign = useAdministrationDesign();
  const Panel = administrationDesign ? AdministrationSection : Card;
  const Toolbar = administrationDesign ? AdministrationToolbar : "div";
  const Summary = administrationDesign ? AdministrationSummary : "div";
  const can = (permission: string) =>
    !!actor?.permissions.some((item) => item === "*" || item === permission);
  const [patientId, setPatient] = useState(
    administrative ? "" : workflowContext?.patientId || "",
  );
  const isolated = administrative && !!administrativeView;
  const canReadFinance =
    guardian ||
    [
      "payments.read",
      "refunds.read",
      "payments.record",
      "payments.verify",
      "refunds.request",
      "refunds.approve",
      "refunds.execute",
    ].some(can);
  const reads = (view: "payments" | "charges" | "refunds") =>
    !isolated || (administrativeView === view && canReadFinance);
  const [selectedTab, setTab] = useState(
    administrative ? "refunds" : "payments",
  );
  const tab = isolated ? administrativeView : selectedTab;
  useEffect(() => {
    setTab(administrative ? "refunds" : "payments");
  }, [administrative]);
  const [allocationPayment, setAllocationPayment] = useState<Row | null>(null);
  const prefix = guardian ? "/guardian" : "/staff";
  const patients = useResource<any>(
    guardian
      ? "/guardian/children"
      : can("patients.read")
        ? "/staff/patients?search="
        : null,
  );
  const charges = useResource<Row[]>(
    !reads("charges")
      ? null
      : patientId
        ? prefix + "/charges?patientId=" + patientId
        : !guardian
          ? "/staff/charges"
          : null,
    "page",
  );
  const payments = useResource<Row[]>(
    !reads("payments")
      ? null
      : patientId
        ? prefix + "/payments?patientId=" + patientId
        : !guardian
          ? "/staff/payments"
          : null,
    "page",
  );
  const transfers = useResource<Row[]>(
    isolated ||
      (!guardian &&
        !(
          can("payments.read") ||
          can("payments.record") ||
          can("payments.verify")
        ))
      ? null
      : patientId
        ? prefix + "/transfer-reports?patientId=" + patientId
        : !guardian
          ? "/staff/transfer-reports"
          : null,
    "page",
  );
  const refunds = useResource<Row[]>(
    !reads("refunds") ||
      (!guardian &&
        !(
          can("refunds.read") ||
          can("refunds.request") ||
          can("refunds.approve") ||
          can("refunds.execute")
        ))
      ? null
      : patientId
        ? prefix + "/refunds?patientId=" + patientId
        : !guardian
          ? "/staff/refunds"
          : null,
    "page",
  );
  const register = useResource<Row>(
    !guardian &&
      !administrative &&
      (can("payments.read") || can("payments.record"))
      ? "/staff/register"
      : null,
  );
  const visits = useResource<Row[]>(
    !isolated && !guardian && can("patients.read") && patientId
      ? "/staff/visits?patientId=" + patientId
      : null,
  );
  const settings = useResource<any>(
    isolated
      ? null
      : guardian
        ? "/guardian/payment-channels"
        : can("patients.read")
          ? "/staff/workflow-settings"
          : null,
  );
  const channels = list(
    guardian
      ? settings.data
      : settings.data?.paymentChannels || clinic.paymentChannels,
  );
  const summary = useResource<Row>(
    patientId && (!isolated || canReadFinance)
      ? prefix + "/financial-summary?patientId=" + patientId
      : null,
  );
  const patientOptions = [...children(patients.data)];
  if (
    !administrative &&
    workflowContext?.patientId &&
    !patientOptions.some((patient) => patient.id === workflowContext.patientId)
  )
    patientOptions.push({
      id: workflowContext.patientId,
      name: workflowContext.patientName || t("patient"),
    });
  return (
    <ApplicationScope
      id={
        tab === "charges"
          ? "charges"
          : tab === "refunds"
            ? "refunds"
            : "payments"
      }
    >
      {(!administrative || can("patients.read")) && (
        <Toolbar className="toolbar finance-toolbar">
          <SelectPatient
            patients={patientOptions}
            value={patientId}
            onChange={(id) => {
              setPatient(id);
              if (!administrative)
                updateWorkflowContext?.({
                  patientId: id,
                  patientName: children(patients.data).find(
                    (patient) => patient.id === id,
                  )?.name,
                  visitId: "",
                });
            }}
          />
          {guardian && (
            <More
              resource={patients}
              label={
                lang === "ar" ? "تحميل مرضى إضافيين" : "Load more patients"
              }
            />
          )}
        </Toolbar>
      )}
      {!administrative &&
        patientId &&
        workflowContext?.patientId === patientId && (
          <p className="callout">
            <PatientName>
              {workflowContext?.patientName || t("patient")}
            </PatientName>
            {workflowContext?.visitId
              ? lang === "ar"
                ? " · تحصيل للزيارة المحددة"
                : " · Payment for the selected visit"
              : ""}
          </p>
        )}
      {administrative && (!isolated || administrativeView === "refunds") && (
        <p className="callout">
          {lang === "ar"
            ? "مراجعة واعتماد وتنفيذ طلبات الاسترداد بحسب صلاحيتك."
            : "Review, approve and execute refund requests according to your permissions."}
        </p>
      )}
      <div
        key={patientId}
        className={`finance-context${administrationDesign ? " administration-finance" : ""}`}
      >
        {patientId && (
          <State resource={summary}>
            <Summary className="metrics">
              {[
                ["chargesMinor", "رسوم مسجلة", "Posted charges"],
                ["receiptsMinor", "مقبوضات مؤكدة", "Confirmed receipts"],
                ["accountBalanceMinor", "رصيد الحساب", "Account balance"],
                [
                  "chargeOutstandingMinor",
                  "رسوم غير مسددة",
                  "Outstanding charges",
                ],
                [
                  "unallocatedCreditMinor",
                  "رصيد مقدم غير مخصص",
                  "Unallocated advance credit",
                ],
              ].map(([key, ar, en]) => (
                <Card key={key}>
                  <p>{lang === "ar" ? ar : en}</p>
                  <strong>
                    {summary.data ? money(summary.data[key], lang) : "—"}
                  </strong>
                </Card>
              ))}
            </Summary>
          </State>
        )}
        {!isolated && (
          <nav className="tabs">
            {[
              ...(administrative
                ? ["refunds", "payments", "charges"]
                : [
                    "payments",
                    ...(guardian ||
                    can("payments.record") ||
                    can("payments.verify")
                      ? ["transfers"]
                      : []),
                    "charges",
                    ...(guardian || can("refunds.request") ? ["refunds"] : []),
                  ]),
              ...(!guardian && !administrative && can("payments.record")
                ? ["register"]
                : []),
            ].map((k) => (
              <button
                key={k}
                className={tab === k ? "active" : ""}
                onClick={() => setTab(k)}
              >
                {
                  (
                    {
                      payments: lang === "ar" ? "المدفوعات" : "Payments",
                      transfers: lang === "ar" ? "التحويلات" : "Transfers",
                      charges: lang === "ar" ? "الرسوم" : "Charges",
                      refunds: lang === "ar" ? "الاسترداد" : "Refunds",
                      register: lang === "ar" ? "الخزنة" : "Cash register",
                    } as Row
                  )[k]
                }
              </button>
            ))}
          </nav>
        )}
        {tab === "payments" && (
          <>
            <Panel
              title={lang === "ar" ? "المدفوعات المؤكدة" : "Settled payments"}
            >
              <State resource={payments}>
                <Rows
                  emptyContext={
                    guardian && !patientId
                      ? "guardianFinanceSelection"
                      : patientId
                        ? "patientSettledPayments"
                        : "settledPayments"
                  }
                  rows={payments.data || []}
                  onSelect={
                    !guardian && !administrative && can("payments.record")
                      ? (row) =>
                          setAllocationPayment({
                            ...row,
                            selectedPatientId: patientId,
                          })
                      : undefined
                  }
                  columns={[
                    {
                      key: "createdAt",
                      title: t("date"),
                      render: (r) => date(field(r, "createdAt"), lang),
                    },
                    {
                      key: "method",
                      title: lang === "ar" ? "الطريقة" : "Method",
                    },
                    {
                      key: "amountMinor",
                      title: t("amount"),
                      render: (r) => money(field(r, "amountMinor"), lang),
                    },
                    {
                      key: "reference",
                      title: lang === "ar" ? "المرجع" : "Reference",
                    },
                    ...(!guardian && can("payments.record")
                      ? [
                          {
                            key: "allocatedMinor",
                            title: lang === "ar" ? "مخصص للرسوم" : "Allocated",
                            render: (r: Row) => money(r.allocatedMinor, lang),
                          },
                          {
                            key: "unallocatedMinor",
                            title:
                              lang === "ar" ? "رصيد مقدم" : "Advance credit",
                            render: (r: Row) => money(r.unallocatedMinor, lang),
                          },
                        ]
                      : []),
                  ]}
                />
              </State>
            </Panel>
            {!guardian &&
              !administrative &&
              can("payments.record") &&
              allocationPayment &&
              allocationPayment.selectedPatientId === patientId && (
                <PaymentAllocations
                  payment={allocationPayment}
                  charges={charges.data || []}
                />
              )}
            {patientId &&
              !guardian &&
              !administrative &&
              can("payments.create") && (
                <Panel title={lang === "ar" ? "إيصال نقدي" : "Cash receipt"}>
                  <State resource={visits}>
                    <CommandForm
                      onSubmit={(v) =>
                        api("/staff/payments/cash", "POST", {
                          patientId,
                          amountMinor: Math.round(Number(v.amount) * 100),
                          reference: v.reference,
                          visitId: v.visitId || undefined,
                        })
                      }
                    >
                      <Field
                        name="visitId"
                        label={lang === "ar" ? "الزيارة" : "Visit"}
                        defaultValue={
                          workflowContext?.patientId === patientId
                            ? workflowContext?.visitId || ""
                            : ""
                        }
                        options={(visits.data || [])
                          .filter(
                            (v) => v.patientId === patientId && !v.cancelledAt,
                          )
                          .map((v) => ({
                            value: v.id,
                            label: date(v.arrivedAt, lang),
                          }))}
                        help={
                          lang === "ar"
                            ? "اتركها فارغة لدفعة مقدمة غير مخصصة"
                            : "Leave blank for an unallocated advance payment"
                        }
                      />
                      <Field
                        name="amount"
                        label={t("amount")}
                        type="number"
                        min={0.01}
                        step="0.01"
                        required
                      />
                      <Field
                        name="reference"
                        label={
                          lang === "ar" ? "مرجع الإيصال" : "Receipt reference"
                        }
                      />
                    </CommandForm>
                  </State>
                </Panel>
              )}
          </>
        )}
        {tab === "charges" && (
          <Card title={lang === "ar" ? "الرسوم" : "Charges"}>
            <State resource={charges}>
              <Rows
                emptyContext={
                  guardian && !patientId
                    ? "guardianFinanceSelection"
                    : patientId
                      ? "patientCharges"
                      : "charges"
                }
                rows={charges.data || []}
                columns={[
                  { key: "description", title: t("description") },
                  {
                    key: "amountMinor",
                    title: t("amount"),
                    render: (r) => money(field(r, "amountMinor"), lang),
                  },
                  {
                    key: "outstandingMinor",
                    title:
                      lang === "ar" ? "رسوم غير مسددة" : "Outstanding charge",
                    render: (r) =>
                      r.originalId ? "—" : money(r.outstandingMinor, lang),
                  },
                  {
                    key: "createdAt",
                    title: t("date"),
                    render: (r) => date(field(r, "createdAt"), lang),
                  },
                  ...(!guardian && !administrative && can("payments.record")
                    ? [
                        {
                          key: "actions",
                          title: t("actions"),
                          render: (r: Row) =>
                            !field(r, "originalId") ? (
                              <details>
                                <summary>
                                  {lang === "ar"
                                    ? "تسوية الرسوم"
                                    : "Adjust charge"}
                                </summary>
                                <CommandForm
                                  onSubmit={(v) =>
                                    api(
                                      "/staff/charges/" + r.id + "/adjust",
                                      "POST",
                                      {
                                        amountMinor: Math.round(
                                          Number(v.amount) * 100,
                                        ),
                                        reason: v.reason,
                                      },
                                    )
                                  }
                                >
                                  <Field
                                    name="amount"
                                    label={
                                      lang === "ar"
                                        ? "الفرق بالجنيه (موجب أو سالب)"
                                        : "Difference in EGP (positive or negative)"
                                    }
                                    type="number"
                                    step="0.01"
                                    required
                                  />
                                  <Field
                                    name="reason"
                                    label={t("reason")}
                                    required
                                  />
                                </CommandForm>
                              </details>
                            ) : null,
                        },
                      ]
                    : []),
                ]}
              />
            </State>
          </Card>
        )}
        {tab === "transfers" && (
          <>
            <Panel
              title={lang === "ar" ? "تقارير التحويل" : "Transfer reports"}
            >
              <State resource={transfers}>
                {(transfers.data || []).map((report) => (
                  <div className="transfer-row" key={report.id}>
                    <div>
                      <strong>
                        {money(field(report, "amountMinor"), lang)}
                      </strong>
                      <p>
                        {report.reference} ·{" "}
                        {date(field(report, "transferredAt"), lang)}
                      </p>
                      <Badge>{report.status}</Badge>
                    </div>
                    {!guardian &&
                      !administrative &&
                      can("payments.verify") &&
                      report.status === "pending" && (
                        <>
                          <Action
                            path={
                              "/staff/transfer-reports/" + report.id + "/verify"
                            }
                          >
                            {lang === "ar"
                              ? "تحقق من التحويل"
                              : "Verify transfer"}
                          </Action>
                          <details>
                            <summary>
                              {lang === "ar" ? "رفض التقرير" : "Reject report"}
                            </summary>
                            <CommandForm
                              submitAction="cancel"
                              onSubmit={(v) =>
                                api(
                                  "/staff/transfer-reports/" +
                                    report.id +
                                    "/reject",
                                  "POST",
                                  v,
                                )
                              }
                            >
                              <Field
                                name="reason"
                                label={t("reason")}
                                required
                              />
                            </CommandForm>
                          </details>
                        </>
                      )}
                  </div>
                ))}
              </State>
            </Panel>
            {patientId &&
              (guardian || (!administrative && can("payments.create"))) && (
                <Panel
                  title={
                    lang === "ar"
                      ? "تسجيل تحويل للتحقق"
                      : "Report transfer for verification"
                  }
                >
                  <Attachments patientId={patientId} guardian={guardian} />
                  <p className="muted">
                    {lang === "ar"
                      ? "التقرير لا يسوّي الرصيد حتى يتحقق الفريق من وصول المبلغ."
                      : "Reporting a transfer does not settle the balance until staff verify receipt."}
                  </p>
                  <CommandForm
                    onSubmit={(v) =>
                      api(prefix + "/transfer-reports", "POST", {
                        patientId,
                        amountMinor: Math.round(Number(v.amount) * 100),
                        channelId: v.channelId,
                        reference: v.reference,
                        transferredAt: timestamp(v.transferredAt),
                        proofId: v.proofId || undefined,
                      })
                    }
                  >
                    <Field
                      name="channelId"
                      label={lang === "ar" ? "قناة الدفع" : "Payment channel"}
                      required
                      options={channels
                        .filter((c) => c.enabled)
                        .map((c) => ({
                          value: c.id,
                          label: c.label + " · " + c.account,
                        }))}
                    />
                    <Field
                      name="amount"
                      label={t("amount")}
                      type="number"
                      min={0.01}
                      step="0.01"
                      required
                    />
                    <Field
                      name="reference"
                      label={
                        lang === "ar" ? "مرجع العملية" : "Transfer reference"
                      }
                      required
                    />
                    <Field
                      name="transferredAt"
                      label={t("time")}
                      type="datetime-local"
                      required
                    />
                    <Field
                      name="proofId"
                      label={
                        lang === "ar"
                          ? "رقم مرفق الإثبات"
                          : "Proof attachment ID"
                      }
                    />
                  </CommandForm>
                  {channels
                    .filter((c) => c.enabled)
                    .map((c) => (
                      <p className="callout" key={c.id}>
                        {c.label} · {c.beneficiary} · <bdi>{c.account}</bdi>
                        <br />
                        {c.instructions}
                      </p>
                    ))}
                </Panel>
              )}
          </>
        )}
        {tab === "refunds" && (
          <>
            <Panel
              title={lang === "ar" ? "طلبات الاسترداد" : "Refund requests"}
            >
              <State resource={refunds}>
                {administrationDesign && !(refunds.data || []).length && (
                  <div className="empty" data-empty-state="true">
                    {lang === "ar"
                      ? "لا توجد طلبات استرداد لعرضها."
                      : "There are no refund requests to display."}
                  </div>
                )}
                {(refunds.data || []).map((refund) => (
                  <div className="transfer-row" key={refund.id}>
                    <div>
                      <strong>
                        {money(field(refund, "amountMinor"), lang)}
                      </strong>
                      <p>{refund.reason}</p>
                      <Badge>{refund.status}</Badge>
                    </div>
                    {!guardian &&
                      administrative &&
                      can("refunds.approve") &&
                      refund.status === "requested" && (
                        <Action
                          path={"/staff/refunds/" + refund.id + "/approve"}
                          body={{ version: refund.version }}
                        >
                          {lang === "ar" ? "اعتماد" : "Approve"}
                        </Action>
                      )}
                    {!guardian &&
                      administrative &&
                      (can("refunds.approve") ||
                        (can("refunds.execute") &&
                          refund.status === "approved")) &&
                      ["requested", "approved"].includes(refund.status) && (
                        <details>
                          <summary>{t("actions")}</summary>
                          <CommandForm
                            submitAction="confirm"
                            onSubmit={(v) =>
                              api(
                                "/staff/refunds/" + refund.id + "/" + v.action,
                                "POST",
                                {
                                  version: refund.version,
                                  reason: v.reason,
                                  reference: v.reference,
                                },
                              )
                            }
                          >
                            <Field
                              name="action"
                              label={t("actions")}
                              required
                              options={[
                                ...(can("refunds.approve")
                                  ? [
                                      {
                                        value: "reject",
                                        label: lang === "ar" ? "رفض" : "Reject",
                                      },
                                    ]
                                  : []),
                                ...(refund.status === "approved" &&
                                can("refunds.execute")
                                  ? [
                                      {
                                        value: "execute",
                                        label:
                                          lang === "ar"
                                            ? "توثيق التنفيذ"
                                            : "Record execution",
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                            <Field name="reason" label={t("reason")} required />
                            <Field
                              name="reference"
                              label={
                                lang === "ar"
                                  ? "مرجع التنفيذ"
                                  : "Execution reference"
                              }
                            />
                          </CommandForm>
                        </details>
                      )}
                  </div>
                ))}
              </State>
            </Panel>
            {(guardian
              ? !!patientId
              : !administrative && can("refunds.request")) && (
              <Panel title={lang === "ar" ? "طلب استرداد" : "Request refund"}>
                <CommandForm
                  onSubmit={(v) =>
                    api(prefix + "/refunds", "POST", {
                      paymentId: v.paymentId,
                      amountMinor: Math.round(Number(v.amount) * 100),
                      reason: v.reason,
                    })
                  }
                >
                  <Field
                    name="paymentId"
                    label={
                      lang === "ar" ? "الإيصال الأصلي" : "Original payment"
                    }
                    required
                    options={(payments.data || []).map((p) => ({
                      value: p.id,
                      label:
                        money(field(p, "amountMinor"), lang) + " · " + p.id,
                    }))}
                  />
                  <Field
                    name="amount"
                    label={t("amount")}
                    type="number"
                    min={0.01}
                    step="0.01"
                    required
                  />
                  <Field name="reason" label={t("reason")} required />
                </CommandForm>
              </Panel>
            )}
          </>
        )}
        {tab === "register" && (
          <Panel title={lang === "ar" ? "جلسة الخزنة" : "Cash register shift"}>
            <State resource={register}>
              {register.data ? (
                <>
                  <p>
                    {date(field(register.data, "openedAt"), lang)} ·{" "}
                    {money(field(register.data, "openingMinor"), lang)}
                  </p>
                  <CommandForm
                    submitAction="lock"
                    onSubmit={(v) =>
                      api(
                        "/staff/register/" + register.data!.id + "/close",
                        "POST",
                        {
                          countedMinor: Math.round(Number(v.amount) * 100),
                          reason: v.reason,
                        },
                      )
                    }
                  >
                    <Field
                      name="amount"
                      label={
                        lang === "ar"
                          ? "المبلغ المعدود بالجنيه"
                          : "Counted cash (EGP)"
                      }
                      type="number"
                      min={0}
                      step="0.01"
                      required
                    />
                    <Field
                      name="reason"
                      label={
                        lang === "ar"
                          ? "سبب الفرق / ملاحظة الإغلاق"
                          : "Discrepancy reason / closing note"
                      }
                      type="textarea"
                    />
                  </CommandForm>
                </>
              ) : (
                <CommandForm
                  submitAction="unlock"
                  onSubmit={(v) =>
                    api("/staff/register/open", "POST", {
                      openingMinor: Math.round(Number(v.amount) * 100),
                    })
                  }
                >
                  <Field
                    name="amount"
                    label={
                      lang === "ar"
                        ? "رصيد الافتتاح بالجنيه"
                        : "Opening cash (EGP)"
                    }
                    type="number"
                    min={0}
                    step="0.01"
                    required
                  />
                </CommandForm>
              )}
            </State>
          </Panel>
        )}
      </div>
    </ApplicationScope>
  );
}
export function Stock({
  view,
}: {
  view?:
    "products" | "receipts" | "containers" | "reconciliation" | "movements";
}) {
  const { t, lang, actor } = useApp();
  const administrationDesign = useAdministrationDesign();
  const Panel = administrationDesign ? AdministrationSection : Card;
  const Summary = administrationDesign ? AdministrationSummary : "div";
  const r = useResource<Row>("/staff/stock");
  const movements = useResource<Row[]>(
    view === "movements" ? "/staff/stock/movements" : null,
    "page",
  );
  const [selected, setSelected] = useState<Row | null>(null);
  useEffect(() => setSelected(null), [view]);
  const show = (section: typeof view) => !view || view === section;
  const actions =
    view === "containers"
      ? ["open", "quarantine", "release"]
      : view === "reconciliation"
        ? ["adjust"]
        : view === "movements"
          ? ["waste"]
          : ["open", "quarantine", "release", "adjust", "waste"];
  const content = (
    <State resource={r}>
      {show("products") &&
        (!administrationDesign || list(r.data?.products).length > 0) && (
          <Summary className="metrics">
            {list(r.data?.products).map((p) => (
              <Card key={p.id}>
                <p>{p.name}</p>
                <strong>
                  {p.balance} <small>{p.unit}</small>
                </strong>
                {p.low && (
                  <Badge>{lang === "ar" ? "مخزون منخفض" : "Low stock"}</Badge>
                )}
              </Card>
            ))}
          </Summary>
        )}
      {administrationDesign &&
        show("products") &&
        !list(r.data?.products).length && (
          <div
            className="administration-operation-empty"
            data-empty-state="true"
          >
            <strong>
              {lang === "ar"
                ? "لا توجد منتجات في المخزون"
                : "No inventory products yet"}
            </strong>
            <p>
              {hasOperation(actor, "stock.create")
                ? lang === "ar"
                  ? "أضف منتجًا وحدد وحدته قبل تسجيل أول توريد."
                  : "Add a product and its unit before recording the first receipt."
                : lang === "ar"
                  ? "ستظهر المنتجات وأرصدتها هنا بعد إضافتها."
                  : "Products and their balances will appear here when added."}
            </p>
          </div>
        )}
      {(show("products") || show("receipts")) && (
        <div
          className={
            administrationDesign
              ? `administration-stock-forms${view ? " administration-stock-forms-single" : ""}`
              : "two-columns"
          }
        >
          {show("products") && hasOperation(actor, "stock.create") && (
            <Panel title={lang === "ar" ? "إضافة منتج" : "Add product"}>
              <CommandForm
                onSubmit={(v) =>
                  api("/staff/stock/products", "POST", {
                    ...v,
                    unitsPerContainer: Number(v.unitsPerContainer),
                    lowStock: Number(v.lowStock),
                    openHours: Number(v.openHours),
                  })
                }
              >
                <Field name="name" label={t("name")} required />
                <Field
                  name="unit"
                  label={lang === "ar" ? "وحدة القياس" : "Unit"}
                  required
                />
                <Field
                  name="unitsPerContainer"
                  label={
                    lang === "ar" ? "الوحدات في العبوة" : "Units per container"
                  }
                  type="number"
                  min={1}
                  required
                />
                <Field
                  name="lowStock"
                  label={
                    lang === "ar" ? "حد تنبيه المخزون" : "Low stock threshold"
                  }
                  type="number"
                  min={0}
                  required
                />
                <Field
                  name="openHours"
                  label={
                    lang === "ar"
                      ? "الصلاحية بعد الفتح بالساعات (0 دون حد إضافي)"
                      : "Hours after opening (0 for no extra limit)"
                  }
                  type="number"
                  min={0}
                  required
                />
              </CommandForm>
            </Panel>
          )}
          {show("receipts") && hasOperation(actor, "stock.create") && (
            <Panel title={lang === "ar" ? "استلام توريد" : "Receive stock"}>
              <CommandForm
                onSubmit={(v) =>
                  api("/staff/stock/receive", "POST", {
                    ...v,
                    expiresAt: timestamp(v.expiresAt),
                    containers: Number(v.containers),
                  })
                }
              >
                <Field
                  name="productId"
                  label={lang === "ar" ? "المنتج" : "Product"}
                  required
                  options={list(r.data?.products).map((p) => ({
                    value: p.id,
                    label: p.name,
                  }))}
                />
                <Field
                  name="lotNumber"
                  label={lang === "ar" ? "رقم التشغيلة" : "Lot number"}
                  required
                />
                <Field
                  name="expiresAt"
                  label={lang === "ar" ? "انتهاء الصلاحية" : "Expiry"}
                  type="datetime-local"
                  required
                />
                <Field
                  name="containers"
                  label={lang === "ar" ? "عدد العبوات" : "Container count"}
                  type="number"
                  min={1}
                  required
                />
              </CommandForm>
            </Panel>
          )}
        </div>
      )}
      {view === "receipts" && (
        <Panel
          title={lang === "ar" ? "الدفعات والتوريدات" : "Lots and receipts"}
        >
          <Rows
            emptyContext="stockLots"
            rows={list(r.data?.lots)}
            columns={[
              {
                key: "lotNumber",
                title: lang === "ar" ? "رقم التشغيلة" : "Lot number",
              },
              {
                key: "productId",
                title: lang === "ar" ? "المنتج" : "Product",
                render: (lot) =>
                  list(r.data?.products).find(
                    (product) => product.id === lot.productId,
                  )?.name || lot.productId,
              },
              {
                key: "balance",
                title: lang === "ar" ? "الرصيد الفعلي" : "Physical balance",
              },
              {
                key: "expiresAt",
                title: lang === "ar" ? "انتهاء الصلاحية" : "Expiry",
                render: (lot) => date(lot.expiresAt, lang),
              },
              {
                key: "quarantined",
                title: lang === "ar" ? "العزل" : "Quarantine",
                render: (lot) =>
                  lot.quarantined ? <Badge>quarantined</Badge> : "—",
              },
            ]}
          />
        </Panel>
      )}
      {(show("containers") || show("reconciliation") || show("movements")) && (
        <Panel title={lang === "ar" ? "العبوات" : "Containers"}>
          <Rows
            emptyContext="stockContainers"
            rows={list(r.data?.containers)}
            onSelect={setSelected}
            selectedId={administrationDesign ? selected?.id || "" : undefined}
            scrollLabel={
              administrationDesign
                ? lang === "ar"
                  ? "قائمة عبوات المخزون"
                  : "Inventory container list"
                : undefined
            }
            columns={[
              { key: "id", title: lang === "ar" ? "العبوة" : "Container" },
              {
                key: "lotId",
                title: lang === "ar" ? "التشغيلة" : "Lot",
                render: (c) =>
                  list(r.data?.lots).find((l) => l.id === field(c, "lotId"))
                    ?.lotNumber,
              },
              { key: "balance", title: lang === "ar" ? "الوحدات" : "Units" },
              {
                key: "usableUntil",
                title: lang === "ar" ? "صالحة حتى" : "Usable until",
                render: (c) => date(field(c, "usableUntil"), lang),
              },
              {
                key: "status",
                title: t("status"),
                render: (c) => (
                  <Badge>
                    {c.expired
                      ? "expired"
                      : c.quarantined || (view && c.lotQuarantined)
                        ? "quarantined"
                        : field(c, "openedAt")
                          ? "open"
                          : "closed"}
                  </Badge>
                ),
              },
              {
                key: "nearExpiry",
                title:
                  lang === "ar" ? "تنبيه قرب الصلاحية" : "Near-expiry alert",
                render: (row) =>
                  row.nearExpiry ? <Badge>near_expiry</Badge> : "—",
              },
            ]}
          />
          {administrationDesign && selected && (
            <AdministrationToolbar className="stock-container-selection">
              <div>
                <span className="muted">
                  {lang === "ar" ? "العبوة المحددة" : "Selected container"}
                </span>
                <strong>
                  <bdi>{selected.id}</bdi>
                </strong>
              </div>
              <AdministrationStatus>
                {lang === "ar" ? "الوحدات" : "Units"}:{" "}
                <bdi>{selected.balance}</bdi>
              </AdministrationStatus>
            </AdministrationToolbar>
          )}
          {administrationDesign &&
            !selected &&
            hasOperation(actor, "stock.manage") &&
            list(r.data?.containers).length > 0 && (
              <p className="administration-operation-guidance">
                {lang === "ar"
                  ? "اختر عبوة لعرض إجراءاتها المتاحة."
                  : "Select a container to view its available actions."}
              </p>
            )}
          {selected && hasOperation(actor, "stock.manage") && (
            <CommandForm
              key={selected.id + "-" + selected.version}
              submitAction="confirm"
              onSubmit={(v) =>
                api(
                  "/staff/stock/containers/" + selected.id + "/" + v.action,
                  "POST",
                  {
                    version: selected.version,
                    quantity: Number(v.quantity || 0),
                    reason: v.reason,
                  },
                )
              }
            >
              <Field
                name="action"
                label={t("actions")}
                required
                options={actions.map((x) => ({
                  value: x,
                  label: (
                    {
                      open: lang === "ar" ? "فتح" : "Open",
                      quarantine: lang === "ar" ? "عزل" : "Quarantine",
                      release: lang === "ar" ? "رفع العزل" : "Release",
                      adjust:
                        lang === "ar" ? "تسوية فرق الجرد" : "Count adjustment",
                      waste: lang === "ar" ? "إتلاف" : "Waste",
                    } as Row
                  )[x],
                }))}
              />
              {view !== "containers" && (
                <Field
                  name="quantity"
                  label={
                    view === "movements"
                      ? lang === "ar"
                        ? "الكمية المراد إتلافها"
                        : "Quantity to waste"
                      : lang === "ar"
                        ? "الكمية (فرق موجب/سالب للتسوية)"
                        : "Quantity (signed difference for adjustment)"
                  }
                  type="number"
                  min={view === "movements" ? 1 : undefined}
                  required={view === "movements" || view === "reconciliation"}
                />
              )}
              <Field name="reason" label={t("reason")} required />
            </CommandForm>
          )}
        </Panel>
      )}
      {show("reconciliation") && (
        <Panel
          title={
            lang === "ar" ? "فروق المخزون المسجلة" : "Recorded discrepancies"
          }
        >
          {administrationDesign && !list(r.data?.discrepancies).length && (
            <div
              className="administration-operation-empty"
              data-empty-state="true"
            >
              <strong>
                {lang === "ar"
                  ? "لا توجد فروق مخزون مسجلة"
                  : "No recorded inventory discrepancies"}
              </strong>
              <p>
                {lang === "ar"
                  ? "ستظهر الفروق المسجلة هنا لمراجعتها وتسويتها."
                  : "Recorded discrepancies will appear here for review and reconciliation."}
              </p>
            </div>
          )}
          {list(r.data?.discrepancies).map((d) => (
            <details key={d.id}>
              <summary>
                {d.quantity} · {d.reason} · {t(d.status)}
              </summary>
              {d.status === "unresolved" && (
                <CommandForm
                  onSubmit={(v) =>
                    api(
                      "/staff/stock/discrepancies/" + d.id + "/resolve",
                      "POST",
                      v,
                    )
                  }
                >
                  <Field
                    name="containerId"
                    label={
                      lang === "ar"
                        ? "عبوة التسوية"
                        : "Reconciliation container"
                    }
                    required
                    options={list(r.data?.containers)
                      .filter(
                        (c) =>
                          !c.expired &&
                          !c.quarantined &&
                          (!view || !c.lotQuarantined) &&
                          c.balance > 0,
                      )
                      .map((c) => ({ value: c.id, label: c.id }))}
                  />
                  <Field name="reason" label={t("reason")} required />
                </CommandForm>
              )}
            </details>
          ))}
        </Panel>
      )}
      {view === "movements" && (
        <Panel
          title={
            lang === "ar" ? "سجل حركة المخزون" : "Inventory movement ledger"
          }
        >
          <State resource={movements}>
            <Rows
              emptyContext="stockMovements"
              rows={movements.data || []}
              columns={[
                {
                  key: "createdAt",
                  title: t("date"),
                  render: (movement) => date(movement.createdAt, lang),
                },
                {
                  key: "productId",
                  title: lang === "ar" ? "المنتج" : "Product",
                  render: (movement) =>
                    list(r.data?.products).find(
                      (product) => product.id === movement.productId,
                    )?.name || movement.productId,
                },
                {
                  key: "lotId",
                  title: lang === "ar" ? "التشغيلة" : "Lot",
                  render: (movement) =>
                    list(r.data?.lots).find((lot) => lot.id === movement.lotId)
                      ?.lotNumber || movement.lotId,
                },
                {
                  key: "containerId",
                  title: lang === "ar" ? "العبوة" : "Container",
                },
                {
                  key: "kind",
                  title: t("type"),
                  render: (movement) =>
                    (
                      ({
                        receipt: lang === "ar" ? "استلام" : "Receipt",
                        administration: lang === "ar" ? "تطعيم" : "Vaccination",
                        waste: lang === "ar" ? "هالك" : "Waste",
                        adjust: lang === "ar" ? "تسوية" : "Adjustment",
                        reconciliation:
                          lang === "ar"
                            ? "مطابقة فرق مسجل"
                            : "Discrepancy reconciliation",
                        open: lang === "ar" ? "فتح عبوة" : "Container opened",
                        control:
                          lang === "ar" ? "ضبط العزل" : "Quarantine control",
                      }) as Record<string, string>
                    )[movement.kind] || movement.kind,
                },
                {
                  key: "quantity",
                  title: lang === "ar" ? "الكمية" : "Quantity",
                },
                { key: "reason", title: t("reason") },
              ]}
            />
          </State>
        </Panel>
      )}
    </State>
  );
  return administrationDesign ? (
    <div className="administration-stock">{content}</div>
  ) : (
    content
  );
}
