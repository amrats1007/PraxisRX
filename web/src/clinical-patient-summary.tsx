import { useState } from "react";
import {
  ClipboardList,
  FilePenLine,
  FileText,
  FlaskConical,
  HeartPulse,
  Ruler,
  Scale,
  ShieldAlert,
  Stethoscope,
  Syringe,
  Thermometer,
} from "lucide-react";
import { list, parse, type Row } from "./api";
import { ReceptionPill } from "./reception-record";
import { hasPermission } from "./workspace-model";
import { useApp, useResource } from "./ui";
import { ClinicalTestOrder } from "./clinical-test-order";
import { ClinicalFollowupSummary } from "./clinical-followup-summary";
import { ClinicalSummaryValue } from "./clinical-summary-value";
import { ClinicalHistorySummary } from "./clinical-history-summary";
import { ClinicalChronicConditions } from "./clinical-chronic-conditions";
import { ClinicalEncounterSummary } from "./clinical-encounter-summary";
import {
  ClinicalSummaryHistory,
  useSummaryHistoryScan,
  type SummaryHistoryResource,
} from "./clinical-summary-history";
import {
  summaryMeasurements,
  summaryVisits,
} from "./clinical-summary-history-model";
import { clinicalVisitTime } from "./clinical-tab-history-model";
import { SummaryVisitMeasurements } from "./clinical-summary-measurements";
import Modal from "./modal";
import {
  formattedMeasurementValue,
  measurementLabel,
  measurementLinkedDetails,
} from "./intake-measurements";

export function EmptyClinicalPatientSummary() {
  const { lang } = useApp();
  const ar = lang === "ar";
  const card = (
    className: string,
    title: string,
    Icon: typeof FileText,
    history = false,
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
          <Icon size={18} aria-hidden="true" />
          {title}
        </strong>
      )}
      <ClinicalSummaryValue title={title} text="" />
    </section>
  );
  return (
    <section
      className="clinical-patient-summary"
      data-empty="true"
      aria-label={ar ? "ملخص المريض والزيارة" : "Patient and visit summary"}
    >
      {card(
        "clinical-doctor-note",
        ar ? "ملاحظة للطبيب" : "Note to doctor",
        FileText,
      )}
      <div className="clinical-history-summary-row">
        {card("clinical-allergies", ar ? "الحساسية" : "Allergies", ShieldAlert)}
        {card(
          "clinical-chronic-conditions",
          ar ? "الأمراض المزمنة" : "Chronic conditions",
          HeartPulse,
        )}
      </div>
      <div className="clinical-history-summary-row clinical-encounter-summary-row">
        {card(
          "clinical-intake-summary-card clinical-encounter-summary-card clinical-diagnosis-summary",
          ar ? "التشخيص" : "Diagnosis",
          ClipboardList,
        )}
        {card(
          "clinical-intake-summary-card clinical-encounter-summary-card clinical-plan-summary",
          ar ? "خطة العلاج" : "Treatment plan",
          FilePenLine,
        )}
      </div>
      <div className="clinical-history-summary-row clinical-intake-summary-row">
        {card(
          "clinical-complaint clinical-intake-summary-card",
          ar ? "الشكوى الرئيسية:" : "Chief complaint:",
          FileText,
        )}
        {card(
          "clinical-measurements clinical-intake-summary-card",
          ar ? "القياسات:" : "Measurements:",
          Ruler,
        )}
      </div>
      <div className="clinical-overview-history-grid">
        {card(
          "clinical-overview-tests",
          ar ? "الفحوصات" : "Tests",
          FlaskConical,
          true,
        )}
        {card(
          "clinical-overview-vaccines",
          ar ? "التطعيمات" : "Vaccinations",
          Syringe,
          true,
        )}
      </div>
    </section>
  );
}

