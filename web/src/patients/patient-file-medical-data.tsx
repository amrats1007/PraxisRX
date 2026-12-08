import {
  BarChart3,
  CalendarClock,
  ClipboardList,
  FlaskConical,
  Syringe,
  Table2,
} from "lucide-react";
import { type Row } from "../shared/api";
import { emptyDataText } from "../shared/i18n";
import { State, useApp, useResource } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import { ClinicalHistorySummary } from "../clinical/clinical-history-summary";
import { ClinicalEncounterSummary } from "../clinical/clinical-encounter-summary";
import { ClinicalSummaryValue } from "../clinical/clinical-summary-value";
import { ClinicalPrescriptionSummary } from "../clinical/clinical-prescription-summary";
import { PatientTestsOverview } from "./patient-tests-overview";
import { ClinicalVaccinationDetails } from "../clinical/clinical-vaccination-details";
import { VaccinationRecordDetails } from "../vaccination/vaccination-record-details";
import { MeasurementComparisonContent } from "../measurements/measurement-comparison";
import { PatientFilePanel } from "./patient-file-panel";
import { GrowthPanel } from "../growth/growth";
import { fileDate } from "./patient-file-date";
import { vaccinationKinds } from "../clinical/clinical-overview-model";
import {
  latestRecordedVaccinations,
  nextScheduledVaccinations,
  nextVaccinationSummary,
  vaccinationAgeLabel,
  vaccinationDoseUnitLabel,
} from "../vaccination/vaccination-model";
import "../clinical/clinical-overview.css";
import "./patient-file-medical-data.css";
import "../vaccination/vaccination.css";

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
              {/* Diagnosis over prescription; the treatment plan beside them
                  takes both rows. */}
              <div className="file-medical-data-encounter">
                <ClinicalEncounterSummary
                  patientId={patientId}
                  complaint
                  fillPlan
                />
                <ClinicalPrescriptionSummary patientId={patientId} />
              </div>
            </PatientFilePanel>
            <PatientFilePanel
              className="clinical-patient-summary file-medical-data-vaccines"
              icon={Syringe}
              title={ar ? "التطعيمات" : "Vaccinations"}
            >
              <PatientVaccinations patientId={patientId} patient={patient} />
            </PatientFilePanel>
          </div>
          {/* Every test: doctor-requested and external, with their results. */}
          <PatientFilePanel
            className="file-medical-data-tests"
            icon={FlaskConical}
            title={ar ? "الفحوصات" : "Tests"}
          >
            <PatientTestsOverview patientId={patientId} />
          </PatientFilePanel>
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
  // Vaccinations given together share the latest one's target date; the
  // dialog lists them all.
  const latestGroup = latestRecordedVaccinations(
    saved,
    scheduleRows,
    birthDate,
  );
  const latest = latestGroup[0];
  const scheduled =
    today && birthDate
      ? nextScheduledVaccinations(scheduleRows, birthDate, today, saved)
      : [];
  const next = nextVaccinationSummary(scheduled, ar);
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
  const nextFields = scheduled.length
    ? [
        { label: ar ? "التطعيم" : "Vaccine", value: next.name },
        { label: ar ? "الجرعة / المرحلة" : "Dose / Stage", value: next.dose },
        { label: ar ? "العمر المستهدف" : "Target Age", value: next.age },
        {
          label: ar ? "التاريخ المستهدف" : "Target Date",
          value: fileDate(next.targetDate, lang),
          date: true,
        },
        { label: ar ? "مقدار الجرعة" : "Dose Amount", value: next.amount },
        { label: ar ? "مكان الجرعة" : "Dose Site", value: next.site },
        { label: ar ? "ملاحظات الجرعة" : "Dose Notes", value: next.notes },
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
    // Every filled field: the vaccine name bare, the rest
    // labelled in bold ("Dose / Stage: …"). Vaccines given together list
    // their names and doses side by side.
    const filled = (value: unknown) =>
      value != null && value !== "" && value !== "—";
    const groupJoin = (values: unknown[]) =>
      values.filter(filled).map(String).join(" / ");
    const rawParts: { label?: string; value: unknown }[] =
      key === "latest" && latestGroup.length > 1
        ? [
            {
              value: groupJoin(
                latestGroup.map((entry) => entry[ar ? "nameAr" : "nameEn"]),
              ),
            },
            {
              label: fields[1].label,
              value: groupJoin(
                latestGroup.map((entry) => entry[ar ? "doseAr" : "doseEn"]),
              ),
            },
            // Only the shared target age and date: amount, site and notes
            // differ per vaccine and stay in the dialog.
            ...fields.slice(2, 4),
          ]
        : fields.map((field, index) =>
            index === 0 ? { value: field.value } : field,
          );
    const parts = rawParts
      .filter((part) => filled(part.value))
      .map((part) => ({ label: part.label, value: String(part.value) }));
    // The vaccine name gets its own line; the labelled details follow on the
    // next one.
    const name = parts[0] && !parts[0].label ? parts[0].value : "";
    const details = parts.filter((part) => part.label);
    const preview = [
      name,
      details.map((part) => `${part.label}: ${part.value}`).join(" · "),
    ]
      .filter(Boolean)
      .join("\n");
    const previewContent = parts.length ? (
      <>
        {name && (
          <span className="file-medical-data-vaccine-name" dir="auto">
            {name}
          </span>
        )}
        {details.length > 0 && (
          // Each "label: value" pair wraps as one, like the test details line
          // of the results screen.
          <span className="file-medical-data-vaccine-fields">
            {details.map((part, index) => (
              <span key={part.label}>
                <strong>{part.label}:</strong> <bdi>{part.value}</bdi>
                {/* Ends its pair, so a wrapped line starts with a label. */}
                {index < details.length - 1 && (
                  <span className="file-medical-data-vaccine-separator">
                    {" · "}
                  </span>
                )}
              </span>
            ))}
          </span>
        )}
      </>
    ) : undefined;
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
            text={fields.length ? preview || "—" : empty}
            children={fields.length ? previewContent : undefined}
            detailsDialog={
              key === "latest"
                ? { className: "vaccination-record-dialog" }
                : undefined
            }
            details={
              !fields.length ? undefined : key === "latest" && latest ? (
                // The latest vaccination opens the full saved record: its
                // vaccine and dose details plus the administration details.
                <div className="file-medical-data-vaccine-records">
                  {latestGroup.map((entry) => (
                    <VaccinationRecordDetails
                      key={String(entry.record.id)}
                      record={entry.record}
                      scheduleDose={entry}
                      birthDate={birthDate}
                    />
                  ))}
                </div>
              ) : (
                <ClinicalVaccinationDetails fields={fields} />
              )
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
