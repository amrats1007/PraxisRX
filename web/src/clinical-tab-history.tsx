import { emptyDataText } from "./i18n";
import type { EmptyMessageContext } from "./empty-messages";
import { useEffect, useState } from "react";
import { CalendarDays, Eye, History, LockKeyhole } from "lucide-react";
import { api, parse, type Row } from "./api";
import Modal from "./modal";
import {
  PatientExternalResult,
  PatientRecordBody,
} from "./patient-record-card";
import { Attachments } from "./communication";
import { Badge, State, useApp, useResource } from "./ui";
import { fileDateTime } from "./patient-file-date";
import {
  formattedMeasurementValue,
  hasMeasurementValue,
  measurementLabel,
  measurementLinkedDetails,
} from "./intake-measurements";
import {
  clinicalHistoryEntries,
  clinicalHistoryKinds,
  clinicalHistorySummary,
  historyMeasurements,
  type ClinicalHistoryEntry,
} from "./clinical-tab-history-model";
import "./clinical-tab-history.css";
import { resultStatusLabel } from "./result-history-card";

type HistoryResource = ReturnType<typeof useResource<Row[]>>;
const historyEmptyContexts: Record<
  string,
  readonly [EmptyMessageContext, EmptyMessageContext]
> = {
  visitIntake: ["clinicalPreviousIntake", "clinicalAllVisitsIntake"],
  growth: ["clinicalPreviousGrowth", "clinicalAllVisitsGrowth"],
  clinicalProfile: ["clinicalPreviousHistory", "clinicalAllVisitsHistory"],
  medicalExamination: [
    "clinicalPreviousExaminations",
    "clinicalAllVisitsExaminations",
  ],
  diagnosis: ["clinicalPreviousDiagnoses", "clinicalAllVisitsDiagnoses"],
  treatmentPlan: [
    "clinicalPreviousTreatmentPlans",
    "clinicalAllVisitsTreatmentPlans",
  ],
  prescription: [
    "clinicalPreviousPrescriptions",
    "clinicalAllVisitsPrescriptions",
  ],
  vaccine: ["clinicalPreviousVaccinations", "clinicalAllVisitsVaccinations"],
  followup: ["clinicalPreviousFollowups", "clinicalAllVisitsFollowups"],
  test: ["clinicalPreviousTests", "clinicalAllVisitsTests"],
};

