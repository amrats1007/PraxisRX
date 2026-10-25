import { emptyDataText } from "./i18n";
import { useState } from "react";
import {
  CalendarDays,
  Download,
  FileText,
  FlaskConical,
  MessageSquare,
  UsersRound,
  UserRound,
  Wallet,
} from "lucide-react";
import { download, list, parse, type Row } from "./api";
import {
  Badge,
  Rows,
  State,
  More,
  date,
  day,
  money,
  useApp,
  useResource,
} from "./ui";
import { PatientFileTimeline } from "./patient-file-timeline";
import { useHistoryVisitMetadata } from "./clinical-tab-history";
import { PatientExternalResult } from "./patient-record-card";
import { PatientFileEmpty, PatientFilePanel } from "./patient-file-panel";
import { hasPermission } from "./workspace-model";
import { resourceAccess } from "./permissions";
import {
  receptionFinanceAccess,
  receptionLabel,
  receptionPatientReference,
} from "./reception-model";
import { doctorAge } from "./doctor-patient-details";
import { patientBirthDate } from "./patient-birth";
import { patientNationalId } from "./patient-national-id-badge";

export function PatientDetails({ patient }: { patient: Row }) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const facts = [
    [t("name"), patient.name],
    [ar ? "رقم الملف" : "File number", receptionPatientReference(patient)],
    [ar ? "الرقم القومى" : "National ID", patientNationalId(patient)],
    [ar ? "السن" : "Age", patient.dob ? doctorAge(patient, day(), lang) : ""],
    [t("dob"), patientBirthDate(patient, lang)],
    [t("gender"), patient.gender ? t(String(patient.gender)) : ""],
    [t("phone"), patient.phone],
    [t("address"), patient.address],
  ];
  const contacts: Row[] = [
    ...list(parse(patient.contacts)),
    ...list(parse(patient.guardians)),
  ];
  if (!contacts.length && (patient.guardianName || patient.guardianPhone))
    contacts.push({ name: patient.guardianName, phone: patient.guardianPhone });
  return (
    <div className="file-details-layout">
      <PatientFilePanel
        title={ar ? "الهوية وبيانات التواصل" : "Identity and contact details"}
        icon={UserRound}
      >
        <dl className="patient-file-facts file-details-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <bdi>{value || "—"}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      </PatientFilePanel>
      <PatientFilePanel
        title={ar ? "جهات الاتصال والأسرة" : "Contacts and family"}
        icon={UsersRound}
      >
        {contacts.length ? (
          contacts.map((contact, index) => (
            <article className="file-contact" key={contact.id || index}>
              <dl className="patient-file-facts file-contact-facts">
                {["name", "relationship", "phone", "address"].map((key) => (
                  <div key={key}>
                    <dt>{t(key)}</dt>
                    <dd>
                      <bdi dir={key === "phone" ? "ltr" : undefined}>
                        {contact[key] || "—"}
                      </bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          ))
        ) : (
          <PatientFileEmpty>
            {emptyDataText(ar, "patientContacts")}
          </PatientFileEmpty>
        )}
      </PatientFilePanel>
    </div>
  );
}

export function PatientAppointments({
  patientId,
  clinic,
  onVisit,
}: {
  patientId: string;
  clinic: Row;
  onVisit?: (visit: Row) => void;
}) {
  return (
    <PatientFileTimeline
      patientId={patientId}
      clinic={clinic}
      onVisit={onVisit}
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
  const { actor, lang, notify } = useApp(),
    ar = lang === "ar",
    can = (p: string) => hasPermission(actor, p);
  const query = `patientId=${encodeURIComponent(patientId)}${visitId ? "&visitId=" + encodeURIComponent(visitId) : ""}&limit=25`;
  const tests = useResource<Row[]>(
    ["clinical.read", "clinical.write", "results.capture", "results.read"].some(
      (permission) => resourceAccess(actor, permission),
    )
      ? `/staff/test-orders?${query}`
      : null,
  );
  const external = useResource<Row[]>(
    ["clinical.read", "results.capture", "results.read"].some((permission) =>
      resourceAccess(actor, permission),
    )
      ? `/staff/external-results?${query}`
      : null,
  );
  const files = useResource<Row[]>(
    [
      "attachments.upload",
      "clinical.read",
      "results.capture",
      "results.read",
    ].some((permission) => resourceAccess(actor, permission))
      ? `/staff/attachments?patientId=${encodeURIComponent(patientId)}${visitId ? `&visitId=${encodeURIComponent(visitId)}` : ""}&limit=25`
      : null,
  );
  const canReadVisits = ["clinical.read", "visits.read"].some(can);
  const missingVisits = useHistoryVisitMetadata(
    patientId,
    visits,
    canReadVisits ? [...(tests.data || []), ...(external.data || [])] : [],
  );
  const visitCaption = (row: Row) => {
    const visit = [...visits, ...missingVisits.data].find(
      (item) => item.id === row.visitId,
    );
    return (
      <p className="file-result-visit">
        {row.visitId ? (
          <>
            {ar ? "الزيارة: " : "Visit: "}
            <bdi>
              {visit
                ? date(visit.arrivedAt || visit.slotAt || visit.createdAt, lang)
                : row.visitId}
            </bdi>
            {visit && (
              <>
                {" "}
                ·{" "}
                {visit.lifecycle === "closed"
                  ? ar
                    ? "زيارة مغلقة"
                    : "Closed visit"
                  : ar
                    ? "زيارة مفتوحة"
                    : "Open visit"}
              </>
            )}
          </>
        ) : ar ? (
          "سجل غير مرتبط بزيارة"
        ) : (
          "Record without a linked visit"
        )}
      </p>
    );
  };
  return (
    <div className="file-results-layout">
      <State resource={missingVisits}>{null}</State>
      <div className="file-section-stack">
        <PatientFilePanel
          title={ar ? "طلبات الفحوص ونتائجها" : "Test orders and results"}
          icon={FlaskConical}
        >
          <State resource={tests}>
            {tests.data?.length === 0 && (
              <PatientFileEmpty>
                {emptyDataText(
                  ar,
                  visitId ? "patientVisitTestOrders" : "patientTestOrders",
                )}
              </PatientFileEmpty>
            )}
            {(tests.data || []).map((test) => (
              <article className="file-test-result" key={test.id}>
                <header>
                  <h3>{test.name}</h3>
                  <Badge status={test.status}>
                    {(
                      {
                        ordered: ar ? "مطلوبة" : "Ordered",
                        resulted: ar ? "نتيجة مستلمة" : "Result received",
                      } as Row
                    )[test.status] || test.status}
                  </Badge>
                </header>
                {visitCaption(test)}
                {test.instructions && <p>{test.instructions}</p>}
                {test.result && (
                  <pre>
                    {typeof test.result.text === "string"
                      ? test.result.text
                      : JSON.stringify(test.result, null, 2)}
                  </pre>
                )}
              </article>
            ))}
            <More resource={tests} />
          </State>
        </PatientFilePanel>
        <PatientFilePanel
          title={
            ar
              ? "الفحوص المرفوعة والنتائج الخارجية"
              : "Uploaded and external results"
          }
          icon={FlaskConical}
        >
          <State resource={external}>
            {external.data?.length === 0 && (
              <PatientFileEmpty>
                {emptyDataText(
                  ar,
                  visitId
                    ? "patientVisitExternalResults"
                    : "patientExternalResults",
                )}
              </PatientFileEmpty>
            )}
            {(external.data || []).map((result) => (
              <div className="file-external-result" key={result.id}>
                {visitCaption(result)}
                <PatientExternalResult id={result.id} />
              </div>
            ))}
            <More resource={external} />
          </State>
        </PatientFilePanel>
      </div>
      <PatientFilePanel
        title={ar ? "المرفقات المخوّلة" : "Authorized attachments"}
        icon={FileText}
      >
        <State resource={files}>
          {files.data?.length === 0 && (
            <PatientFileEmpty>
              {emptyDataText(
                ar,
                visitId ? "patientVisitAttachments" : "patientAttachments",
              )}
            </PatientFileEmpty>
          )}
          {(files.data || []).map((file) => (
            <button
              type="button"
              className="file-attachment"
              key={file.id}
              onClick={() =>
                download(`/staff/attachments/${file.id}`, file.name).catch(
                  (e) => notify(e.message, true),
                )
              }
            >
              <FileText size={20} aria-hidden="true" />
              <span>
                <strong>{file.name}</strong>
                <small>{date(file.createdAt, lang)}</small>
              </span>
              <Download size={18} aria-hidden="true" />
            </button>
          ))}
          <More resource={files} />
        </State>
      </PatientFilePanel>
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
    <>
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
                icon={Wallet}
                title={
                  (
                    {
                      chargesMinor: ar ? "إجمالي الرسوم" : "Total charges",
                      receiptsMinor: ar ? "المدفوعات" : "Receipts",
                      chargeOutstandingMinor: ar
                        ? "رسوم غير مسددة"
                        : "Outstanding charges",
                      unallocatedCreditMinor: ar
                        ? "رصيد غير مخصص"
                        : "Unallocated credit",
                    } as Row
                  )[key]
                }
              >
                <strong>{money(summary.data![key], lang)}</strong>
              </PatientFilePanel>
            ))}
          </div>
        )}
      </State>
      <div className="file-account-ledgers">
        <PatientFilePanel
          title={ar ? "سجل رسوم الزيارات" : "Visit charge history"}
          icon={FileText}
        >
          <State resource={charges}>
            <Rows
              emptyContext="patientChargeHistory"
              rows={charges.data || []}
              scrollLabel={
                ar ? "جدول رسوم الزيارات" : "Visit charge history table"
              }
              columns={[
                {
                  key: "createdAt",
                  title: ar ? "التاريخ" : "Date",
                  render: (r) => date(r.createdAt, lang),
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
                  render: (r) => money(r.adjustedMinor ?? r.amountMinor, lang),
                },
                {
                  key: "allocatedMinor",
                  title: ar ? "المسدد" : "Paid",
                  render: (r) =>
                    r.allocatedMinor == null
                      ? "—"
                      : money(r.allocatedMinor, lang),
                },
                {
                  key: "outstandingMinor",
                  title: ar ? "المتبقي" : "Outstanding",
                  render: (r) =>
                    r.outstandingMinor == null ? (
                      "—"
                    ) : (
                      <strong className="file-fee-outstanding">
                        {money(r.outstandingMinor, lang)}
                      </strong>
                    ),
                },
                {
                  key: "visitId",
                  title: ar ? "الزيارة الأصلية" : "Original visit",
                },
              ]}
            />
            <More resource={charges} />
          </State>
        </PatientFilePanel>
        <PatientFilePanel
          title={ar ? "سجل المدفوعات" : "Payment history"}
          icon={Wallet}
        >
          <State resource={payments}>
            <Rows
              emptyContext="patientPaymentHistory"
              rows={payments.data || []}
              scrollLabel={ar ? "جدول المدفوعات" : "Payment history table"}
              columns={[
                {
                  key: "createdAt",
                  title: ar ? "التاريخ" : "Date",
                  render: (r) => date(r.createdAt, lang),
                },
                {
                  key: "amountMinor",
                  title: ar ? "المبلغ" : "Amount",
                  render: (r) => money(r.amountMinor, lang),
                },
                {
                  key: "method",
                  title: ar ? "طريقة الدفع" : "Payment method",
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
                    r.allocatedMinor == null
                      ? "—"
                      : money(r.allocatedMinor, lang),
                },
                {
                  key: "refundedMinor",
                  title: ar ? "المسترد" : "Refunded",
                  render: (r) =>
                    r.refundedMinor == null
                      ? "—"
                      : money(r.refundedMinor, lang),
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
    </>
  );
}

export function PatientMessages({ patientId }: { patientId: string }) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const [selected, setSelected] = useState("");
  const threads = useResource<Row[]>(
    hasPermission(actor, "chat.use")
      ? `/staff/chat?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  const messages = useResource<Row[]>(
    hasPermission(actor, "chat.use") && selected
      ? `/staff/chat/${selected}/messages?limit=25`
      : null,
  );
  return (
    <div className="file-messages-layout">
      <PatientFilePanel
        title={ar ? "محادثات الأسرة" : "Family conversations"}
        icon={MessageSquare}
      >
        <State resource={threads}>
          {threads.data?.length === 0 && (
            <PatientFileEmpty>
              {emptyDataText(ar, "patientFamilyConversations")}
            </PatientFileEmpty>
          )}
          {(threads.data || []).map((thread) => (
            <button
              type="button"
              className="file-conversation"
              key={thread.id}
              aria-pressed={thread.id === selected}
              onClick={() => setSelected(thread.id)}
            >
              <strong>{thread.title}</strong>
              <small>{date(thread.createdAt, lang)}</small>
            </button>
          ))}
          <More resource={threads} />
        </State>
      </PatientFilePanel>
      <PatientFilePanel
        title={ar ? "سجل المراسلات المخوّل" : "Authorized message history"}
        icon={MessageSquare}
      >
        {selected ? (
          <State resource={messages}>
            {messages.data?.length === 0 && (
              <PatientFileEmpty>
                {emptyDataText(ar, "patientConversationMessages")}
              </PatientFileEmpty>
            )}
            {(messages.data || []).map((message) => (
              <article className="file-message" key={message.id}>
                <strong>{message.actorName || message.senderName}</strong>
                <p>{message.body || message.text}</p>
                <small>{date(message.createdAt, lang)}</small>
              </article>
            ))}
            <More resource={messages} />
          </State>
        ) : (
          <PatientFileEmpty>
            {ar
              ? "اختر محادثة لعرض رسائلها."
              : "Select a conversation to view its messages."}
          </PatientFileEmpty>
        )}
      </PatientFilePanel>
    </div>
  );
}
