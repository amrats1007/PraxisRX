import { emptyDataText } from "./i18n";
import type { EmptyMessageContext } from "./empty-messages";
import { useEffect, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Eye,
  FilePenLine,
  FileText,
  FlaskConical,
  History,
  Pill,
  Ruler,
  Stethoscope,
  Syringe,
} from "lucide-react";
import { api, parse, type Row } from "./api";
import Modal from "./modal";
import { ActionButton } from "./action-button";
import { ClinicalDetailsModal } from "./clinical-details-modal";
import { EncounterRecordBody } from "./encounter-record-body";
import { ClinicalMeasurementDetails } from "./clinical-measurement-details";
import {
  ClinicalHistoryTestGroups,
  GuardianBookingResults,
  useGuardianBookingResults,
  useGuardianResultVisitIds,
  type ExternalResultsResource,
} from "./clinical-history-test-card";
import {
  PatientExternalResult,
  PatientRecordBody,
} from "./patient-record-card";
import { Attachments } from "./communication";
import { Badge, State, useApp, useResource } from "./ui";
import { LocalizedDateTime } from "./localized-date-time";
import { fileDate } from "./patient-file-date";
import {
  formattedMeasurementResult,
  hasMeasurementValue,
  measurementLabel,
  measurementLinkedDetails,
} from "./intake-measurements";
import {
  clinicalHistoryEntries,
  clinicalVisitTime,
  historyKindsForTab,
  clinicalHistoryRecordedAt,
  currentHistoryRecords,
  historyMeasurements,
  type ClinicalHistoryEntry,
} from "./clinical-tab-history-model";
import "./clinical-tab-history.css";
import { isCustomClinicalTabKind } from "./clinical-tabs-model";
import { resultStatusLabel } from "./result-history-card";
import { resultText } from "./result-content";
import {
  ClinicalHistoryTimeline,
  ClinicalHistoryTimelineEntry,
} from "./clinical-history-timeline";

