import { emptyDataText } from "../shared/i18n";
import {
  CalendarClock,
  ClipboardList,
  FilePenLine,
  FileText,
  FlaskConical,
  HeartPulse,
  Ruler,
  ShieldAlert,
} from "lucide-react";
import { list, type Row } from "../shared/api";
import { ReceptionPill } from "../reception/reception-record";
import { hasPermission } from "../workspaces/workspace-model";
import { useApp, useResource } from "../shared/ui";
import { ClinicalFollowupSummary } from "./clinical-followup-summary";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { ClinicalHistorySummary } from "./clinical-history-summary";
import { ClinicalChronicConditions } from "./clinical-chronic-conditions";
import { ClinicalEncounterSummary } from "./clinical-encounter-summary";
import { summaryMeasurements } from "./clinical-summary-history-model";
import { MeasurementPostureIcon } from "../measurements/measurement-posture-icon";
import {
  clinicalMeasurement,
  ClinicalMeasurementDetails,
} from "./clinical-measurement-details";

export function EmptyClinicalPatientSummary() {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const card = (
    className: string,
    title: string,
    Icon: typeof FileText,
    history = false,
    iconSize = 18,
  ) => (
    <section className={className} aria-label={title}>
      {history ? (
        <header>
          <h3>
            <Icon size={17} aria-hidden="true" />
            {title}
          </h3>
        </header>
      ) : (
        <strong>
          <Icon size={iconSize} aria-hidden="true" />
          {title}
        </strong>
      )}
      <ClinicalSummaryValue title={title} hasData={false} text="" />
    </section>
  );
  return (
    <section
      className="clinical-patient-summary"
      data-empty="true"
      aria-label={ar ? "ملخص المريض والزيارة" : "Patient and Visit Summary"}
    >
      <div className="clinical-history-summary-row clinical-note-summary-row">
        {card(
          "clinical-doctor-note",
          ar ? "ملاحظة للطبيب" : "Note to Doctor",
          FileText,
        )}
        {card(
          "clinical-complaint clinical-intake-summary-card",
          ar ? "الشكوى الرئيسية" : "Chief Complaint",
          FileText,
          false,
          16,
        )}
      </div>
      <div className="clinical-history-summary-row">
        {card("clinical-allergies", ar ? "الحساسية" : "Allergies", ShieldAlert)}
        {card(
          "clinical-chronic-conditions",
          ar ? "الأمراض المزمنة" : "Chronic Conditions",
          HeartPulse,
        )}
      </div>
      <div className="clinical-summary-care-grid">
        {card(
          "clinical-intake-summary-card clinical-encounter-summary-card clinical-diagnosis-summary",
          ar ? "التشخيص" : "Diagnosis",
          ClipboardList,
          false,
          16,
        )}
        {card(
          "clinical-intake-summary-card clinical-encounter-summary-card clinical-plan-summary",
          ar ? "خطة العلاج" : "Treatment Plan",
          FilePenLine,
          false,
          16,
        )}
        {card(
          "clinical-measurements clinical-intake-summary-card",
          ar ? "القياسات" : "Measurements",
          Ruler,
          false,
          16,
        )}
        <div className="clinical-overview-history-grid">
          {card(
            "clinical-overview-tests",
            ar ? "الفحوصات" : "Tests",
            FlaskConical,
            true,
          )}
          {card(
            "clinical-overview-vaccines",
            ar ? "التطعيم القادم" : "Next Vaccination",
            CalendarClock,
            true,
          )}
        </div>
      </div>
    </section>
  );
}