export function ClinicalPatientSummary({
  patientId,
  visit,
  visitHistory,
  tests,
}: {
  patientId: string;
  visit?: Row;
  visitHistory: SummaryHistoryResource;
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
    intakeRead && visit?.id ? "/staff/reception/intake-settings" : null,
  );
  const profile = useResource<Row>(
    clinicalRead
      ? "/staff/clinical-profiles?patientId=" + encodeURIComponent(patientId)
      : null,
  );
  const [order, setOrder] = useState<Row | null>(null);
  const latestOrder = useResource<Row>(
    order ? "/staff/test-orders/" + encodeURIComponent(order.id) : null,
  );
  const detailOrder =
    latestOrder.data?.id === order?.id ? latestOrder.data : null;
  const listedOrder = tests.data?.find((test) => test.id === order?.id);
  const refreshedOrder =
    detailOrder && (!listedOrder || detailOrder.version >= listedOrder.version)
      ? detailOrder
      : listedOrder;
  const orderStale = !!(
    order &&
    refreshedOrder &&
    refreshedOrder.version > order.version
  );
  const observations = intakeRead ? summaryMeasurements(currentVisit) : [];
  const recordedVisits = intakeRead
    ? summaryVisits(visitHistory.data || [], currentVisit)
    : [];
  const complaints = recordedVisits.filter(
    (row) =>
      typeof row.chiefComplaint === "string" && row.chiefComplaint.trim(),
  );
  const measuredVisits = recordedVisits.filter(
    (row) => summaryMeasurements(row).length > 0,
  );
  useSummaryHistoryScan(
    visitHistory,
    intakeRead ? Math.min(complaints.length, measuredVisits.length) : 2,
  );
  const measurement = (key: string, value: any) => {
    const labels: Record<string, [string, string]> = {
      weight: ["الوزن", "Weight"],
      height: ["الطول", "Height"],
      temperature: ["الحرارة", "Temperature"],
    };
    const observation =
      typeof value === "object" && value !== null ? value : { value };
    const configured = list(intakeDefinitions.data?.fields).find(
      (field) => field.key === key,
    );
    const definition = {
      key,
      nameAr: labels[key]?.[0] || t(key),
      nameEn: labels[key]?.[1] || t(key),
      ...configured,
      ...observation,
    };
    const linked = measurementLinkedDetails(definition, observation, lang);
    const valueText =
      `${formattedMeasurementValue(definition, observation.value, lang)} ${observation.unit || ""}`.trim();
    return {
      label: measurementLabel(definition, lang),
      detail: [valueText, ...linked].join(" · "),
      text: [
        valueText,
        ...measurementLinkedDetails(definition, observation, lang, false),
      ].join(" · "),
      title: `${measurementLabel(definition, lang)}: ${valueText}${linked.length ? ` · ${linked.join(" · ")}` : ""}`,
      Icon:
        key === "temperature"
          ? Thermometer
          : key === "height"
            ? Ruler
            : key === "weight"
              ? Scale
              : Stethoscope,
    };
  };
  const measurementDetails = (entries: [string, Row][]) => (
    <dl className="clinical-measurement-details">
      {entries.map(([key, value]) => {
        const badge = measurement(key, value);
        return (
          <div className="clinical-measurement-detail" key={key}>
            <dt>
              <badge.Icon size={17} aria-hidden="true" />
              {badge.label}
            </dt>
            <dd>{badge.detail}</dd>
          </div>
        );
      })}
    </dl>
  );
  const doctorNote =
    typeof currentVisit?.doctorNote === "string" ? currentVisit.doctorNote : "";
  return (
    <section
      className="clinical-patient-summary"
      aria-label={ar ? "ملخص المريض والزيارة" : "Patient and visit summary"}
    >
      <section
        className="clinical-doctor-note"
        aria-label={ar ? "ملاحظة للطبيب" : "Note to doctor"}
      >
        <strong>
          <FileText size={18} aria-hidden="true" />
          {ar ? "ملاحظة للطبيب" : "Note to doctor"}
        </strong>
        <ClinicalSummaryValue
          title={ar ? "ملاحظة للطبيب" : "Note to doctor"}
          text={
            doctorNote.trim()
              ? doctorNote
              : ar
                ? "لا توجد ملاحظة مسجلة لهذه الزيارة."
                : "No note recorded for this visit."
          }
        />
      </section>
      <div className="clinical-history-summary-row">
        <ClinicalHistorySummary
          kind="allergy"
          profile={profile}
          canRead={clinicalRead}
        />
        <ClinicalChronicConditions profile={profile} canRead={clinicalRead} />
      </div>
      <ClinicalEncounterSummary patientId={patientId} />
      <div
        className="clinical-history-summary-row clinical-intake-summary-row"
        aria-label={ar ? "الشكوى والقياسات" : "Complaint and measurements"}
      >
        <section className="clinical-complaint clinical-intake-summary-card">
          <strong className="clinical-complaint-label">
            <FileText size={16} aria-hidden="true" />
            {ar ? "الشكوى الرئيسية:" : "Chief complaint:"}
          </strong>
          <ClinicalSummaryValue
            title={ar ? "الشكوى الرئيسية" : "Chief complaint"}
            text={
              !intakeRead
                ? ar
                  ? "بيانات الشكوى غير متاحة لهذا الحساب"
                  : "Complaint details are not available to this account"
                : currentVisit?.chiefComplaint ||
                  (ar
                    ? "لم تسجل شكوى لهذه الزيارة"
                    : "No complaint recorded for this visit")
            }
            actions={
              intakeRead && (
                <ClinicalSummaryHistory
                  label={ar ? "كل الشكاوى" : "All complaints"}
                  entries={complaints}
                  resource={visitHistory}
                  dateOf={clinicalVisitTime}
                  renderEntry={(row) => (
                    <p className="preserve-lines">{row.chiefComplaint}</p>
                  )}
                />
              )
            }
          />
        </section>
        <section className="clinical-measurements clinical-intake-summary-card">
          <strong className="clinical-complaint-label">
            <Ruler size={16} aria-hidden="true" />
            {ar ? "القياسات:" : "Measurements:"}
          </strong>
          <ClinicalSummaryValue
            title={
              ar
                ? "القياسات المسجلة عند الحضور"
                : "Measurements recorded at arrival"
            }
            text={
              observations.length
                ? observations
                    .map(([key, value]) => measurement(key, value).title)
                    .join(" | ")
                : !intakeRead
                  ? ar
                    ? "القياسات غير متاحة لهذا الحساب"
                    : "Measurements are not available to this account"
                  : ar
                    ? "لا توجد قياسات مسجلة"
                    : "No recorded measurements"
            }
            details={
              observations.length ? measurementDetails(observations) : undefined
            }
            actions={
              intakeRead && (
                <ClinicalSummaryHistory
                  label={ar ? "كل القياسات" : "All measurements"}
                  entries={measuredVisits}
                  resource={visitHistory}
                  dateOf={clinicalVisitTime}
                  renderEntry={(row) => (
                    <SummaryVisitMeasurements
                      visit={row}
                      fields={list(intakeDefinitions.data?.fields)}
                    />
                  )}
                />
              )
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
                      {badge.text}
                    </ReceptionPill>
                  );
                })}
              </span>
            )}
          </ClinicalSummaryValue>
        </section>
      </div>
      <ClinicalFollowupSummary
        patientId={patientId}
        visit={currentVisit}
        visitHistory={visitHistory}
        tests={tests}
        onOpenOrder={setOrder}
      />
      {order && (
        <Modal
          title={order.name}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setOrder(null)}
          className="clinical-result-dialog"
        >
          {latestOrder.error && (
            <div className="callout" role="alert">
              <p>{latestOrder.error}</p>
              <button type="button" onClick={latestOrder.reload}>
                {ar ? "إعادة تحميل بيانات الفحص" : "Retry order details"}
              </button>
            </div>
          )}
          {orderStale && (
            <div className="callout" role="status">
              <p>
                {ar
                  ? "تغيرت بيانات الفحص أو أضيف مستند. حمّل أحدث البيانات وراجعها قبل الحفظ؛ سيبقى النص الذي أدخلته."
                  : "This order changed or a document was added. Load and review the latest details before saving; your entered text is retained."}
              </p>
              <button
                type="button"
                onClick={() => setOrder({ ...refreshedOrder! })}
              >
                {ar ? "تحميل أحدث بيانات الفحص" : "Load latest order details"}
              </button>
            </div>
          )}
          <ClinicalTestOrder
            test={order}
            patientId={patientId}
            onSaved={() => setOrder(null)}
            stale={orderStale}
          />
        </Modal>
      )}
    </section>
  );
}