type HistoryResource = ReturnType<typeof useResource<Row[]>>;
const historyDetailIcons: Record<string, typeof History> = {
  visitIntake: Ruler,
  growth: BarChart3,
  clinicalProfile: ClipboardList,
  medicalExamination: Stethoscope,
  diagnosis: ClipboardCheck,
  treatmentPlan: FilePenLine,
  prescription: Pill,
  vaccine: Syringe,
  followup: CalendarDays,
  test: FlaskConical,
};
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
  tabTitle,
}: {
  patientId: string;
  currentVisit: Row;
  tab: string;
  tabTitle?: string;
  visits: Row[];
  visitResource: HistoryResource;
  ordersResource: HistoryResource;
  allVisits?: boolean;
}) {
  const { lang, actor } = useApp();
  const ar = lang === "ar";
  const guardian = actor?.portal === "guardian";
  const guardianTimeline = guardian && allVisits;
  const prefix = guardian ? "/guardian" : "/staff";
  const [selected, setSelected] = useState<ClinicalHistoryEntry | null>(null);
  const kinds = historyKindsForTab(tab);
  const visitBased = tab === "visitIntake" || tab === "growth";
  const intakeFields = useResource<Row>(
    visitBased ? "/staff/reception/intake-settings" : null,
  );
  const records = useResource<Row[]>(
    kinds?.length
      ? `${prefix}/records?patientId=${encodeURIComponent(patientId)}&kind=${kinds.join(",")}&limit=25`
      : null,
    allVisits && tab !== "clinicalProfile" ? "append" : "all",
  );
  // All visits lists only visits with data; a visit whose only tests are the
  // guardian's booking-request results joins it here.
  const guardianVisitIds = useGuardianResultVisitIds(
    patientId,
    allVisits && tab === "test",
  );
  const missingVisits = useHistoryVisitMetadata(patientId, visits, [
    ...(records.data || []),
    ...(tab === "test" ? ordersResource.data || [] : []),
    ...guardianVisitIds.map((visitId) => ({ visitId })),
  ]);
  const knownVisits = [...visits, ...missingVisits.data];
  const dataEntries = clinicalHistoryEntries({
    tab,
    currentVisit,
    visits: knownVisits,
    records: records.data || [],
    orders: ordersResource.data || [],
    includeEmptyVisits: !allVisits,
  });
  // The same previous-visit rules apply; only visits without data are added.
  const guardianEntries = guardianVisitIds.length
    ? clinicalHistoryEntries({
        tab,
        currentVisit,
        visits: knownVisits.filter((visit) =>
          guardianVisitIds.includes(visit.id),
        ),
        records: [],
        orders: [],
        includeEmptyVisits: true,
      }).filter(
        (entry) =>
          !dataEntries.some((known) => known.visitId === entry.visitId),
      )
    : [];
  const entries = guardianEntries.length
    ? [...dataEntries, ...guardianEntries].sort(
        (a, b) =>
          (Date.parse(clinicalVisitTime(b.visit) || b.date) || 0) -
            (Date.parse(clinicalVisitTime(a.visit) || a.date) || 0) ||
          a.id.localeCompare(b.id),
      )
    : dataEntries;
  const title = allVisits
    ? ar
      ? "بيانات جميع الزيارات"
      : "Data from All Visits"
    : ar
      ? "بيانات الزيارات السابقة"
      : "Data from Previous Visits";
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
        <time dateTime={entry.date || undefined} dir="ltr">
          {fileDate(entry.date, lang)}
        </time>
      </span>
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setSelected(entry);
        }}
      >
        <Eye size={16} aria-hidden="true" />
        {ar ? "عرض التفاصيل" : "View Details"}
      </button>
    </article>
  );
  return (
    <div className={guardianTimeline ? undefined : "clinical-history-section"}>
      {!allVisits && (
        <header className="clinical-history-heading">
          <h3>
            <History size={18} aria-hidden="true" />
            {title}
          </h3>
        </header>
      )}
      <section
        className={
          guardianTimeline ? "file-section-stack" : "clinical-previous-visits"
        }
        aria-label={title}
      >
        <State resource={{ ...visitResource, hasMore: false }}>
          <State
            resource={visitBased ? visitResource : records}
            moreLabel={ar ? "تحميل بيانات أقدم" : "Load Older Data"}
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
                {allVisits ? (
                  <ClinicalHistoryTimeline>
                    {visitEntries.map((entry) => (
                      <ClinicalVisitDetails
                        key={entry.id}
                        entry={entry}
                        tab={tab}
                        tabTitle={tabTitle}
                        patientId={patientId}
                        fields={intakeFields.data?.fields || []}
                        inline
                      />
                    ))}
                  </ClinicalHistoryTimeline>
                ) : (
                  <div
                    className="clinical-history-strips"
                    dir={ar ? "rtl" : "ltr"}
                  >
                    {visitEntries.map(strip)}
                  </div>
                )}
              </State>
            </State>
          </State>
        </State>
        {tab === "test" && ordersResource.hasMore && (
          <button
            type="button"
            disabled={ordersResource.loadingMore}
            onClick={ordersResource.loadMore}
          >
            {ar ? "تحميل فحوصات أقدم" : "Load Older Tests"}
          </button>
        )}
      </section>
      {selected && (
        <ClinicalVisitDetails
          key={selected.id}
          entry={selected}
          tab={tab}
          tabTitle={tabTitle}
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
  const { refresh, epochs, accessRevision, actor } = useApp();
  const guardian = actor?.portal === "guardian";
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
          guardian
            ? `/guardian/visits?patientId=${encodeURIComponent(patientId)}&id=${encodeURIComponent(id)}`
            : `/staff/visits?id=${encodeURIComponent(id)}`,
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

export function ClinicalVisitDetails({
  id,
  entry,
  tab,
  patientId,
  onClose,
  allVisits = false,
  inline,
  fields,
  orderedResults,
  externalResults,
  tabTitle,
}: {
  id?: string;
  entry: ClinicalHistoryEntry;
  tab: string;
  tabTitle?: string;
  patientId: string;
  allVisits?: boolean;
  fields?: Row[];
  orderedResults?: HistoryResource;
  externalResults?: ExternalResultsResource;
} & (
  { inline: true; onClose?: never } | { inline?: false; onClose: () => void }
)) {
  const { lang, t, actor } = useApp();
  const ar = lang === "ar";
  const guardian = actor?.portal === "guardian";
  const prefix = guardian ? "/guardian" : "/staff";
  const kinds = historyKindsForTab(tab);
  const visitBased = tab === "visitIntake" || tab === "growth";
  const query = `patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(entry.visitId || "")}`;
  const historyTestResults =
    tab === "test" && !!entry.visitId && !inline && !orderedResults;
  // The summary supplies both counted lists; history reads the selected visit.
  // No editor or mutation control is mounted here.
  const records = useResource<Row[]>(
    !(tab === "test" && orderedResults && externalResults) &&
      entry.visitId &&
      kinds?.length
      ? `${prefix}/records?${query}&kind=${kinds.join(",")}&limit=25`
      : null,
    inline && tab !== "clinicalProfile" ? "append" : "all",
  );
  const orders = useResource<Row[]>(
    !orderedResults && entry.visitId && tab === "test"
      ? `${prefix}/test-orders?${historyTestResults ? `patientId=${encodeURIComponent(patientId)}` : query}${guardian ? "&requested=1" : ""}&limit=25`
      : null,
    inline ? "append" : "all",
  );
  const exactVisit = useResource<Row[]>(
    entry.visitId && (visitBased || !entry.visit)
      ? `${prefix}/visits?id=${encodeURIComponent(entry.visitId)}&patientId=${encodeURIComponent(patientId)}`
      : null,
  );
  const visit =
    (visitBased ? undefined : entry.visit) ||
    exactVisit.data?.find((row) => row.id === entry.visitId);
  // Historical visits can be completed or outside today's reception queue.
  // Read their saved observations through the patient visit history instead.
  const intakeFields = useResource<Row>(
    entry.visitId && visitBased && !fields
      ? "/staff/reception/intake-settings"
      : null,
  );
  const allRecords = (
    entry.visitId ? records.data || [] : entry.records
  ).filter((record) => !entry.visitId || record.visitId === entry.visitId);
  // The summary supplies the same capture-visit results used by its count badge.
  const allOrders = orderedResults
    ? orderedResults.data || []
    : (entry.visitId ? orders.data || [] : entry.orders).filter(
        (order) => !entry.visitId || order.visitId === entry.visitId,
      );
  // Orders stay linked to the requesting visit; resultVisitId identifies where
  // their results were captured. Read every page before presenting this group.
  const previousVisitResults = historyTestResults
    ? {
        ...orders,
        data: (orders.data || []).filter(
          (order) =>
            order.status === "resulted" &&
            !!order.visitId &&
            order.visitId !== entry.visitId &&
            order.resultVisitId === entry.visitId,
        ),
      }
    : undefined;
  // The order already renders its current result. Keep result-record metadata
  // for timestamps without repeating that body; retain unmatched records.
  const detailRecords = currentHistoryRecords(allRecords).filter((record) =>
    orderedResults
      ? record.kind === "external_test_result"
      : record.kind !== "test_result" ||
        !allOrders.some(
          (order) => order.id === parse(record.body)?.testOrderId,
        ),
  );
  const testResultRecordedAt = (order: Row) =>
    clinicalHistoryRecordedAt(
      {
        ...entry,
        records: allRecords.filter(
          (record) =>
            record.kind === "test_result" &&
            parse(record.body)?.testOrderId === order.id,
        ),
        orders: [],
      },
      "test",
    );
  const guardianResults = useGuardianBookingResults(
    tab === "test" && inline ? entry.visitId : undefined,
  );
  const DetailIcon = historyDetailIcons[tab] || History;
  const detailRecordTitle = (kind: string) =>
    kind === "prescription"
      ? ar
        ? "الروشتة"
        : "Prescription"
      : isCustomClinicalTabKind(kind)
        ? tabTitle || (ar ? "بيانات التابة" : "Tab Details")
        : t(kind);
  const sectionTitle = tabTitle
    ? tabTitle
    : tab === "visitIntake"
      ? ar
        ? "القياسات والعلامات الحيوية"
        : "Measurements and Vital Signs"
      : tab === "clinicalProfile"
        ? ar
          ? "التاريخ المرضى"
          : "Medical History"
        : tab === "medicalExamination"
          ? ar
            ? "الفحص الطبى"
            : "Medical Examination"
          : tab === "growth"
            ? ar
              ? "النمو"
              : "Growth"
            : tab === "test"
              ? ar
                ? "الفحوصات"
                : "Tests"
              : detailRecordTitle(
                  tab === "treatmentPlan" ? "treatment_plan" : tab,
                );
  const emptySection = (
    <p data-empty-state="true" className="muted">
      {ar
        ? "لا توجد بيانات مسجلة في هذا القسم لهذه الزيارة."
        : "No data is recorded in this section for this visit."}
    </p>
  );
  const content = (
    <div className="clinical-history-dialog-body">
      <State resource={exactVisit}>
        {visitBased && (
          <State resource={intakeFields}>
            {visit ? (
              !historyMeasurements(visit, tab).length ? (
                emptySection
              ) : tab === "visitIntake" ? (
                <ClinicalMeasurementDetails
                  entries={historyMeasurements(
                    visit,
                    tab,
                    fields || intakeFields.data?.fields || [],
                  )}
                  fields={fields || intakeFields.data?.fields || []}
                />
              ) : (
                <HistoricalMeasurements
                  visit={visit}
                  fields={fields || intakeFields.data?.fields || []}
                  tab={tab}
                />
              )
            ) : (
              <p data-empty-state="true" className="muted">
                {emptyDataText(ar, "clinicalHistoricalVisitUnavailable")}
              </p>
            )}
          </State>
        )}
      </State>
      {tab === "diagnosis" && (
        <>
          {entry.visitId && (
            <>
              <State resource={exactVisit}>
                <section className="clinical-history-complaint-details">
                  <h3>
                    <FileText size={18} aria-hidden="true" />
                    {ar ? "الشكوى الرئيسية" : "Chief Complaint"}
                  </h3>
                  <p
                    className="clinical-summary-full-text"
                    dir="auto"
                    data-empty-state={!visit?.chiefComplaint || undefined}
                  >
                    {visit
                      ? visit.chiefComplaint ||
                        emptyDataText(ar, "clinicalChiefComplaint")
                      : emptyDataText(ar, "clinicalHistoricalVisitUnavailable")}
                  </p>
                </section>
              </State>
              <hr className="clinical-history-diagnosis-divider" />
            </>
          )}
          <h3 className="clinical-history-diagnosis-heading">
            <ClipboardCheck size={18} aria-hidden="true" />
            {ar ? "التشخيص" : "Diagnosis"}
          </h3>
        </>
      )}
      {tab === "test" && !inline ? (
        <ClinicalHistoryTestGroups
          patientId={patientId}
          visitId={entry.visitId || undefined}
          records={detailRecords}
          orders={allOrders}
          recordsResource={records}
          ordersResource={orderedResults || orders}
          previousVisitResults={previousVisitResults}
          externalResults={externalResults}
          expandOrderResults={!!orderedResults}
        />
      ) : (
        <State
          resource={records}
          moreLabel={ar ? "تحميل بقية السجلات" : "Load Remaining Records"}
        >
          {!visitBased &&
            tab !== "test" &&
            !detailRecords.length &&
            emptySection}
          {detailRecords.map((record) => (
            <article
              key={record.id}
              className="clinical-history-detail-record"
              data-record-kind={record.kind}
            >
              {(detailRecords.length > 1 ||
                (record.kind !== "longitudinal_history" &&
                  detailRecordTitle(record.kind) !== sectionTitle)) && (
                <header>
                  {record.kind !== "longitudinal_history" && (
                    <strong>
                      {record.kind === "external_test_result"
                        ? ar
                          ? "نتيجة فحص خارجي"
                          : "External Test Result"
                        : detailRecordTitle(record.kind)}
                    </strong>
                  )}
                  {detailRecords.length > 1 && (
                    <LocalizedDateTime value={record.createdAt} lang={lang} />
                  )}
                </header>
              )}
              {record.kind === "external_test_result" &&
              parse(record.body)?.externalResultId ? (
                <>
                  <PatientRecordBody
                    record={{
                      ...record,
                      body: Object.fromEntries(
                        Object.entries(parse(record.body) || {}).filter(
                          ([key, value]) =>
                            !["externalResultId", "attachmentIds"].includes(
                              key,
                            ) &&
                            !(key === "result" && !resultText(value).trim()),
                        ),
                      ),
                    }}
                  />
                  <PatientExternalResult
                    id={parse(record.body).externalResultId}
                    attachmentsOnly
                    guardian={guardian}
                  />
                </>
              ) : tab === "diagnosis" ? (
                <EncounterRecordBody record={record} summaryDiagnosis />
              ) : (
                <PatientRecordBody
                  record={record}
                  separateHistoryLabels={tab === "clinicalProfile"}
                  fullTextValues={tab === "treatmentPlan"}
                  ensureFields={
                    record.kind === "followup" ? ["notes"] : undefined
                  }
                  hideLabels={
                    record.kind === "treatment_plan" ? ["instructions"] : []
                  }
                />
              )}
              {tab === "test" && (
                <Attachments
                  patientId={record.patientId || patientId}
                  recordId={record.id}
                  readOnly
                  hideWhenEmpty
                  guardian={guardian}
                />
              )}
            </article>
          ))}
        </State>
      )}
      {tab === "test" && inline && (
        <GuardianBookingResults results={guardianResults} />
      )}
      {tab === "test" && inline && (
        <State
          resource={orders}
          moreLabel={ar ? "تحميل بقية الفحوصات" : "Load Remaining Tests"}
        >
          {allOrders.map((order) => {
            const resultRecordedAt = testResultRecordedAt(order);
            return (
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
                  <LocalizedDateTime value={order.createdAt} lang={lang} />
                </p>
                {resultRecordedAt && (
                  <p className="muted">
                    {ar ? "وقت تسجيل النتيجة: " : "Result Recorded at: "}
                    <LocalizedDateTime value={resultRecordedAt} lang={lang} />
                  </p>
                )}
                <Attachments
                  patientId={order.patientId || patientId}
                  testOrderId={order.id}
                  readOnly
                  hideWhenEmpty
                  guardian={guardian}
                />
              </article>
            );
          })}
        </State>
      )}
    </div>
  );
  const summaryDialog =
    tab === "visitIntake" ||
    tab === "diagnosis" ||
    tab === "treatmentPlan" ||
    tab === "test";
  const contentClass =
    tab === "visitIntake"
      ? "clinical-history-measurement-dialog"
      : tab === "diagnosis"
        ? "clinical-history-diagnosis-dialog clinical-history-dialog-diagnosis"
        : tab === "treatmentPlan"
          ? "clinical-history-treatment-plan-dialog clinical-history-dialog-treatmentPlan"
          : tab === "test"
            ? "clinical-history-test-dialog"
            : `clinical-history-content clinical-history-details clinical-history-dialog-${tab}`;
  if (inline)
    return (
      <ClinicalHistoryTimelineEntry
        date={entry.date}
        visitId={entry.visitId}
        status={
          !entry.visitId || !(visit || entry.visit)
            ? entry.visitId
              ? ar
                ? "زيارة مسجلة"
                : "Recorded Visit"
              : ar
                ? "سجل غير مرتبط بزيارة"
                : "Record Without a Linked Visit"
            : undefined
        }
      >
        <article
          className={`clinical-history-visit clinical-details-content ${contentClass}`}
          data-visit-id={entry.visitId}
        >
          {content}
        </article>
      </ClinicalHistoryTimelineEntry>
    );
  const DetailsModal = summaryDialog ? ClinicalDetailsModal : Modal;
  return (
    <DetailsModal
      id={id}
      title={sectionTitle}
      titleIcon={<DetailIcon size={22} aria-hidden="true" />}
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={onClose}
      className={`${summaryDialog ? "" : "clinical-history-dialog "}${contentClass}`}
      footer={
        summaryDialog ? undefined : (
          <footer className="clinical-history-dialog-footer">
            {(!entry.visitId || allVisits) && (
              <span>
                {entry.visitId
                  ? ar
                    ? "بيانات الزيارة"
                    : "Visit Data"
                  : ar
                    ? "سجل سابق غير مرتبط بزيارة"
                    : "Previous record without a linked visit"}
              </span>
            )}
            <ActionButton
              action="confirm"
              type="button"
              primary
              onClick={onClose}
            >
              {ar ? "تم" : "Done"}
            </ActionButton>
          </footer>
        )
      }
    >
      {content}
    </DetailsModal>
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
                  <bdi dir="auto">
                    {formattedMeasurementResult(
                      field,
                      observation.value,
                      observation.unit,
                      lang,
                    )}
                  </bdi>
                </p>
                {observation.posture && (
                  <p>
                    {ar ? "وضع قياس الطول: " : "Height Posture: "}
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
