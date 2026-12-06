import { emptyDataText } from "../shared/i18n";
import { useEffect, useId, useState } from "react";
import { CalendarClock, FlaskConical } from "lucide-react";
import { type Row } from "../shared/api";
import { State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import { vaccinationKinds } from "./clinical-overview-model";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { ClinicalVaccinationDetails } from "./clinical-vaccination-details";
import { type SummaryHistoryResource } from "./clinical-summary-history";
import { ReceptionPill } from "../reception/reception-record";
import { fileDate } from "../patients/patient-file-date";
import type { ExternalResult } from "../investigations/external-result-form";
import { ClinicalVisitDetails } from "./clinical-tab-history";
import { useGuardianBookingResultsResource } from "./clinical-history-test-card";
import { clinicalVisitTime } from "./clinical-tab-history-model";
import {
  nextScheduledVaccinations,
  nextVaccinationSummary,
} from "../vaccination/vaccination-model";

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
  const { actor, lang } = useApp(),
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
  // Results the guardian sent with the booking request count beside the
  // team's captured results; the results dialog lists both.
  const guardianReported = useGuardianBookingResultsResource(visitId);
  const orderedResults = orderedRows.length;
  const externalResults =
    externalRows.length + (guardianReported.data?.testResults || []).length;
  // The next vaccination follows the patient's age: the unrecorded schedule
  // doses with the earliest target date today or later, whatever came before.
  const today = String(vaccinationCatalog.data?.today || "");
  const nextDoses =
    today && birthDate
      ? nextScheduledVaccinations(
          vaccinationCatalog.data?.value?.vaccinationSchedule?.rows || [],
          birthDate,
          today,
          vaccines.data || [],
        )
      : [];
  const nextSummary = nextVaccinationSummary(nextDoses, ar);
  const nextValues = nextDoses.length
    ? { ...nextSummary, date: fileDate(nextSummary.targetDate, lang) }
    : undefined;
  const nextText = nextValues
    ? // The summary line shows only the vaccine and its dose; the rest stays
      // in the details dialog.
      [nextValues.name, nextValues.dose]
        .filter((value) => value && value !== "—")
        .join(" · ")
    : emptyDataText(ar, "clinicalNoUnrecordedNextVaccination");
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
    loading:
      orderedResultsResource.loading ||
      external.loading ||
      guardianReported.loading,
    error: tests.error || external.error || guardianReported.error,
    reload: () => {
      tests.reload();
      external.reload();
      guardianReported.reload();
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
      <section
        className="clinical-overview-vaccines"
        aria-label={ar ? "التطعيم القادم" : "Next Vaccination"}
      >
        <header>
          <h3>
            <CalendarClock size={17} aria-hidden="true" />
            {ar ? "التطعيم القادم" : "Next Vaccination"}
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
              hasData={!!nextValues}
              title={
                ar
                  ? "التطعيم القادم للمريض"
                  : "Next Vaccination for This Patient"
              }
              detailsDialog={{}}
              text={nextText}
              forceDetails={!!nextValues}
              details={
                nextValues ? (
                  <ClinicalVaccinationDetails
                    fields={[
                      {
                        label: ar ? "التطعيم" : "Vaccine",
                        value: nextValues.name,
                      },
                      {
                        label: ar ? "الجرعة / المرحلة" : "Dose / Stage",
                        value: nextValues.dose,
                      },
                      {
                        label: ar ? "العمر المستهدف" : "Target Age",
                        value: nextValues.age,
                      },
                      {
                        label: ar ? "التاريخ المستهدف" : "Target Date",
                        value: nextValues.date,
                        date: true,
                      },
                      {
                        label: ar ? "مقدار الجرعة" : "Dose Amount",
                        value: nextValues.amount,
                      },
                      {
                        label: ar ? "مكان الجرعة" : "Dose Site",
                        value: nextValues.site,
                      },
                      {
                        label: ar ? "ملاحظات الجرعة" : "Dose Notes",
                        value: nextValues.notes,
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
