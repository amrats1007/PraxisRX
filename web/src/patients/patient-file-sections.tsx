import { emptyDataText } from "../shared/i18n";
import { useState } from "react";
import {
  CalendarDays,
  CreditCard,
  FileText,
  ReceiptText,
  UsersRound,
  UserRound,
  UserRoundCheck,
  Wallet,
} from "lucide-react";
import { list, parse, type Row } from "../shared/api";
import { State, More, date, day, money, useApp, useResource } from "../shared/ui";
import { PatientFileTimeline } from "./patient-file-timeline";
import { useHistoryVisitMetadata } from "../clinical/clinical-tab-history";
import {
  clinicalHistoryEntries,
  clinicalVisitTime,
  type ClinicalHistoryEntry,
} from "../clinical/clinical-tab-history-model";
import { visitDateValue } from "../visits/visit-date";
import {
  ClinicalHistoryTestGroups,
  useGuardianResultVisitIds,
} from "../clinical/clinical-history-test-card";
import {
  ClinicalHistoryTimeline,
  ClinicalHistoryTimelineEntry,
} from "../clinical/clinical-history-timeline";
import { PatientFileEmpty, PatientFilePanel } from "./patient-file-panel";
import { hasPermission } from "../workspaces/workspace-model";
import { resourceAccess } from "../access/permissions";
import {
  receptionAge,
  receptionFinanceAccess,
  receptionLabel,
  receptionPatientReference,
} from "../reception/reception-model";
import { patientNationalId } from "./patient-national-id-badge";
import { PatientFileLedger } from "./patient-file-ledger";
import { LocalizedDateTime } from "../shared/localized-date-time";
import { fileDate } from "./patient-file-date";

function PatientPeopleTable({
  rows,
  cardLabel,
  scrollLabel,
  emptyContext,
}: {
  rows: Row[];
  cardLabel: string;
  scrollLabel: string;
  emptyContext: "patientContacts" | "patientGuardians";
}) {
  const { t } = useApp();
  return (
    <PatientFileLedger
      cardLabel={cardLabel}
      emptyContext={emptyContext}
      rows={rows}
      scrollLabel={scrollLabel}
      columns={[
        { key: "name", title: t("name") },
        { key: "relationship", title: t("relationship") },
        {
          key: "phone",
          title: t("phone"),
          render: (person) => <bdi dir="ltr">{person.phone || "—"}</bdi>,
        },
        { key: "address", title: t("address") },
      ]}
    />
  );
}

export function PatientDetails({ patient }: { patient: Row }) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const estimatedDob = Boolean(patient.dob && patient.dobEstimated);
  const age = patient.dob ? receptionAge(patient.dob, day(), lang) : "";
  const birthDate = fileDate(patient.dob, lang);
  const facts = [
    ["name", t("name"), patient.name],
    [
      "fileNumber",
      ar ? "رقم الملف" : "File Number",
      receptionPatientReference(patient),
    ],
    [
      "nationalId",
      ar ? "الرقم القومى" : "National ID",
      patientNationalId(patient),
    ],
    ["age", ar ? "السن" : "Age", age],
    ["dob", t("dob"), estimatedDob ? `≈ ${birthDate}` : birthDate],
    ["gender", t("gender"), patient.gender ? t(String(patient.gender)) : ""],
    ["phone", t("phone"), patient.phone],
    ["address", t("address"), patient.address],
  ];
  const contacts = list(parse(patient.contacts));
  const guardians = list(patient.linkedGuardians);
  return (
    <div className="file-details-layout">
      <PatientFilePanel
        title={ar ? "الهوية وبيانات التواصل" : "Identity and Contact Details"}
        icon={UserRound}
      >
        <dl className="patient-file-facts file-details-facts">
          {facts.map(([key, label, value]) => (
            <div key={key} data-field={key}>
              <dt>{label}</dt>
              <dd>
                <bdi
                  dir={
                    key === "dob"
                      ? ar
                        ? "rtl"
                        : "ltr"
                      : ["fileNumber", "nationalId", "phone"].includes(key)
                        ? "ltr"
                        : "auto"
                  }
                >
                  {value || "—"}
                </bdi>
              </dd>
            </div>
          ))}
        </dl>
      </PatientFilePanel>
      <div className="file-section-stack">
        <PatientFilePanel
          className="file-contacts-section"
          title={ar ? "جهات الاتصال" : "Contacts"}
          icon={UsersRound}
          aside={
            <span
              className="file-contact-count"
              aria-label={ar ? "عدد جهات الاتصال" : "Contact Count"}
            >
              {contacts.length}
            </span>
          }
        >
          {contacts.length ? (
            <PatientPeopleTable
              rows={contacts}
              cardLabel={ar ? "جهات الاتصال" : "Contacts"}
              scrollLabel={ar ? "جدول جهات الاتصال" : "Contacts Table"}
              emptyContext="patientContacts"
            />
          ) : (
            <PatientFileEmpty>
              {emptyDataText(ar, "patientContacts")}
            </PatientFileEmpty>
          )}
        </PatientFilePanel>
        <PatientFilePanel
          className="file-guardians-section"
          title={ar ? "أولياء الأمور" : "Guardian Details"}
          icon={UserRoundCheck}
          aside={
            <span
              className="file-contact-count"
              aria-label={ar ? "عدد أولياء الأمور" : "Guardian Count"}
            >
              {guardians.length}
            </span>
          }
        >
          {guardians.length ? (
            <PatientPeopleTable
              rows={guardians}
              cardLabel={ar ? "أولياء الأمور" : "Guardians"}
              scrollLabel={ar ? "جدول أولياء الأمور" : "Guardians Table"}
              emptyContext="patientGuardians"
            />
          ) : (
            <PatientFileEmpty>
              {emptyDataText(ar, "patientGuardians")}
            </PatientFileEmpty>
          )}
        </PatientFilePanel>
      </div>
    </div>
  );
}

