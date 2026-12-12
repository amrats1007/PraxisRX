import { useEffect, useState } from "react";
import { fileDate } from "../patients/patient-file-date";
import { visitDateValue } from "../visits/visit-date";
import { PatientName } from "../patients/patient-name";
import { ApplicationScope } from "../access/application-access";
import { api, field, children, type Row } from "../shared/api";
import {
  GuardianPatientSummary,
  GuardianSelectionEmpty,
} from "../guardian/guardian-patient-context";
import "../guardian/guardian-finance.css";
import {
  AdministrationSection,
  AdministrationSummary,
  AdministrationToolbar,
  useAdministrationDesign,
} from "../administration/administration-design";
import "../administration/administration-operations.css";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  Field,
  money,
  Rows,
  SelectPatient,
  State,
  useApp,
  useResource,
} from "../shared/ui";

function GuardianFinancialRows({
  rows,
  kind,
}: {
  rows: Row[];
  kind: "payments" | "charges";
}) {
  const { lang, t } = useApp();
  if (!rows.length)
    return (
      <div className="empty" data-empty-state="true">
        {kind === "payments"
          ? lang === "ar"
            ? "لا توجد مدفوعات مؤكدة لهذا المريض."
            : "There are no settled payments for this patient."
          : lang === "ar"
            ? "لا توجد رسوم مسجلة لهذا المريض."
            : "There are no posted charges for this patient."}
      </div>
    );
  return (
    <ul className="guardian-financial-list">
      {rows.map((row) => (
        <li key={row.id}>
          <div className="guardian-financial-row-heading">
            <strong>
              {kind === "charges"
                ? row.description
                : row.reference ||
                  (lang === "ar" ? "دفعة مؤكدة" : "Settled Payment")}
            </strong>
            <strong>
              <bdi>{money(field(row, "amountMinor"), lang)}</bdi>
            </strong>
          </div>
          <dl>
            <div>
              <dt>{t("date")}</dt>
              <dd>
                <bdi>{date(field(row, "createdAt"), lang)}</bdi>
              </dd>
            </div>
            {kind === "payments" ? (
              <div>
                <dt>{lang === "ar" ? "الطريقة" : "Method"}</dt>
                <dd>
                  {{
                    cash: lang === "ar" ? "نقدي" : "Cash",
                    transfer: lang === "ar" ? "تحويل" : "Transfer",
                    card: lang === "ar" ? "بطاقة" : "Card",
                  }[row.method as string] ||
                    row.method ||
                    "—"}
                </dd>
              </div>
            ) : (
              <div>
                <dt>
                  {lang === "ar" ? "رسوم غير مسددة" : "Outstanding Charge"}
                </dt>
                <dd>
                  <bdi>
                    {row.originalId ? "—" : money(row.outstandingMinor, lang)}
                  </bdi>
                </dd>
              </div>
            )}
          </dl>
        </li>
      ))}
    </ul>
  );
}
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
        lang === "ar" ? "تخصيص الإيصال للرسوم" : "Allocate Receipt to Charges"
      }
    >
      <State resource={r}>
        <p className="callout">
          {payment.reference || payment.id} ·{" "}
          {lang === "ar" ? "رصيد متاح" : "Available Credit"}:{" "}
          {money(r.data?.unallocatedMinor, lang)}
        </p>
        <Rows
          emptyContext="paymentAllocations"
          rows={r.data?.allocations || []}
          columns={[
            {
              key: "chargeId",
              title: lang === "ar" ? "الرسوم الأصلية" : "Original Charge",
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
            label={lang === "ar" ? "الرسوم الأصلية" : "Original Charge"}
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
}: {
  guardian?: boolean;
  administrative?: boolean;
  administrativeView?: "payments" | "charges" | "refunds";
}) {
  const {
    t,
    lang,
    actor,
    workflowContext,
    updateWorkflowContext,
    accessRevision,
  } = useApp();
  const administrationDesign = useAdministrationDesign();
  const Panel = administrationDesign ? AdministrationSection : Card;
  const Toolbar = administrationDesign ? AdministrationToolbar : "div";
  const Summary = administrationDesign ? AdministrationSummary : "div";
  const can = (permission: string) =>
    !!actor?.permissions.some((item) => item === "*" || item === permission);
  const [selectedPatientId, setPatient] = useState(
    administrative ? "" : workflowContext?.patientId || "",
  );
  // History restores workflow context without remounting an unchanged page.
  const patientId = guardian
    ? workflowContext?.patientId || ""
    : selectedPatientId;
  const isolated = administrative && !!administrativeView;
  const canReadFinance =
    guardian ||
    [
      "payments.read",
      "refunds.read",
      "payments.record",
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
  const guardianPatient = guardian
    ? children(patients.data).find((patient) => patient.id === patientId)
    : undefined;
  useEffect(() => {
    if (
      guardian &&
      patientId &&
      !guardianPatient &&
      patients.hasMore &&
      !patients.fetching &&
      !patients.error
    )
      patients.loadMore();
  }, [
    guardian,
    patientId,
    guardianPatient,
    patients.hasMore,
    patients.fetching,
    patients.error,
  ]);
  useEffect(() => {
    setAllocationPayment(null);
  }, [patientId, accessRevision]);
  const readablePatientId = guardian
    ? !patients.error && guardianPatient
      ? patientId
      : ""
    : patientId;
  const charges = useResource<Row[]>(
    !reads("charges")
      ? null
      : readablePatientId
        ? prefix + "/charges?patientId=" + encodeURIComponent(readablePatientId)
        : !guardian
          ? "/staff/charges"
          : null,
    "page",
  );
  const payments = useResource<Row[]>(
    !reads("payments")
      ? null
      : readablePatientId
        ? prefix +
          "/payments?patientId=" +
          encodeURIComponent(readablePatientId)
        : !guardian
          ? "/staff/payments"
          : null,
    guardian ? "append" : "page",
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
      : readablePatientId
        ? prefix + "/refunds?patientId=" + encodeURIComponent(readablePatientId)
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
  const summary = useResource<Row>(
    readablePatientId && (!isolated || canReadFinance)
      ? prefix +
          "/financial-summary?patientId=" +
          encodeURIComponent(readablePatientId)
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
      <div className={guardian ? "guardian-finance" : undefined}>
        {(!administrative || can("patients.read")) &&
          (guardian ? (
            <State
              resource={patients}
              moreLabel={
                lang === "ar" ? "تحميل مرضى إضافيين" : "Load More Patients"
              }
            >
              <div className="toolbar finance-toolbar guardian-service-selector">
                <SelectPatient
                  patients={patientOptions}
                  value={patientId}
                  onChange={(id) =>
                    updateWorkflowContext?.({
                      patientId: id,
                      patientName: children(patients.data).find(
                        (patient) => patient.id === id,
                      )?.name,
                      visitId: "",
                    })
                  }
                />
              </div>
              {!patientId ? (
                <GuardianSelectionEmpty />
              ) : guardianPatient ? (
                <GuardianPatientSummary patient={guardianPatient} />
              ) : (
                <p className="callout" role="status">
                  {patients.hasMore || patients.fetching
                    ? lang === "ar"
                      ? "جارٍ التحقق من ارتباط المريض…"
                      : "Checking the patient's current link…"
                    : lang === "ar"
                      ? "المريض المختار غير متاح ضمن الروابط الحالية. اختر مريضًا مرتبطًا أو أعد تحميل القائمة."
                      : "The selected patient is unavailable in your current links. Choose a linked patient or reload the list."}
                  {!patients.hasMore && !patients.fetching && (
                    <button type="button" onClick={patients.reload}>
                      {lang === "ar" ? "إعادة تحميل المرضى" : "Reload Patients"}
                    </button>
                  )}
                </p>
              )}
            </State>
          ) : (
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
            </Toolbar>
          ))}
        {!guardian &&
          !administrative &&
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
        {(!guardian || readablePatientId) && (
          <div
            key={patientId + "|" + accessRevision}
            className={`finance-context${administrationDesign ? " administration-finance" : ""}`}
          >
            {patientId && (
              <State resource={summary}>
                <Summary className="metrics">
                  {[
                    ...(guardian
                      ? [
                          [
                            "accountBalanceMinor",
                            "رصيد الحساب",
                            "Account Balance",
                          ],
                        ]
                      : []),
                    ["chargesMinor", "رسوم مسجلة", "Posted Charges"],
                    ["receiptsMinor", "مقبوضات مؤكدة", "Confirmed Receipts"],
                    ...(!guardian
                      ? [
                          [
                            "accountBalanceMinor",
                            "رصيد الحساب",
                            "Account Balance",
                          ],
                        ]
                      : [
                          [
                            "refundsMinor",
                            "استردادات منفذة",
                            "Executed Refunds",
                          ],
                        ]),
                    [
                      "chargeOutstandingMinor",
                      "رسوم غير مسددة",
                      "Outstanding Charges",
                    ],
                    [
                      "unallocatedCreditMinor",
                      "رصيد مقدم غير مخصص",
                      "Unallocated Advance Credit",
                    ],
                  ].map(([key, ar, en]) => (
                    <Card
                      key={key}
                      className={
                        guardian && key === "accountBalanceMinor"
                          ? "guardian-account-balance"
                          : undefined
                      }
                    >
                      <p>{lang === "ar" ? ar : en}</p>
                      <strong>
                        <bdi>
                          {summary.data ? money(summary.data[key], lang) : "—"}
                        </bdi>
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
                        "charges",
                        ...(guardian || can("refunds.request")
                          ? ["refunds"]
                          : []),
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
                          charges: lang === "ar" ? "الرسوم" : "Charges",
                          refunds: lang === "ar" ? "الاسترداد" : "Refunds",
                          register: lang === "ar" ? "الخزنة" : "Cash Register",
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
                  title={
                    lang === "ar" ? "المدفوعات المؤكدة" : "Settled Payments"
                  }
                >
                  <State
                    resource={payments}
                    moreLabel={
                      guardian
                        ? lang === "ar"
                          ? "تحميل مدفوعات أقدم"
                          : "Load Older Payments"
                        : undefined
                    }
                  >
                    {guardian ? (
                      <GuardianFinancialRows
                        rows={payments.data || []}
                        kind="payments"
                      />
                    ) : (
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
                                  title:
                                    lang === "ar" ? "مخصص للرسوم" : "Allocated",
                                  render: (r: Row) =>
                                    money(r.allocatedMinor, lang),
                                },
                                {
                                  key: "unallocatedMinor",
                                  title:
                                    lang === "ar"
                                      ? "رصيد مقدم"
                                      : "Advance Credit",
                                  render: (r: Row) =>
                                    money(r.unallocatedMinor, lang),
                                },
                              ]
                            : []),
                        ]}
                      />
                    )}
                  </State>
                </Panel>
                {!guardian &&
                  !administrative &&
                  can("payments.record") &&
                  allocationPayment &&
                  allocationPayment.selectedPatientId === patientId && (
                    <div data-touch-detail="">
                      <PaymentAllocations
                        payment={allocationPayment}
                        charges={charges.data || []}
                      />
                    </div>
                  )}
                {patientId &&
                  !guardian &&
                  !administrative &&
                  can("payments.create") && (
                    <Panel
                      title={lang === "ar" ? "إيصال نقدي" : "Cash Receipt"}
                    >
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
                                (v) =>
                                  v.patientId === patientId && !v.cancelledAt,
                              )
                              .map((v) => ({
                                value: v.id,
                                label: fileDate(visitDateValue(v), lang),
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
                              lang === "ar"
                                ? "مرجع الإيصال"
                                : "Receipt Reference"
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
                  {guardian ? (
                    <GuardianFinancialRows
                      rows={charges.data || []}
                      kind="charges"
                    />
                  ) : (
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
                            lang === "ar"
                              ? "رسوم غير مسددة"
                              : "Outstanding Charge",
                          render: (r) =>
                            r.originalId
                              ? "—"
                              : money(r.outstandingMinor, lang),
                        },
                        {
                          key: "createdAt",
                          title: t("date"),
                          render: (r) => date(field(r, "createdAt"), lang),
                        },
                        ...(!guardian &&
                        !administrative &&
                        can("payments.record")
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
                                          : "Adjust Charge"}
                                      </summary>
                                      <CommandForm
                                        onSubmit={(v) =>
                                          api(
                                            "/staff/charges/" +
                                              r.id +
                                              "/adjust",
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
                                              : "Difference in EGP (Positive or Negative)"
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
                  )}
                </State>
              </Card>
            )}
            {tab === "refunds" && (
              <>
                <Panel
                  title={lang === "ar" ? "طلبات الاسترداد" : "Refund Requests"}
                >
                  <State resource={refunds}>
                    {(guardian || administrationDesign) &&
                      !(refunds.data || []).length && (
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
                          <Badge>
                            {guardian
                              ? (
                                  {
                                    requested:
                                      lang === "ar"
                                        ? "بانتظار المراجعة"
                                        : "Awaiting Review",
                                    approved:
                                      lang === "ar" ? "معتمد" : "Approved",
                                    executed:
                                      lang === "ar"
                                        ? "تم الاسترداد"
                                        : "Refunded",
                                    rejected:
                                      lang === "ar" ? "مرفوض" : "Rejected",
                                  } as Row
                                )[refund.status] || refund.status
                              : refund.status}
                          </Badge>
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
                                    "/staff/refunds/" +
                                      refund.id +
                                      "/" +
                                      v.action,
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
                                            label:
                                              lang === "ar" ? "رفض" : "Reject",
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
                                                : "Record Execution",
                                          },
                                        ]
                                      : []),
                                  ]}
                                />
                                <Field
                                  name="reason"
                                  label={t("reason")}
                                  required
                                />
                                <Field
                                  name="reference"
                                  label={
                                    lang === "ar"
                                      ? "مرجع التنفيذ"
                                      : "Execution Reference"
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
                  <Panel
                    title={lang === "ar" ? "طلب استرداد" : "Request Refund"}
                  >
                    <CommandForm
                      disabled={
                        guardian &&
                        (payments.loading ||
                          !!payments.error ||
                          !payments.data?.length)
                      }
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
                          lang === "ar" ? "الإيصال الأصلي" : "Original Payment"
                        }
                        required
                        options={(payments.data || []).map((p) => ({
                          value: p.id,
                          label:
                            money(field(p, "amountMinor"), lang) + " · " + p.id,
                        }))}
                      />
                      {guardian && (
                        <State
                          resource={payments}
                          moreLabel={
                            lang === "ar"
                              ? "تحميل مدفوعات أقدم"
                              : "Load Older Payments"
                          }
                        >
                          {!payments.data?.length && (
                            <p className="muted">
                              {lang === "ar"
                                ? "لا توجد دفعات متاحة لطلب استرداد."
                                : "There are no payments available for a refund request."}
                            </p>
                          )}
                        </State>
                      )}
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
              <Panel
                title={lang === "ar" ? "جلسة الخزنة" : "Cash Register Shift"}
              >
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
                              : "Counted Cash (EGP)"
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
                              : "Discrepancy Reason / Closing Note"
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
                            : "Opening Cash (EGP)"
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
        )}
      </div>
    </ApplicationScope>
  );
}
