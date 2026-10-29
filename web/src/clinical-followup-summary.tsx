import { emptyDataText } from "./i18n";
import { useEffect, useState } from "react";
import { FlaskConical, Syringe } from "lucide-react";
import { parse, type Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import {
  vaccinationKinds,
  previousClinicalVisit,
} from "./clinical-overview-model";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import {
  useSummaryHistoryScan,
  type SummaryHistoryResource,
} from "./clinical-summary-history";
import { PatientExternalResult } from "./patient-record-card";
import { fileDate } from "./patient-file-date";
import { resultStatusLabel } from "./result-history-card";
import { ClinicalDetailsModal } from "./clinical-details-modal";
import {
  latestRecordedVaccination,
  vaccinationAgeLabel,
  vaccinationDoseUnitLabel,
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
  const { actor, lang, t } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const clinicalRead = can("clinical.read");
  const [history, setHistory] = useState<"tests" | null>(null);
  const vaccines = useResource<Row[]>(
    clinicalRead
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=${vaccinationKinds.join(",")}&status=saved&limit=200`
      : null,
  );
  const vaccinationCatalog = useResource<Row>(
    clinicalRead ? "/staff/clinical-master-data" : null,
  );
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
  const latestDose = latestRecordedVaccination(
    vaccines.data || [],
    vaccinationCatalog.data?.value?.vaccinationSchedule?.rows || [],
    birthDate,
  );
  const latestValues = latestDose
    ? {
        name: latestDose[ar ? "nameAr" : "nameEn"] || "—",
        dose: latestDose[ar ? "doseAr" : "doseEn"] || "—",
        age: latestDose.hasTargetAge
          ? vaccinationAgeLabel(latestDose, ar, true)
          : "—",
        date: fileDate(latestDose.targetDate),
        amount:
          latestDose.doseAmount != null
            ? `${latestDose.doseAmount}${latestDose.doseUnit ? ` ${vaccinationDoseUnitLabel(latestDose.doseUnit, ar)}` : ""}`
            : "—",
        site: latestDose.site || "—",
        notes: latestDose.notes || "—",
      }
    : undefined;
  const latestText = latestValues
    ? [
        latestValues.name,
        latestValues.dose,
        latestValues.age,
        latestValues.date,
        latestValues.amount,
        latestValues.site,
      ].join(" · ")
    : emptyDataText(ar, "clinicalLatestVaccination");
  const vaccinationDetail = (label: string, value: string, date = false) => (
    <div>
      <dt>{label}:</dt>
      <dd>
        <bdi dir={date ? "ltr" : "auto"}>{value}</bdi>
      </dd>
    </div>
  );
  const vaccinesState = {
    ...vaccines,
    loading:
      vaccines.loading ||
      vaccinationCatalog.loading ||
      (!vaccines.error && (vaccines.hasMore || vaccines.loadingMore)),
    hasMore: false,
    reload: () => {
      vaccines.reload();
      vaccinationCatalog.reload();
    },
  };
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
            detailsDialog={{
              titleIcon: <FlaskConical size={22} aria-hidden="true" />,
            }}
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
      <section className="clinical-overview-vaccines" aria-label={t("vaccine")}>
        <header>
          <h3>
            <Syringe size={17} aria-hidden="true" />
            {t("vaccine")}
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
              title={
                ar
                  ? "آخر تطعيم مسجل للمريض"
                  : "Latest recorded vaccination for this patient"
              }
              detailsDialog={{
                titleIcon: <Syringe size={22} aria-hidden="true" />,
              }}
              text={latestText}
              forceDetails={!!latestDose}
              details={
                latestValues ? (
                  <div className="clinical-summary-vaccination-details">
                    <dl>
                      {vaccinationDetail(
                        ar ? "التطعيم" : "Vaccine",
                        latestValues.name,
                      )}
                      {vaccinationDetail(
                        ar ? "الجرعة / المرحلة" : "Dose / stage",
                        latestValues.dose,
                      )}
                    </dl>
                    <dl>
                      {vaccinationDetail(
                        ar ? "العمر المستهدف" : "Target age",
                        latestValues.age,
                      )}
                      {vaccinationDetail(
                        ar ? "التاريخ المستهدف" : "Target date",
                        latestValues.date,
                        true,
                      )}
                    </dl>
                    <dl>
                      {vaccinationDetail(
                        ar ? "مقدار الجرعة" : "Dose amount",
                        latestValues.amount,
                      )}
                      {vaccinationDetail(
                        ar ? "مكان الجرعة" : "Dose site",
                        latestValues.site,
                      )}
                    </dl>
                    <dl className="clinical-summary-vaccination-notes">
                      {vaccinationDetail(
                        ar ? "ملاحظات الجرعة" : "Dose notes",
                        latestValues.notes,
                      )}
                    </dl>
                  </div>
                ) : undefined
              }
            />
          </State>
        )}
      </section>
      {history && (
        <ClinicalDetailsModal
          title={ar ? "كل الفحوصات" : "All tests"}
          titleIcon={<FlaskConical size={22} aria-hidden="true" />}
          subtitle={ar ? "سجل المريض" : "Patient history"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setHistory(null)}
          className="clinical-summary-history-dialog"
        >
          <State resource={tests}>{orderDetails(allOrders)}</State>
          <State resource={external}>
            {externalRows.map((row) => (
              <article key={row.id} className="clinical-summary-history-entry">
                <PatientExternalResult id={row.id} />
              </article>
            ))}
          </State>
        </ClinicalDetailsModal>
      )}
    </div>
  );
}