export function ClinicalPatientSummary({
  patientId,
  visit,
  birthDate = "",
  tests,
}: {
  patientId: string;
  visit?: Row;
  birthDate?: string;
  tests: ReturnType<typeof useResource<Row[]>>;
}) {
  const { lang, t, actor } = useApp(),
    ar = lang === "ar";
  const clinicalRead = hasPermission(actor, "clinical.read");
  const currentVisit = visit?.patientId === patientId ? visit : undefined;
  const intakeRead =
    clinicalRead ||
    hasPermission(actor, "visits.intake") ||
    hasPermission(actor, "visits.intake.read");
  const intakeDefinitions = useResource<Row>(
    intakeRead && patientId ? "/staff/reception/intake-settings" : null,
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
  const measurementFields = list(intakeDefinitions.data?.fields);
  const observations = intakeRead
    ? summaryMeasurements(currentVisit, measurementFields)
    : [];
  const measurement = (key: string, value: Row) =>
    clinicalMeasurement(key, value, measurementFields, lang, t);
  const doctorNote =
    typeof currentVisit?.doctorNote === "string" ? currentVisit.doctorNote : "";
  return (
    <section
      className="clinical-patient-summary"
      aria-label={ar ? "ملخص المريض والزيارة" : "Patient and Visit Summary"}
    >
      <div
        className="clinical-history-summary-row clinical-note-summary-row"
        aria-label={ar ? "الملاحظة والشكوى" : "Note and Complaint"}
      >
        <section
          className="clinical-doctor-note"
          aria-label={ar ? "ملاحظة للطبيب" : "Note to Doctor"}
        >
          <strong>
            <FileText size={18} aria-hidden="true" />
            {ar ? "ملاحظة للطبيب" : "Note to Doctor"}
          </strong>
          <ClinicalSummaryValue
            title={ar ? "ملاحظة للطبيب" : "Note to Doctor"}
            hasData={!!doctorNote.trim()}
            detailsDialog={{
              subtitle: ar
                ? "ملاحظة الاستقبال المسجلة لهذه الزيارة"
                : "Reception note recorded for this visit",
            }}
            text={
              doctorNote.trim()
                ? doctorNote
                : emptyDataText(ar, "clinicalDoctorNote")
            }
          />
        </section>
        <section className="clinical-complaint clinical-intake-summary-card">
          <strong className="clinical-complaint-label">
            <FileText size={16} aria-hidden="true" />
            {ar ? "الشكوى الرئيسية" : "Chief Complaint"}
          </strong>
          <ClinicalSummaryValue
            title={ar ? "الشكوى الرئيسية" : "Chief Complaint"}
            hasData={
              intakeRead && !!String(currentVisit?.chiefComplaint ?? "").trim()
            }
            detailsDialog={{
              subtitle: ar
                ? "الشكوى كما سُجلت عند الاستقبال"
                : "Complaint as recorded at intake",
            }}
            text={
              !intakeRead
                ? ar
                  ? "بيانات الشكوى غير متاحة لهذا الحساب"
                  : "Complaint details are not available to this account"
                : currentVisit?.chiefComplaint ||
                  emptyDataText(ar, "clinicalChiefComplaint")
            }
          />
        </section>
      </div>
      <div className="clinical-history-summary-row">
        <ClinicalHistorySummary
          kind="allergy"
          profile={profile}
          history={history}
          canRead={clinicalRead}
        />
        <ClinicalChronicConditions
          profile={profile}
          history={history}
          canRead={clinicalRead}
        />
      </div>
      {/* Diagnosis beside tests; the treatment plan under the diagnosis takes
          the height of the measurements and next vaccination beside it. */}
      <div className="clinical-summary-care-grid">
        <ClinicalEncounterSummary patientId={patientId} fillPlan />
        <section className="clinical-measurements clinical-intake-summary-card">
          <strong className="clinical-complaint-label">
            <Ruler size={16} aria-hidden="true" />
            {ar ? "القياسات" : "Measurements"}
          </strong>
          <ClinicalSummaryValue
            hasData={observations.length > 0}
            title={
              ar ? "القياسات والعلامات الحيوية" : "Measurements and Vital Signs"
            }
            detailsDialog={{
              subtitle: ar
                ? "القياسات المسجلة لهذه الزيارة"
                : "Measurements recorded for this visit",
            }}
            text={
              observations.length
                ? observations
                    .map(([key, value]) => measurement(key, value).title)
                    .join(" · ")
                : !intakeRead
                  ? ar
                    ? "القياسات غير متاحة لهذا الحساب"
                    : "Measurements are not available to this account"
                  : emptyDataText(ar, "clinicalVisitMeasurements")
            }
            details={
              observations.length ? (
                <ClinicalMeasurementDetails
                  entries={observations}
                  fields={measurementFields}
                />
              ) : undefined
            }
          >
            {observations.length > 0 && (
              <span className="clinical-summary-measurements">
                {observations.map(([key, value]) => {
                  const badge = measurement(key, value);
                  return (
                    <ReceptionPill
                      key={key}
                      Icon={badge.Icon}
                      title={badge.title}
                    >
                      <span className="measurement-posture-value">
                        <bdi dir="auto">{badge.text}</bdi>
                        <MeasurementPostureIcon posture={badge.posture} />
                      </span>
                    </ReceptionPill>
                  );
                })}
              </span>
            )}
          </ClinicalSummaryValue>
        </section>
        <ClinicalFollowupSummary
          patientId={patientId}
          visit={currentVisit}
          birthDate={birthDate}
          tests={tests}
        />
      </div>
    </section>
  );
}