export function ClinicalTabHistory({
  patientId,
  currentVisit,
  tab,
  visits,
  visitResource,
  ordersResource,
  allVisits = false,
}: {
  patientId: string;
  currentVisit: Row;
  tab: string;
  visits: Row[];
  visitResource: HistoryResource;
  ordersResource: HistoryResource;
  allVisits?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [selected, setSelected] = useState<ClinicalHistoryEntry | null>(null);
  const kinds = clinicalHistoryKinds[tab];
  const visitBased = tab === "visitIntake" || tab === "growth";
  const intakeFields = useResource<Row>(
    visitBased ? "/staff/reception/intake-settings" : null,
  );
  const records = useResource<Row[]>(
    kinds?.length
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=${kinds.join(",")}&limit=25`
      : null,
  );
  const missingVisits = useHistoryVisitMetadata(patientId, visits, [
    ...(records.data || []),
    ...(tab === "test" ? ordersResource.data || [] : []),
  ]);
  const entries = clinicalHistoryEntries({
    tab,
    currentVisit,
    visits: [...visits, ...missingVisits.data],
    records: records.data || [],
    orders: ordersResource.data || [],
  });
  const title = allVisits
    ? ar
      ? "بيانات جميع الزيارات"
      : "All visits data"
    : ar
      ? "بيانات الزيارات السابقة"
      : "Previous visits data";
  const visitEntries =
    tab === "clinicalProfile" && !allVisits
      ? entries.filter((entry) => entry.visitId)
      : entries;
  const hasMoreHistory = visitBased
    ? visitResource.hasMore
    : records.hasMore || (tab === "test" && ordersResource.hasMore);
  const strip = (entry: ClinicalHistoryEntry) => (
    <article
      key={entry.id}
      className="clinical-history-strip"
      data-visit-id={entry.visitId}
    >
      <span className="clinical-history-date">
        <CalendarDays size={16} aria-hidden="true" />
        <bdi dir="ltr">{fileDateTime(entry.date, lang)}</bdi>
      </span>
      {allVisits && (
        <span className="file-history-lifecycle">
          {entry.visitId
            ? !entry.visit
              ? ar
                ? "زيارة مسجلة"
                : "Recorded visit"
              : entry.visit.lifecycle === "closed"
                ? ar
                  ? "زيارة مغلقة"
                  : "Closed visit"
                : ar
                  ? "زيارة مفتوحة"
                  : "Open visit"
            : ar
              ? "سجل غير مرتبط بزيارة"
              : "Record without a linked visit"}
        </span>
      )}
      <p>
        {clinicalHistorySummary(
          entry,
          tab,
          ar,
          intakeFields.data?.fields || [],
        )}
      </p>
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setSelected(entry);
        }}
      >
        <Eye size={16} aria-hidden="true" />
        {ar ? "عرض التفاصيل" : "View details"}
      </button>
    </article>
  );
  return (
    <div className="clinical-history-section">
      <section className="clinical-previous-visits" aria-label={title}>
        <header className="clinical-history-heading">
          <h3>
            <History size={18} aria-hidden="true" />
            {title}
          </h3>
          <span>
            <LockKeyhole size={14} aria-hidden="true" />
            {ar ? "للعرض فقط" : "Read only"}
          </span>
        </header>
        <State
          resource={visitBased ? visitResource : records}
          moreLabel={ar ? "تحميل بيانات أقدم" : "Load older data"}
        >
          <State resource={intakeFields}>
            <State resource={missingVisits}>
              {tab === "test" && (
                <State resource={{ ...ordersResource, hasMore: false }}>
                  {null}
                </State>
              )}
              {visitEntries.length === 0 &&
                !(
                  tab === "test" &&
                  (ordersResource.loading || ordersResource.error)
                ) && (
                  <p data-empty-state="true" className="muted">
                    {emptyDataText(
                      ar,
                      hasMoreHistory
                        ? "clinicalLoadedHistory"
                        : historyEmptyContexts[tab]?.[allVisits ? 1 : 0] ||
                            (allVisits
                              ? "clinicalAllVisitSectionRecords"
                              : "clinicalPreviousVisitSectionRecords"),
                    )}
                  </p>
                )}
              <div className="clinical-history-strips">
                {visitEntries.map((entry) => strip(entry))}
              </div>
            </State>
          </State>
        </State>
        {tab === "test" && ordersResource.hasMore && (
          <button
            type="button"
            disabled={ordersResource.loadingMore}
            onClick={ordersResource.loadMore}
          >
            {ar ? "تحميل فحوصات أقدم" : "Load older tests"}
          </button>
        )}
      </section>
      {selected && (
        <HistoryDetails
          key={selected.id}
          entry={selected}
          tab={tab}
          patientId={patientId}
          allVisits={allVisits}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

export function useHistoryVisitMetadata(
  patientId: string,
  visits: Row[],
  items: Row[],
) {
  const { refresh, epochs, accessRevision } = useApp();
  const ids = [
    ...new Set(
      items
        .map((item) => item.visitId)
        .filter(
          (id): id is string =>
            !!id && !visits.some((visit) => visit.id === id),
        ),
    ),
  ].sort();
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([
    patientId,
    ids,
    refresh,
    epochs.visits,
    accessRevision,
    retry,
  ]);
  const [result, setResult] = useState<{
    key: string;
    data: Row[];
    error: string;
  }>({ key: "", data: [], error: "" });
  useEffect(() => {
    if (!ids.length) return;
    const controller = new AbortController();
    void Promise.all(
      ids.map((id) =>
        api<Row[]>(
          `/staff/visits?id=${encodeURIComponent(id)}`,
          "GET",
          undefined,
          undefined,
          undefined,
          { signal: controller.signal },
        ),
      ),
    )
      .then((pages) => {
        if (!controller.signal.aborted)
          setResult({ key, data: pages.flat(), error: "" });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setResult({ key, data: [], error: error.message });
      });
    return () => controller.abort();
  }, [key]);
  const current = result.key === key;
  return {
    data: current ? result.data : [],
    loading: !!ids.length && !current,
    error: current ? result.error : "",
    reload: () => setRetry((value) => value + 1),
  };
}

function HistoryDetails({
  entry,
  tab,
  patientId,
  onClose,
  allVisits = false,
}: {
  entry: ClinicalHistoryEntry;
  tab: string;
  patientId: string;
  onClose: () => void;
  allVisits?: boolean;
}) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const kinds = clinicalHistoryKinds[tab];
  const visitBased = tab === "visitIntake" || tab === "growth";
  const query = `patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(entry.visitId || "")}`;
  // Fetch the selected visit independently: the list page may contain only a
  // subset of its records. No editor or mutation control is mounted here.
  const records = useResource<Row[]>(
    entry.visitId && kinds?.length
      ? `/staff/records?${query}&kind=${kinds.join(",")}&limit=25`
      : null,
  );
  const orders = useResource<Row[]>(
    entry.visitId && tab === "test"
      ? `/staff/test-orders?${query}&limit=25`
      : null,
  );
  const exactVisit = useResource<Row[]>(
    entry.visitId && (visitBased || !entry.visit)
      ? `/staff/visits?id=${encodeURIComponent(entry.visitId)}&patientId=${encodeURIComponent(patientId)}`
      : null,
  );
  const visit =
    (visitBased ? undefined : entry.visit) ||
    exactVisit.data?.find((row) => row.id === entry.visitId);
  // Historical visits can be completed or outside today's reception queue.
  // Read their saved observations through the patient visit history instead.
  const intakeFields = useResource<Row>(
    entry.visitId && visitBased ? "/staff/reception/intake-settings" : null,
  );
  const allRecords = entry.visitId ? records.data || [] : entry.records;
  const allOrders = entry.visitId ? orders.data || [] : entry.orders;
  const sectionTitle =
    tab === "visitIntake"
      ? ar
        ? "القياسات والعلامات الحيوية"
        : "Measurements and vital signs"
      : tab === "clinicalProfile"
        ? ar
          ? "التاريخ المرضى"
          : "Medical history"
        : tab === "medicalExamination"
          ? ar
            ? "الفحص الطبى"
            : "Medical examination"
          : tab === "growth"
            ? ar
              ? "النمو"
              : "Growth"
            : t(tab);
  return (
    <Modal
      title={sectionTitle}
      subtitle={
        <>
          <span className="clinical-history-dialog-date">
            <CalendarDays size={15} aria-hidden="true" />
            <bdi dir="ltr">{fileDateTime(entry.date, lang)}</bdi>
          </span>
          <span className="clinical-history-readonly">
            <LockKeyhole size={13} aria-hidden="true" />
            {ar ? "للعرض فقط" : "Read only"}
          </span>
        </>
      }
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={onClose}
      className="clinical-history-dialog"
      footer={
        <footer className="clinical-history-dialog-footer">
          <span>
            {entry.visitId
              ? ar
                ? allVisits
                  ? "بيانات الزيارة"
                  : "بيانات الزيارة السابقة"
                : allVisits
                  ? "Visit data"
                  : "Previous visit data"
              : ar
                ? "سجل سابق غير مرتبط بزيارة"
                : "Previous record without a linked visit"}
          </span>
          <button type="button" onClick={onClose}>
            {ar ? "تم" : "Done"}
          </button>
        </footer>
      }
    >
      <State resource={exactVisit}>
        {visitBased && (
          <State resource={intakeFields}>
            {visit ? (
              <HistoricalMeasurements
                visit={visit}
                fields={intakeFields.data?.fields || []}
                tab={tab}
              />
            ) : (
              <p data-empty-state="true" className="muted">
                {emptyDataText(ar, "clinicalHistoricalVisitUnavailable")}
              </p>
            )}
          </State>
        )}
      </State>
      <State
        resource={records}
        moreLabel={ar ? "تحميل بقية السجلات" : "Load remaining records"}
      >
        {allRecords
          .filter(
            (record) => !entry.visitId || record.visitId === entry.visitId,
          )
          .map((record) => (
            <article key={record.id} className="clinical-history-detail-record">
              <header>
                <strong>
                  {record.kind === "external_test_result"
                    ? ar
                      ? "نتيجة فحص خارجي"
                      : "External test result"
                    : t(record.kind)}
                </strong>
              </header>
              {record.kind === "external_test_result" &&
              parse(record.body)?.externalResultId ? (
                <>
                  <PatientRecordBody
                    record={{
                      ...record,
                      body: Object.fromEntries(
                        Object.entries(parse(record.body) || {}).filter(
                          ([key]) =>
                            !["externalResultId", "attachmentIds"].includes(
                              key,
                            ),
                        ),
                      ),
                    }}
                  />
                  <PatientExternalResult
                    id={parse(record.body).externalResultId}
                    attachmentsOnly
                  />
                </>
              ) : (
                <PatientRecordBody record={record} />
              )}
              <Attachments
                patientId={record.patientId || patientId}
                recordId={record.id}
                readOnly
              />
            </article>
          ))}
      </State>
      {tab === "test" && (
        <State
          resource={orders}
          moreLabel={ar ? "تحميل بقية الفحوصات" : "Load remaining tests"}
        >
          {allOrders
            .filter(
              (order) => !entry.visitId || order.visitId === entry.visitId,
            )
            .map((order) => (
              <article
                key={order.id}
                className="clinical-history-detail-record"
              >
                <header>
                  <strong>{order.name}</strong>
                  <Badge>{resultStatusLabel(order.status, ar)}</Badge>
                </header>
                <PatientRecordBody
                  record={{
                    kind: "test_order",
                    body: {
                      ...Object.fromEntries(
                        Object.entries(order).filter(
                          ([key, value]) =>
                            ["category", "instructions"].includes(key) &&
                            hasMeasurementValue(value),
                        ),
                      ),
                      ...(order.result ? { result: parse(order.result) } : {}),
                    },
                  }}
                />
                <p className="muted">
                  {ar ? "تاريخ الطلب: " : "Requested at: "}
                  {fileDateTime(order.createdAt, lang)}
                </p>
                <Attachments
                  patientId={order.patientId || patientId}
                  testOrderId={order.id}
                  readOnly
                />
              </article>
            ))}
        </State>
      )}
    </Modal>
  );
}

export function HistoricalMeasurements({
  visit,
  tab,
  fields,
}: {
  visit: Row;
  tab: string;
  fields: Row[];
}) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  return (
    <div className="clinical-history-measurements">
      {tab === "visitIntake" && visit.chiefComplaint && (
        <div>
          <strong>{ar ? "الشكوى الرئيسية" : "Chief complaint"}</strong>
          <p className="preserve-lines">{visit.chiefComplaint}</p>
        </div>
      )}
      <dl>
        {historyMeasurements(visit, tab, fields).map(([key, observation]) => {
          const field: Row = {
            ...fields.find((item) => item.key === key),
            ...observation,
            key,
          };
          return (
            <div key={key}>
              <dt>
                {field.nameAr || field.nameEn
                  ? measurementLabel(field, lang)
                  : t(key)}
              </dt>
              <dd>
                <p>
                  {formattedMeasurementValue(field, observation.value, lang)}{" "}
                  {observation.unit || ""}
                </p>
                {observation.measuredAt && (
                  <p className="muted">
                    {ar ? "وقت القياس: " : "Measured at: "}
                    <bdi dir="ltr">
                      {fileDateTime(observation.measuredAt, lang)}
                    </bdi>
                  </p>
                )}
                {observation.posture && (
                  <p>
                    {ar ? "الوضعية: " : "Posture: "}
                    {observation.posture === "standing"
                      ? ar
                        ? "واقف"
                        : "Standing"
                      : observation.posture === "recumbent"
                        ? ar
                          ? "مستلقي"
                          : "Recumbent"
                        : observation.posture}
                  </p>
                )}
                {measurementLinkedDetails(field, observation, lang).map(
                  (detail, index) => (
                    <p key={index}>{detail}</p>
                  ),
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
