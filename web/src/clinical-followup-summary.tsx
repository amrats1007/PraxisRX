import { emptyDataText } from "./i18n";
import { useEffect, useId, useState } from "react";
import { FlaskConical, Syringe } from "lucide-react";
import { type Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { vaccinationKinds } from "./clinical-overview-model";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { ClinicalVaccinationDetails } from "./clinical-vaccination-details";
import { type SummaryHistoryResource } from "./clinical-summary-history";
import { ReceptionPill } from "./reception-record";
import { fileDate } from "./patient-file-date";
import type { ExternalResult } from "./external-result-form";
import { ClinicalVisitDetails } from "./clinical-tab-history";
import { clinicalVisitTime } from "./clinical-tab-history-model";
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
  tests,
}: {
  patientId: string;
  visit?: Row;
  birthDate?: string;
  tests: SummaryHistoryResource;
}) {
  const { actor, lang, t } = useApp(),
    ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const clinicalRead = can("clinical.read");
  const [resultsOpen, setResultsOpen] = useState(false);
  const resultsDialogId = useId();
  const vaccines = useResource<Row[]>(
    clinicalRead
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=${vaccinationKinds.join(",")}&status=saved&limit=200`
      : null,
  );
  const vaccinationCatalog = useResource<Row>(
    clinicalRead ? "/staff/clinical-master-data" : null,
  );
  const external = useResource<ExternalResult[]>(
    ["clinical.read", "results.read", "results.create", "results.capture"].some(
      can,
    )
      ? `/staff/external-results?patientId=${encodeURIComponent(patientId)}`
      : null,
    "all",
  );
  useCompletePages(vaccines, clinicalRead);
  useCompletePages(tests, !!visit);
  const visitId = visit?.patientId === patientId ? visit.id : undefined;
  const orderedRows = visitId
    ? (tests.data || []).filter(
        (order) =>
          order.status === "resulted" &&
          // Legacy results belong to their original visit when capture metadata is absent.
          (order.resultVisitId || order.visitId) === visitId,
      )
    : [];
  const externalRows = visitId
    ? (external.data || []).filter(
        (result) => result.status === "captured" && result.visitId === visitId,
      )
    : [];
  const orderedResults = orderedRows.length;
  const externalResults = externalRows.length;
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
        date: fileDate(latestDose.targetDate, lang),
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
  const orderedResultsResource = {
    ...tests,
    data: orderedRows,
    loading:
      tests.loading || (!tests.error && (tests.hasMore || tests.loadingMore)),
    hasMore: false,
  };
  const externalResultsResource = {
    ...external,
    data: externalRows,
    hasMore: false,
  };
  const testsState = {
    loading: orderedResultsResource.loading || external.loading,
    error: tests.error || external.error,
    reload: () => {
      tests.reload();
      external.reload();
    },
  };
  const canViewResults =
    !testsState.loading &&
    !testsState.error &&
    orderedResults + externalResults > 0;
  useEffect(() => {
    if (!canViewResults) setResultsOpen(false);
  }, [canViewResults]);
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
        <div className="clinical-overview-result-summary">
          <State resource={testsState}>
            <span
              className="clinical-overview-result-counts"
              role="group"
              aria-label={
                ar
                  ? "نتائج الفحوصات المسجلة في الزيارة الحالية"
                  : "Test results recorded in the current visit"
              }
            >
              <ReceptionPill tone="teal">
                <bdi dir="ltr">{orderedResults}</bdi>{" "}
                {ar
                  ? "نتيجة فحص مطلوب"
                  : orderedResults === 1
                    ? "Ordered Test Result"
                    : "Ordered Test Results"}
              </ReceptionPill>
              <ReceptionPill tone="blue">
                <bdi dir="ltr">{externalResults}</bdi>{" "}
                {ar
                  ? "نتيجة فحص خارجي"
                  : externalResults === 1
                    ? "External Test Result"
                    : "External Test Results"}
              </ReceptionPill>
            </span>
          </State>
          {canViewResults && (
            <button
              type="button"
              className="clinical-overview-link clinical-summary-view"
              aria-haspopup="dialog"
              aria-expanded={resultsOpen}
              aria-controls={resultsOpen ? resultsDialogId : undefined}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setResultsOpen(true);
              }}
            >
              {ar ? "عرض" : "View"}
            </button>
          )}
        </div>
      </section>
      {resultsOpen && canViewResults && (
        <ClinicalVisitDetails
          id={resultsDialogId}
          entry={{
            id: visitId || "current-visit",
            visitId,
            date: clinicalVisitTime(visit),
            visit,
            records: [],
            orders: [],
          }}
          tab="test"
          patientId={patientId}
          orderedResults={orderedResultsResource}
          externalResults={externalResultsResource}
          onClose={() => setResultsOpen(false)}
        />
      )}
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
              hasData={!!latestDose}
              title={
                ar
                  ? "آخر تطعيم مسجل للمريض"
                  : "Latest Recorded Vaccination for This Patient"
              }
              detailsDialog={{
                titleIcon: <Syringe size={22} aria-hidden="true" />,
              }}
              text={latestText}
              forceDetails={!!latestDose}
              details={
                latestValues ? (
                  <ClinicalVaccinationDetails
                    fields={[
                      {
                        label: ar ? "التطعيم" : "Vaccine",
                        value: latestValues.name,
                      },
                      {
                        label: ar ? "الجرعة / المرحلة" : "Dose / Stage",
                        value: latestValues.dose,
                      },
                      {
                        label: ar ? "العمر المستهدف" : "Target Age",
                        value: latestValues.age,
                      },
                      {
                        label: ar ? "التاريخ المستهدف" : "Target Date",
                        value: latestValues.date,
                        date: true,
                      },
                      {
                        label: ar ? "مقدار الجرعة" : "Dose Amount",
                        value: latestValues.amount,
                      },
                      {
                        label: ar ? "مكان الجرعة" : "Dose Site",
                        value: latestValues.site,
                      },
                      {
                        label: ar ? "ملاحظات الجرعة" : "Dose Notes",
                        value: latestValues.notes,
                      },
                    ]}
                  />
                ) : undefined
              }
            />
          </State>
        )}
      </section>
    </div>
  );
}
