import {
  BarChart3,
  CalendarClock,
  ClipboardList,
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
import { PatientFilePanel } from "./patient-file-panel";
import { GrowthPanel } from "./growth";
import { fileDate } from "./patient-file-date";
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
}: {
  patientId: string;
  patient?: Row;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const clinicalRead = hasPermission(actor, "clinical.read");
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
              <ClinicalEncounterSummary patientId={patientId} complaint />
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
              ar ? "القياسات والعلامات الحيوية" : "Measurements and Vital Signs"
            }
          >
            <MeasurementComparisonContent
              patientId={patientId}
              revision={0}
              dirty={false}
              layout="split"
            />
          </PatientFilePanel>
          <PatientFilePanel
            className="file-medical-data-growth"
            icon={BarChart3}
            title={ar ? "النمو" : "Growth"}
          >
            <GrowthPanel patientId={patientId} patient={patient} />
          </PatientFilePanel>
        </>
      )}
    </div>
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
  const doseAmount = (amount: unknown, unit: unknown) =>
    amount != null && amount !== ""
      ? `${amount}${unit ? ` ${vaccinationDoseUnitLabel(String(unit), ar)}` : ""}`
      : "—";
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
          value: doseAmount(latest.doseAmount, latest.doseUnit),
        },
        { label: ar ? "مكان الجرعة" : "Dose Site", value: latest.site || "—" },
        {
          label: ar ? "ملاحظات الجرعة" : "Dose Notes",
          value: latest.notes || "—",
        },
      ]
    : [];
  const recommendedBody = recommended?.body || {};
  const recommendedValue = (key: string) =>
    recommendedBody.answers?.[key] ??
    recommendedBody[key] ??
    recommendedBody.scheduleDose?.[key];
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
        {
          label: ar ? "مقدار الجرعة" : "Dose Amount",
          value: doseAmount(
            recommendedValue("doseAmount"),
            recommendedValue("doseUnit"),
          ),
        },
        {
          label: ar ? "مكان الجرعة" : "Dose Site",
          value: String(recommendedValue("site") || "—"),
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
          {
            label: ar ? "مقدار الجرعة" : "Dose Amount",
            value: doseAmount(scheduled.doseAmount, scheduled.doseUnit),
          },
          {
            label: ar ? "مكان الجرعة" : "Dose Site",
            value: String(scheduled.site || "—"),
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
    // The next vaccination's target date shares the line with its name and
    // dose; the latest vaccination shows only its name and dose.
    const preview = [
      ...fields.slice(0, 2),
      ...(key === "next" ? fields.filter((field) => field.date) : []),
    ]
      .map((field) => field.value)
      .filter((value) => value !== "—")
      .join(" · ");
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