export function PatientAppointments({
  patientId,
  clinic,
  onVisit,
  onFilterChange,
}: {
  patientId: string;
  clinic: Row;
  onVisit?: (visit: Row) => void;
  onFilterChange?: () => void;
}) {
  return (
    <PatientFileTimeline
      patientId={patientId}
      clinic={clinic}
      onVisit={onVisit}
      onFilterChange={onFilterChange}
    />
  );
}

export function PatientResultHistory({
  patientId,
  visitId,
  visits = [],
}: {
  patientId: string;
  visitId?: string;
  visits?: Row[];
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    can = (p: string) => hasPermission(actor, p),
    // Guardians read the same history through their bound-patient endpoints.
    guardian = actor?.portal === "guardian",
    prefix = guardian ? "/guardian" : "/staff";
  const query = `patientId=${encodeURIComponent(patientId)}${visitId ? "&visitId=" + encodeURIComponent(visitId) : ""}&limit=25`;
  const tests = useResource<Row[]>(
    guardian ||
      [
        "clinical.read",
        "clinical.write",
        "results.capture",
        "results.read",
      ].some((permission) => resourceAccess(actor, permission))
      ? `${prefix}/test-orders?${query}${guardian ? "&requested=1" : ""}`
      : null,
  );
  const external = useResource<Row[]>(
    guardian ||
      ["clinical.read", "results.capture", "results.read"].some((permission) =>
        resourceAccess(actor, permission),
      )
      ? `${prefix}/external-results?${query}`
      : null,
  );
  // Visits whose guardian booking request carried test results; listed even
  // when the visit has no other test data.
  const guardianVisitIds = useGuardianResultVisitIds(patientId).filter(
    (id) => !visitId || id === visitId,
  );
  const canReadVisits = guardian || ["clinical.read", "visits.read"].some(can);
  const missingVisits = useHistoryVisitMetadata(
    patientId,
    visits,
    canReadVisits
      ? [
          ...(tests.data || []),
          ...(external.data || []),
          ...(tests.data || []).map((order) => ({
            visitId: order.resultVisitId,
          })),
          ...guardianVisitIds.map((id) => ({ visitId: id })),
        ]
      : [],
  );
  const allOrders = tests.data || [];
  const visitIndex = new Map(
    [...visits, ...missingVisits.data].map((visit) => [visit.id, visit]),
  );
  const entries = clinicalHistoryEntries({
    tab: "test",
    currentVisit: { id: "patient-file-all-visits" },
    visits: [...visits, ...missingVisits.data],
    orders: allOrders,
    records: (external.data || []).map((result) => ({
      id: result.id,
      visitId: result.visitId,
      kind: "external_test_result",
      createdAt: result.createdAt || result.testDate,
      body: { externalResultId: result.id },
    })),
  });
  // Match the doctor's previous-visit test dialog: request rows stay compact
  // and results captured in a visit are listed in their own section.
  const previousVisitResultsFor = (visitId?: string) =>
    visitId
      ? allOrders.filter(
          (order) =>
            order.status === "resulted" &&
            !!order.visitId &&
            order.visitId !== visitId &&
            order.resultVisitId === visitId,
        )
      : [];
  const captureEntries: ClinicalHistoryEntry[] = [
    ...new Set(
      allOrders
        .filter(
          (order) =>
            order.status === "resulted" &&
            !!order.visitId &&
            !!order.resultVisitId &&
            order.visitId !== order.resultVisitId,
        )
        .map((order) => String(order.resultVisitId)),
    ),
    ...guardianVisitIds,
  ]
    .filter(
      (visitId, index, all) =>
        all.indexOf(visitId) === index &&
        !entries.some((entry) => entry.visitId === visitId) &&
        (previousVisitResultsFor(visitId).length > 0 ||
          guardianVisitIds.includes(visitId)),
    )
    .map((visitId) => {
      const visit = visitIndex.get(visitId);
      return {
        id: visitId,
        visitId,
        date: visitDateValue(visit) || "",
        visit,
        records: [],
        orders: [],
      };
    });
  const orderedEntries = [...entries, ...captureEntries].sort(
    (a, b) =>
      (Date.parse(clinicalVisitTime(b.visit) || b.date) || 0) -
        (Date.parse(clinicalVisitTime(a.visit) || a.date) || 0) ||
      a.id.localeCompare(b.id),
  );
  const groups = (entry: ClinicalHistoryEntry) => {
    const previous = previousVisitResultsFor(entry.visitId);
    return (
      <ClinicalHistoryTestGroups
        patientId={patientId}
        visitId={entry.visitId || undefined}
        orders={entry.orders}
        records={entry.records}
        ordersResource={tests}
        recordsResource={external}
        previousVisitResults={
          entry.visitId
            ? { ...tests, data: previous, hasMore: false }
            : undefined
        }
        paginate={false}
      />
    );
  };
  return (
    <div
      className={`file-section-stack file-clinical-section${guardian ? " guardian-timeline-panel" : ""}`}
    >
      <State resource={missingVisits}>{null}</State>
      <ClinicalHistoryTimeline>
        {orderedEntries.map((entry) => (
          <ClinicalHistoryTimelineEntry
            key={entry.id}
            date={entry.date}
            visitId={entry.visitId}
            status={
              !entry.visitId
                ? ar
                  ? "سجل غير مرتبط بزيارة"
                  : "Record Without a Linked Visit"
                : undefined
            }
          >
            <article
              className="clinical-history-visit clinical-details-content clinical-history-test-dialog"
              data-visit-id={entry.visitId}
            >
              {groups(entry)}
            </article>
          </ClinicalHistoryTimelineEntry>
        ))}
      </ClinicalHistoryTimeline>
      {!orderedEntries.length && (
        <div className="clinical-details-content clinical-history-test-dialog">
          {groups({ id: "", date: "", records: [], orders: [] })}
        </div>
      )}
      <More
        resource={tests}
        label={ar ? "تحميل فحوصات أقدم" : "Load Older Tests"}
      />
      <More
        resource={external}
        label={ar ? "تحميل نتائج خارجية أقدم" : "Load Older External Results"}
      />
    </div>
  );
}

export function PatientAccount({ patientId }: { patientId: string }) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    allowed = receptionFinanceAccess(actor);
  const summary = useResource<Row>(
    allowed
      ? `/staff/financial-summary?patientId=${encodeURIComponent(patientId)}`
      : null,
  );
  const charges = useResource<Row[]>(
    allowed
      ? `/staff/charges?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  const payments = useResource<Row[]>(
    allowed
      ? `/staff/payments?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  return (
    <div className="file-account-layout">
      <State resource={summary}>
        {summary.data && (
          <div className="patient-file-metrics file-account-metrics">
            {[
              "chargesMinor",
              "receiptsMinor",
              "chargeOutstandingMinor",
              "unallocatedCreditMinor",
            ].map((key) => (
              <PatientFilePanel
                key={key}
                className={`file-account-metric file-metric-${key}`}
                icon={
                  key === "chargesMinor"
                    ? ReceiptText
                    : key === "receiptsMinor"
                      ? CreditCard
                      : Wallet
                }
                title={
                  (
                    {
                      chargesMinor: ar ? "إجمالي الرسوم" : "Total Charges",
                      receiptsMinor: ar ? "المدفوعات" : "Receipts",
                      chargeOutstandingMinor: ar
                        ? "رسوم غير مسددة"
                        : "Outstanding Charges",
                      unallocatedCreditMinor: ar
                        ? "رصيد غير مخصص"
                        : "Unallocated Credit",
                    } as Row
                  )[key]
                }
              >
                <strong>
                  <bdi dir="auto">{money(summary.data![key], lang)}</bdi>
                </strong>
              </PatientFilePanel>
            ))}
          </div>
        )}
      </State>
      <div className="file-account-ledgers">
        <PatientFilePanel
          title={ar ? "سجل رسوم الزيارات" : "Visit Charge History"}
          icon={FileText}
          className="file-charge-panel"
        >
          <State resource={charges}>
            <PatientFileLedger
              cardLabel={ar ? "رسوم الزيارات" : "Visit Charges"}
              emptyContext="patientChargeHistory"
              rows={charges.data || []}
              scrollLabel={
                ar ? "جدول رسوم الزيارات" : "Visit Charge History Table"
              }
              columns={[
                {
                  key: "createdAt",
                  title: ar ? "التاريخ" : "Date",
                  render: (r) => (
                    <LocalizedDateTime value={r.createdAt || ""} lang={lang} />
                  ),
                },
                {
                  key: "description",
                  title: ar ? "بيان الرسوم" : "Description",
                  render: (r) => (
                    <span>
                      {r.description || "—"}
                      {r.reason && (
                        <small className="file-fee-reason">{r.reason}</small>
                      )}
                    </span>
                  ),
                },
                {
                  key: "amountMinor",
                  title: ar ? "المبلغ" : "Amount",
                  render: (r) => (
                    <bdi className="file-money" dir="auto">
                      {money(r.adjustedMinor ?? r.amountMinor, lang)}
                    </bdi>
                  ),
                },
                {
                  key: "allocatedMinor",
                  title: ar ? "المسدد" : "Paid",
                  render: (r) =>
                    r.allocatedMinor == null ? (
                      "—"
                    ) : (
                      <bdi className="file-money" dir="auto">
                        {money(r.allocatedMinor, lang)}
                      </bdi>
                    ),
                },
                {
                  key: "outstandingMinor",
                  title: ar ? "المتبقي" : "Outstanding",
                  render: (r) =>
                    r.outstandingMinor == null ? (
                      "—"
                    ) : (
                      <strong className="file-fee-outstanding">
                        <bdi className="file-money" dir="auto">
                          {money(r.outstandingMinor, lang)}
                        </bdi>
                      </strong>
                    ),
                },
                {
                  key: "visitId",
                  title: ar ? "الزيارة الأصلية" : "Original Visit",
                },
              ]}
            />
            <More resource={charges} />
          </State>
        </PatientFilePanel>
        <PatientFilePanel
          title={ar ? "سجل المدفوعات" : "Payment History"}
          icon={Wallet}
          className="file-payment-panel"
        >
          <State resource={payments}>
            <PatientFileLedger
              cardLabel={ar ? "المدفوعات" : "Payments"}
              emptyContext="patientPaymentHistory"
              rows={payments.data || []}
              scrollLabel={ar ? "جدول المدفوعات" : "Payment History Table"}
              columns={[
                {
                  key: "createdAt",
                  title: ar ? "التاريخ" : "Date",
                  render: (r) => (
                    <LocalizedDateTime value={r.createdAt || ""} lang={lang} />
                  ),
                },
                {
                  key: "amountMinor",
                  title: ar ? "المبلغ" : "Amount",
                  render: (r) => (
                    <bdi className="file-money" dir="auto">
                      {money(r.amountMinor, lang)}
                    </bdi>
                  ),
                },
                {
                  key: "method",
                  title: ar ? "طريقة الدفع" : "Payment Method",
                  render: (r) =>
                    (
                      ({
                        cash: ar ? "نقدي" : "Cash",
                        transfer: ar ? "تحويل" : "Transfer",
                        card: ar ? "بطاقة" : "Card",
                      }) as Row
                    )[r.method] || r.method,
                },
                {
                  key: "allocatedMinor",
                  title: ar ? "المخصص للرسوم" : "Allocated",
                  render: (r) =>
                    r.allocatedMinor == null ? (
                      "—"
                    ) : (
                      <bdi className="file-money" dir="auto">
                        {money(r.allocatedMinor, lang)}
                      </bdi>
                    ),
                },
                {
                  key: "refundedMinor",
                  title: ar ? "المسترد" : "Refunded",
                  render: (r) =>
                    r.refundedMinor == null ? (
                      "—"
                    ) : (
                      <bdi className="file-money" dir="auto">
                        {money(r.refundedMinor, lang)}
                      </bdi>
                    ),
                },
                {
                  key: "reference",
                  title: ar ? "مرجع الدفع" : "Reference",
                },
              ]}
            />
            <More resource={payments} />
          </State>
        </PatientFilePanel>
      </div>
    </div>
  );
}
