import { emptyDataText } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { FlaskConical, Syringe } from "lucide-react";
import { parse, type Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { useReceptionToday } from "./reception-day-clock";
import {
  vaccinationKinds,
  vaccinationEntries,
  vaccinationPreview,
  previousClinicalVisit,
} from "./clinical-overview-model";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import {
  useSummaryHistoryScan,
  type SummaryHistoryResource,
} from "./clinical-summary-history";
import {
  PatientExternalResult,
  PatientRecordBody,
} from "./patient-record-card";
import { clinicalHistorySummary } from "./clinical-tab-history-model";
import { fileDate } from "./patient-file-date";
import { LocalizedDateTime } from "./localized-date-time";
import { resultStatusLabel } from "./result-history-card";
import Modal from "./modal";
import {
  nextScheduledVaccination,
  vaccinationAgeLabel,
  vaccinationTargetDate,
} from "./vaccination-model";

function useCompletePages(resource: SummaryHistoryResource, enabled: boolean) {
  useEffect(() => {
    if (
      enabled &&
      resource.hasMore &&
      !resource.fetching &&
      !resource.loadingMore &&
      !resource.error
    )
      resource.loadMore();
  }, [
    enabled,
    resource.hasMore,
    resource.fetching,
    resource.loadingMore,
    resource.error,
    resource.loadMore,
  ]);
}

export function ClinicalFollowupSummary({
  patientId,
  visit,
  birthDate = "",
  visitHistory,
  tests,
  onOpenOrder,
}: {
  patientId: string;
  visit?: Row;
  birthDate?: string;
  visitHistory: SummaryHistoryResource;
  tests: SummaryHistoryResource;
  onOpenOrder: (order: Row) => void;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const clinicalRead = can("clinical.read");
  const [history, setHistory] = useState<"tests" | "vaccines" | null>(null);
  const today = useReceptionToday();
  const vaccines = useResource<Row[]>(
    clinicalRead
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=${vaccinationKinds.join(",")}&status=saved&limit=200`
      : null,
  );
  const vaccinationCatalog = useResource<Row>(
    clinicalRead ? "/staff/clinical-master-data" : null,
  );
  const refreshVaccinationCatalog = useRef(vaccinationCatalog.reload);
  refreshVaccinationCatalog.current = vaccinationCatalog.reload;
  useEffect(() => {
    if (!clinicalRead) return;
    const refresh = () => refreshVaccinationCatalog.current();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [clinicalRead]);
  const external = useResource<Row[]>(
    ["clinical.read", "results.read", "results.create", "results.capture"].some(
      can,
    )
      ? `/staff/external-results?patientId=${encodeURIComponent(patientId)}`
      : null,
  );
  // Visit lists are ordered by creation time; scan all pages before choosing by attendance time.
  useCompletePages(visitHistory, !!visit);
  useCompletePages(vaccines, clinicalRead);
  const previous = previousClinicalVisit(visitHistory.data || [], visit);
  const resolvingVisit =
    !visitHistory.error &&
    (visitHistory.loading || visitHistory.fetching || visitHistory.hasMore);
  const previousOrders = useResource<Row[]>(
    previous && !resolvingVisit && !visitHistory.error
      ? `/staff/test-orders?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(previous.id)}&limit=200`
      : null,
  );
  useCompletePages(previousOrders, !!previous);
  const previousTests = (previousOrders.data || []).filter(
    (order) => order.visitId === previous?.id && order.status !== "cancelled",
  );
  const allOrders = tests.data || [];
  const externalRows = (external.data || []).filter(
    (row) => row.status !== "superseded",
  );
  const testCount = allOrders.length + externalRows.length;
  useSummaryHistoryScan(tests, testCount);
  useSummaryHistoryScan(external, testCount);
  useCompletePages(tests, history === "tests");
  useCompletePages(external, history === "tests");
  const allVaccines = vaccinationEntries(vaccines.data || [], today);
  const schedule = vaccinationCatalog.data?.value?.vaccinationSchedule;
  const hasSchedule = schedule !== undefined && schedule !== null;
  const scheduleToday = vaccinationCatalog.data?.today || today;
  const nextDose = hasSchedule
    ? nextScheduledVaccination(
        schedule.rows || [],
        birthDate,
        scheduleToday,
        vaccines.data || [],
      )
    : undefined;
  const next = !hasSchedule
    ? vaccinationPreview(vaccines.data || [], today)[0]
    : undefined;
  const nextDoseText = nextDose
    ? [
        nextDose[ar ? "nameAr" : "nameEn"] ||
          nextDose.nameAr ||
          nextDose.nameEn,
        nextDose[ar ? "doseAr" : "doseEn"] ||
          nextDose.doseAr ||
          nextDose.doseEn,
        vaccinationAgeLabel(nextDose, ar, true),
        nextDose.doseAmount != null && nextDose.doseUnit
          ? `${nextDose.doseAmount} ${nextDose.doseUnit}`
          : "",
        fileDate(nextDose.targetDate),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const ageUnavailable =
    hasSchedule &&
    schedule.rows?.some((row: Row) => row.enabled !== false) &&
    (!birthDate ||
      birthDate > scheduleToday ||
      !vaccinationTargetDate(birthDate, { age: 0, ageUnit: "days" }));
  const vaccinesState = {
    ...vaccines,
    loading:
      vaccines.loading ||
      vaccinationCatalog.loading ||
      (!vaccines.error && (vaccines.hasMore || vaccines.loadingMore)),
    error: vaccines.error || vaccinationCatalog.error,
    hasMore: false,
    reload: () => {
      vaccines.reload();
      vaccinationCatalog.reload();
    },
  };
  const nextSummary = next
    ? clinicalHistorySummary(
        {
          id: next.record.id,
          date: next.date,
          records: [next.record],
          orders: [],
        },
        "vaccine",
        ar,
      )
        .split(" · ")
        .filter((part) => part !== next.date && part !== next.name)
        .join(" · ")
    : "";
  const nextText = nextDose
    ? nextDoseText
    : hasSchedule
      ? ageUnavailable
        ? ar
          ? "تعذّر تحديد التطعيم القادم؛ راجع تاريخ ميلاد المريض."
          : "The next vaccination cannot be determined; review the patient's birth date."
        : emptyDataText(ar, "clinicalNoUnrecordedNextVaccination")
      : next
        ? [
            next.name || (ar ? "تطعيم موصى به" : "Recommended vaccination"),
            next.date
              ? fileDate(next.date)
              : next.body.timeframe ||
                (ar ? "موعد غير محدد" : "Date not specified"),
            nextSummary,
          ]
            .filter(
              (value, index, values) =>
                value && values.indexOf(value) === index,
            )
            .join(" · ")
        : emptyDataText(ar, "clinicalNextVaccination");
  const orderText = (order: Row) => {
    const result = parse(order.result);
    return [
      order.name,
      order.instructions,
      order.status !== "ordered" ? resultStatusLabel(order.status, ar) : "",
      result?.text ||
        (result && Object.keys(result).length ? JSON.stringify(result) : ""),
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const canCaptureOrder = (order: Row) =>
    order.status !== "cancelled" &&
    (order.status === "ordered"
      ? can("clinical.create") || can("results.create")
      : can("clinical.write") || can("results.capture"));
  const orderDetails = (orders: Row[], interactive = true) => (
    <div className="clinical-summary-history-list">
      {orders.map((order) => (
        <article key={order.id} className="clinical-summary-history-entry">
          <h3>{order.name}</h3>
          <p className="clinical-summary-full-text">{orderText(order)}</p>
          {interactive &&
            (order.result ||
              order.status === "resulted" ||
              canCaptureOrder(order)) && (
              <button
                type="button"
                onClick={() => {
                  setHistory(null);
                  onOpenOrder({ ...order });
                }}
                aria-label={`${order.result || order.status === "resulted" ? (ar ? "عرض النتيجة" : "View result") : ar ? "إدخال النتيجة" : "Enter result"} ${order.name}`}
              >
                {order.result || order.status === "resulted"
                  ? ar
                    ? "عرض النتيجة"
                    : "View result"
                  : ar
                    ? "إدخال النتيجة"
                    : "Enter result"}
              </button>
            )}
        </article>
      ))}
    </div>
  );
  const testsState = {
    ...previousOrders,
    loading:
      !visitHistory.error &&
      !previousOrders.error &&
      (resolvingVisit ||
        previousOrders.loading ||
        previousOrders.fetching ||
        previousOrders.hasMore),
    error: visitHistory.error || previousOrders.error,
    reload: visitHistory.error ? visitHistory.reload : previousOrders.reload,
    hasMore: false,
  };
  return (
    <div className="clinical-overview-history-grid">
      <section
        className="clinical-overview-tests"
        aria-label={ar ? "الفحوصات" : "Tests"}
      >
        <header>
          <h3>
            <FlaskConical size={17} aria-hidden="true" />
            {ar ? "الفحوصات" : "Tests"}
          </h3>
        </header>
        <State resource={testsState}>
          <ClinicalSummaryValue
            title={ar ? "فحوصات الزيارة السابقة" : "Previous visit tests"}
            text={
              previousTests.length
                ? previousTests.map(orderText).join(" | ")
                : emptyDataText(
                    ar,
                    previous
                      ? "clinicalPreviousVisitTests"
                      : "clinicalNoPreviousVisitTests",
                  )
            }
            details={
              previousTests.length
                ? orderDetails(previousTests, false)
                : undefined
            }
            actions={
              testCount > 1 ? (
                <button
                  type="button"
                  className="clinical-overview-link clinical-summary-history-trigger"
                  data-tooltip={ar ? "كل الفحوصات" : "All tests"}
                  aria-description={ar ? "كل الفحوصات" : "All tests"}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setHistory("tests");
                  }}
                >
                  {ar ? "الكل" : "All"}
                </button>
              ) : undefined
            }
          />
        </State>
        {(tests.error || external.error) && (
          <button
            type="button"
            className="clinical-overview-link"
            onClick={() => {
              tests.reload();
              external.reload();
            }}
          >
            {ar ? "إعادة تحميل سجل الفحوصات" : "Retry test history"}
          </button>
        )}
      </section>
      <section
        className="clinical-overview-vaccines"
        aria-label={ar ? "التطعيمات" : "Vaccinations"}
      >
        <header>
          <h3>
            <Syringe size={17} aria-hidden="true" />
            {ar ? "التطعيمات" : "Vaccinations"}
          </h3>
        </header>
        {!clinicalRead ? (
          <p className="clinical-overview-empty">
            {ar
              ? "عرض السجل غير متاح لهذا الحساب"
              : "Clinical history is not available to this account"}
          </p>
        ) : (
          <State resource={vaccinesState}>
            <ClinicalSummaryValue
              title={ar ? "التطعيم القادم" : "Next vaccination"}
              text={nextText}
              forceDetails={!!nextDose}
              details={
                nextDose ? (
                  <>
                    <p className="clinical-summary-full-text">{nextDoseText}</p>
                    {nextDose.notes && (
                      <p className="clinical-summary-full-text preserve-lines">
                        {nextDose.notes}
                      </p>
                    )}
                  </>
                ) : next ? (
                  <>
                    <p className="clinical-summary-full-text">{nextText}</p>
                    <PatientRecordBody record={next.record} />
                  </>
                ) : undefined
              }
              actions={
                allVaccines.length > 1 ? (
                  <button
                    type="button"
                    className="clinical-overview-link clinical-summary-history-trigger"
                    data-tooltip={ar ? "كل التطعيمات" : "All vaccinations"}
                    aria-description={ar ? "كل التطعيمات" : "All vaccinations"}
                    aria-haspopup="dialog"
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      setHistory("vaccines");
                    }}
                  >
                    {ar ? "الكل" : "All"}
                  </button>
                ) : undefined
              }
            />
          </State>
        )}
      </section>
      {history && (
        <Modal
          title={
            history === "tests"
              ? ar
                ? "كل الفحوصات"
                : "All tests"
              : ar
                ? "كل التطعيمات"
                : "All vaccinations"
          }
          subtitle={ar ? "سجل المريض" : "Patient history"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setHistory(null)}
          className="clinical-summary-dialog clinical-summary-history-dialog"
        >
          {history === "tests" ? (
            <>
              <State resource={tests}>{orderDetails(allOrders)}</State>
              <State resource={external}>
                {externalRows.map((row) => (
                  <article
                    key={row.id}
                    className="clinical-summary-history-entry"
                  >
                    <PatientExternalResult id={row.id} />
                  </article>
                ))}
              </State>
            </>
          ) : (
            <State resource={vaccines}>
              <div className="clinical-summary-history-list">
                {allVaccines.map((entry) => (
                  <article
                    className="clinical-summary-history-entry"
                    key={entry.record.id}
                  >
                    <header>
                      <h3>
                        {entry.name ||
                          (ar ? "تطعيم مسجل" : "Recorded vaccination")}
                      </h3>
                      <LocalizedDateTime
                        value={entry.date || entry.record.createdAt}
                        lang={lang}
                      />
                    </header>
                    <PatientRecordBody record={entry.record} />
                  </article>
                ))}
              </div>
            </State>
          )}
        </Modal>
      )}
    </div>
  );
}
