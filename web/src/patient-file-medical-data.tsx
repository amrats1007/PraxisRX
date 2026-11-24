import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileText,
  FlaskConical,
  Syringe,
  Table2,
} from "lucide-react";
import { type Row } from "./api";
import { emptyDataText } from "./i18n";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import { ClinicalHistorySummary } from "./clinical-history-summary";
import { ClinicalEncounterSummary } from "./clinical-encounter-summary";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { ClinicalVaccinationDetails } from "./clinical-vaccination-details";
import { MeasurementComparisonContent } from "./measurement-comparison";
import { PatientFileEmpty, PatientFilePanel } from "./patient-file-panel";
import { ReceptionPill } from "./reception-record";
import { fileDate } from "./patient-file-date";
import { visitDateValue } from "./visit-date";
import { resultText } from "./result-content";
import type { ExternalResult } from "./external-result-form";
import {
  vaccinationKinds,
  vaccinationPreview,
} from "./clinical-overview-model";
import {
  latestRecordedVaccination,
  nextScheduledVaccination,
  vaccinationAgeLabel,
  vaccinationDoseUnitLabel,
} from "./vaccination-model";
import "./clinical-overview.css";
import "./patient-file-medical-data.css";

/** Patient-wide clinical picture: the latest of each record, not one visit. */
export function PatientFileMedicalData({
  patientId,
  patient,
  onOpenTests,
}: {
  patientId: string;
  patient?: Row;
  onOpenTests?: () => void;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const clinicalRead = hasPermission(actor, "clinical.read");
  const resultsRead = ["clinical.read", "results.read", "results.capture"].some(
    (permission) => hasPermission(actor, permission),
  );
  const profile = useResource<Row>(
    clinicalRead
      ? "/staff/clinical-profiles?patientId=" + encodeURIComponent(patientId)
      : null,
  );
  const history = useResource<Row[]>(
    clinicalRead
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=longitudinal_history&limit=100`
      : null,
    "all",
  );
  return (
    <div className="file-medical-data">
      {clinicalRead && (
        <>
          <div className="file-medical-data-clinical">
            <PatientFilePanel
              className="clinical-patient-summary"
              icon={ClipboardList}
              title={ar ? "الملخص السريري" : "Clinical Summary"}
            >
              <div className="clinical-history-summary-row">
                <ClinicalHistorySummary
                  kind="allergy"
                  profile={profile}
                  history={history}
                  canRead={clinicalRead}
                />
                <ClinicalHistorySummary
                  kind="condition"
                  profile={profile}
                  history={history}
                  canRead={clinicalRead}
                />
              </div>
              <ClinicalEncounterSummary patientId={patientId} />
              <PatientComplaints patientId={patientId} />
            </PatientFilePanel>
            <PatientFilePanel
              className="clinical-patient-summary file-medical-data-vaccines"
              icon={Syringe}
              title={ar ? "التطعيمات" : "Vaccinations"}
            >
              <PatientVaccinations patientId={patientId} patient={patient} />
            </PatientFilePanel>
          </div>
          <PatientFilePanel
            className="file-medical-data-comparison"
            icon={Table2}
            title={
              ar
                ? "مقارنة القياسات والعلامات الحيوية"
                : "Measurement and Vital Sign Comparison"
            }
          >
            <MeasurementComparisonContent
              patientId={patientId}
              revision={0}
              dirty={false}
            />
          </PatientFilePanel>
        </>
      )}
      {resultsRead && (
        <PatientTestResults patientId={patientId} onOpenTests={onOpenTests} />
      )}
    </div>
  );
}

function PatientComplaints({ patientId }: { patientId: string }) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const visits = useResource<Row[]>(
    `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=25`,
  );
  const complaints = (visits.data || [])
    .filter((visit) => String(visit.chiefComplaint ?? "").trim())
    .sort((a, b) =>
      String(visitDateValue(b) || "").localeCompare(
        String(visitDateValue(a) || ""),
      ),
    );
  const title = ar ? "شكاوى المريض" : "Patient Complaints";
  const latest = complaints[0];
  return (
    <section
      className="clinical-complaint clinical-intake-summary-card"
      aria-label={title}
    >
      <strong>
        <FileText size={16} aria-hidden="true" />
        {title}
      </strong>
      <State resource={{ ...visits, hasMore: false }}>
        <ClinicalSummaryValue
          title={title}
          hasData={!!latest}
          forceDetails={complaints.length > 1}
          detailsDialog={{
            titleIcon: <FileText size={22} aria-hidden="true" />,
          }}
          text={
            latest
              ? String(latest.chiefComplaint)
              : emptyDataText(ar, "patientChiefComplaints")
          }
          details={
            latest ? (
              <ul className="file-medical-data-list">
                {complaints.map((visit) => (
                  <li key={visit.id}>
                    <bdi className="file-medical-data-date">
                      {fileDate(visitDateValue(visit), lang)}
                    </bdi>
                    <span dir="auto">{visit.chiefComplaint}</span>
                  </li>
                ))}
              </ul>
            ) : undefined
          }
        />
      </State>
    </section>
  );
}

function PatientVaccinations({
  patientId,
  patient,
}: {
  patientId: string;
  patient?: Row;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const records = useResource<Row[]>(
    `/staff/records?patientId=${encodeURIComponent(patientId)}&kind=${vaccinationKinds.join(",")}&status=saved&limit=200`,
    "all",
  );
  const catalog = useResource<Row>("/staff/clinical-master-data");
  const birthDate = String(patient?.dob || "");
  const today = String(catalog.data?.today || "");
  const scheduleRows = catalog.data?.value?.vaccinationSchedule?.rows || [];
  const saved = records.data || [];
  const latest = latestRecordedVaccination(saved, scheduleRows, birthDate);
  const recommended = today ? vaccinationPreview(saved, today)[0] : undefined;
  const scheduled =
    !recommended && today && birthDate
      ? nextScheduledVaccination(scheduleRows, birthDate, today, saved)
      : undefined;
  const state = {
    ...records,
    loading:
      records.loading ||
      catalog.loading ||
      (!records.error && (records.hasMore || records.loadingMore)),
    error: records.error || catalog.error,
    hasMore: false,
    reload: () => {
      records.reload();
      catalog.reload();
    },
  };
  const latestFields = latest
    ? [
        {
          label: ar ? "التطعيم" : "Vaccine",
          value: latest[ar ? "nameAr" : "nameEn"] || "—",
        },
        {
          label: ar ? "الجرعة / المرحلة" : "Dose / Stage",
          value: latest[ar ? "doseAr" : "doseEn"] || "—",
        },
        {
          label: ar ? "العمر المستهدف" : "Target Age",
          value: latest.hasTargetAge
            ? vaccinationAgeLabel(latest, ar, true)
            : "—",
        },
        {
          label: ar ? "التاريخ المستهدف" : "Target Date",
          value: fileDate(latest.targetDate, lang),
          date: true,
        },
        {
          label: ar ? "مقدار الجرعة" : "Dose Amount",
          value:
            latest.doseAmount != null
              ? `${latest.doseAmount}${latest.doseUnit ? ` ${vaccinationDoseUnitLabel(latest.doseUnit, ar)}` : ""}`
              : "—",
        },
        { label: ar ? "مكان الجرعة" : "Dose Site", value: latest.site || "—" },
        {
          label: ar ? "ملاحظات الجرعة" : "Dose Notes",
          value: latest.notes || "—",
        },
      ]
    : [];
  const nextFields = recommended
    ? [
        {
          label: ar ? "التطعيم" : "Vaccine",
          value: recommended.name || "—",
        },
        {
          label: ar ? "الجرعة / المرحلة" : "Dose / Stage",
          value: String(
            recommended.body.answers?.doseLabel ||
              recommended.body.doseLabel ||
              "—",
          ),
        },
        {
          label: ar ? "التاريخ المستهدف" : "Target Date",
          value: fileDate(recommended.date, lang),
          date: true,
        },
      ]
    : scheduled
      ? [
          {
            label: ar ? "التطعيم" : "Vaccine",
            value:
              scheduled[ar ? "nameAr" : "nameEn"] ||
              scheduled.nameAr ||
              scheduled.nameEn ||
              "—",
          },
          {
            label: ar ? "الجرعة / المرحلة" : "Dose / Stage",
            value:
              scheduled[ar ? "doseAr" : "doseEn"] ||
              scheduled.doseAr ||
              scheduled.doseEn ||
              "—",
          },
          {
            label: ar ? "العمر المستهدف" : "Target Age",
            value: vaccinationAgeLabel(scheduled, ar, true),
          },
          {
            label: ar ? "التاريخ المستهدف" : "Target Date",
            value: fileDate(scheduled.targetDate, lang),
            date: true,
          },
        ]
      : [];
  const card = (
    key: "latest" | "next",
    title: string,
    dialogTitle: string,
    fields: typeof latestFields,
    empty: string,
    Icon: typeof Syringe,
  ) => {
    const preview = fields
      .slice(0, 2)
      .map((field) => field.value)
      .filter((value) => value !== "—")
      .join(" · ");
    const targetDate = fields.find(
      (field) => field.date && field.value !== "—",
    );
    return (
      <section
        className={`clinical-intake-summary-card file-medical-data-vaccine-${key}`}
        aria-label={title}
      >
        <strong>
          <Icon size={16} aria-hidden="true" />
          {title}
        </strong>
        <State resource={state}>
          <ClinicalSummaryValue
            title={dialogTitle}
            hasData={fields.length > 0}
            forceDetails={fields.length > 0}
            detailsDialog={{ titleIcon: <Icon size={22} aria-hidden="true" /> }}
            text={fields.length ? preview || "—" : empty}
            details={
              fields.length ? (
                <ClinicalVaccinationDetails fields={fields} />
              ) : undefined
            }
          />
          {targetDate && (
            <p className="file-medical-data-vaccine-date">
              <span>{targetDate.label}</span>
              <bdi className="file-medical-data-date">{targetDate.value}</bdi>
            </p>
          )}
        </State>
      </section>
    );
  };
  return (
    <div className="clinical-history-summary-row">
      {card(
        "latest",
        ar ? "آخر تطعيم" : "Latest Vaccination",
        ar
          ? "آخر تطعيم مسجل للمريض"
          : "Latest Recorded Vaccination for This Patient",
        latestFields,
        emptyDataText(ar, "clinicalLatestVaccination"),
        Syringe,
      )}
      {card(
        "next",
        ar ? "التطعيم القادم" : "Next Vaccination",
        ar ? "التطعيم القادم للمريض" : "Next Vaccination for This Patient",
        nextFields,
        emptyDataText(ar, "clinicalNoUnrecordedNextVaccination"),
        CalendarClock,
      )}
    </div>
  );
}

function PatientTestResults({
  patientId,
  onOpenTests,
}: {
  patientId: string;
  onOpenTests?: () => void;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const Arrow = ar ? ChevronLeft : ChevronRight;
  const query = `patientId=${encodeURIComponent(patientId)}&limit=25`;
  const orders = useResource<Row[]>(`/staff/test-orders?${query}`);
  const external = useResource<ExternalResult[]>(
    `/staff/external-results?${query}`,
  );
  const results = [
    ...(orders.data || [])
      .filter((order) => order.status === "resulted")
      .map((order) => ({
        id: "order:" + order.id,
        name: String(order.name || "—"),
        date: String(order.visitDate || order.createdAt || ""),
        text: resultText(order.result),
        external: false,
      })),
    ...(external.data || [])
      .filter((result) => result.status === "captured")
      .map((result) => ({
        id: "external:" + result.id,
        name: result.name || "—",
        date: String(result.testDate || ""),
        text: resultText(result.result),
        external: true,
      })),
  ].sort(
    (a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name),
  );
  const shown = results.slice(0, 8);
  const state = {
    loading: orders.loading || external.loading,
    error: orders.error || external.error,
    reload: () => {
      orders.reload();
      external.reload();
    },
  };
  return (
    <PatientFilePanel
      className="file-medical-data-tests"
      icon={FlaskConical}
      title={ar ? "نتائج الفحوصات" : "Test Results"}
      aside={
        onOpenTests && results.length > 0 ? (
          <button
            type="button"
            className="file-medical-data-tests-link"
            onClick={onOpenTests}
          >
            {ar ? "عرض كل الفحوصات" : "View All Tests"}
            <Arrow size={16} aria-hidden="true" />
          </button>
        ) : undefined
      }
    >
      <State resource={state}>
        {shown.length ? (
          <ul className="file-medical-data-results">
            {shown.map((result) => (
              <li key={result.id}>
                <span className="file-medical-data-result-name" dir="auto">
                  {result.name}
                </span>
                <ReceptionPill tone={result.external ? "blue" : "teal"}>
                  {result.external
                    ? ar
                      ? "نتيجة خارجية"
                      : "External Result"
                    : ar
                      ? "فحص مطلوب"
                      : "Ordered Test"}
                </ReceptionPill>
                <bdi className="file-medical-data-date">
                  {fileDate(result.date, lang)}
                </bdi>
                <span className="file-medical-data-result-text" dir="auto">
                  {result.text.trim() || "—"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <PatientFileEmpty>
            {emptyDataText(ar, "patientTestResults")}
          </PatientFileEmpty>
        )}
      </State>
    </PatientFilePanel>
  );
}
