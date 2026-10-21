import { useState } from "react";
import {
  CalendarDays,
  Check,
  Clock3,
  Eye,
  FileText,
  FlaskConical,
  Pencil,
  Ruler,
  Scale,
  Stethoscope,
  Syringe,
  Thermometer,
} from "lucide-react";
import { list, parse, type Row } from "./api";
import { displayLocale } from "./i18n";
import { ReceptionPill } from "./reception-record";
import { hasPermission } from "./workspace-model";
import { More, State, useApp, useResource } from "./ui";
import { useReceptionToday } from "./reception-day-clock";
import {
  vaccinationKinds,
  vaccinationEntries,
  vaccinationPreview,
} from "./clinical-overview-model";
import { PatientRecordBody } from "./patient-record-card";
import { ClinicalTestOrder } from "./clinical-test-order";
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

export function ClinicalPatientSummary({
  patientId,
  visit,
  visitHistory,
  tests,
  onOpenTests,
}: {
  patientId: string;
  visit?: Row;
  visitHistory: SummaryHistoryResource;
  tests: ReturnType<typeof useResource<Row[]>>;
  onOpenTests: () => void;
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
  const capture =
    hasPermission(actor, "clinical.write") ||
    hasPermission(actor, "results.capture");
  const profile = useResource<Row>(
    clinicalRead
      ? "/staff/clinical-profiles?patientId=" + encodeURIComponent(patientId)
      : null,
  );
  const draftProfiles = useResource<Row[]>(
    clinicalRead
      ? "/staff/records?patientId=" +
          encodeURIComponent(patientId) +
          "&kind=longitudinal_history&status=draft&limit=1"
      : null,
  );
  const vaccines = useResource<Row[]>(
    clinicalRead
      ? "/staff/records?patientId=" +
          encodeURIComponent(patientId) +
          "&kind=" +
          vaccinationKinds.join(",") +
          "&status=signed&limit=200"
      : null,
  );
  const today = useReceptionToday();
  const [order, setOrder] = useState<Row | null>(null),
    [history, setHistory] = useState(false);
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
  const allVaccines = vaccinationEntries(vaccines.data || [], today);
  const preview = vaccinationPreview(vaccines.data || [], today);
  const visibleTests = (tests.data || []).filter(
    (test) => test.status !== "cancelled",
  );
  const date = (value: string) => {
    const parsed = new Date(value.length === 10 ? value + "T12:00:00Z" : value);
    return Number.isFinite(parsed.getTime())
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "short",
          timeZone: "Africa/Cairo",
        }).format(parsed)
      : "—";
  };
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
  const vaccineStatus = (entry: (typeof preview)[number]) =>
    entry.recommendation
      ? entry.days === null
        ? entry.body.timeframe ||
          (ar ? "توصية مسجلة" : "Recorded recommendation")
        : entry.days < 0
          ? ar
            ? `موعد سابق منذ ${-entry.days} أيام`
            : `Recommended ${-entry.days} days ago`
          : entry.days === 0
            ? ar
              ? "موعد اليوم"
              : "Due today"
            : ar
              ? `خلال ${entry.days} أيام`
              : `In ${entry.days} days`
      : ar
        ? "موثقة"
        : "Documented";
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
          draftProfiles={draftProfiles}
          canRead={clinicalRead}
        />
        <ClinicalChronicConditions
          profile={profile}
          draftProfiles={draftProfiles}
          canRead={clinicalRead}
        />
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
      <div className="clinical-overview-history-grid">
        <section className="clinical-overview-tests">
          <header>
            <h3>
              <FlaskConical size={18} />
              {ar ? "الفحوصات السابقة" : "Previous tests"}
            </h3>
            <button
              type="button"
              className="clinical-overview-link"
              onClick={onOpenTests}
            >
              {ar ? "كل الفحوصات" : "All tests"}
            </button>
          </header>
          <State resource={{ ...tests, hasMore: false }}>
            {visibleTests.slice(0, 2).map((test) => (
              <div className="clinical-overview-test" key={test.id}>
                <strong title={test.name}>{test.name}</strong>
                <ReceptionPill
                  Icon={
                    test.result ||
                    ["resulted", "reviewed"].includes(test.status)
                      ? FileText
                      : Clock3
                  }
                >
                  {test.status === "reviewed"
                    ? ar
                      ? "راجَعها الطبيب"
                      : "Reviewed"
                    : test.result || test.status === "resulted"
                      ? ar
                        ? "نتيجة مسجلة؛ لم تُراجع"
                        : "Captured; not reviewed"
                      : ar
                        ? "بانتظار النتيجة"
                        : "Awaiting result"}
                </ReceptionPill>
                {(test.result ||
                  ["resulted", "reviewed"].includes(test.status) ||
                  capture) && (
                  <button
                    type="button"
                    aria-label={`${test.result || ["resulted", "reviewed"].includes(test.status) ? (ar ? "عرض النتيجة" : "View result") : ar ? "إدخال النتيجة" : "Enter result"} ${test.name}`}
                    onClick={() => setOrder({ ...test })}
                  >
                    {test.result ||
                    ["resulted", "reviewed"].includes(test.status) ? (
                      <Eye size={15} />
                    ) : (
                      <Pencil size={15} />
                    )}
                    {test.result ||
                    ["resulted", "reviewed"].includes(test.status)
                      ? ar
                        ? "عرض النتيجة"
                        : "View result"
                      : ar
                        ? "إدخال النتيجة"
                        : "Enter result"}
                  </button>
                )}
              </div>
            ))}
          </State>
        </section>
        <section className="clinical-overview-vaccines">
          <header>
            <h3>
              <Syringe size={18} />
              {ar ? "التطعيمات" : "Vaccinations"}
            </h3>
            {clinicalRead && (
              <button
                type="button"
                className="clinical-overview-link"
                onClick={() => setHistory(true)}
              >
                {ar ? "السجل الكامل" : "Full history"}
              </button>
            )}
          </header>
          {!clinicalRead ? (
            <p className="clinical-overview-empty">
              {ar
                ? "عرض السجل غير متاح لهذا الحساب"
                : "Clinical history is not available to this account"}
            </p>
          ) : (
            <State resource={{ ...vaccines, hasMore: false }}>
              {preview.map((entry) => (
                <div
                  className="clinical-overview-vaccine"
                  key={entry.record.id}
                >
                  <strong title={entry.name}>
                    {entry.name || (ar ? "تطعيم مسجل" : "Recorded vaccine")}
                  </strong>
                  <ReceptionPill Icon={CalendarDays}>
                    {entry.date
                      ? date(entry.date)
                      : entry.body.timeframe || "—"}
                  </ReceptionPill>
                  <ReceptionPill
                    Icon={entry.recommendation ? Clock3 : Check}
                    tone="neutral"
                  >
                    {vaccineStatus(entry)}
                  </ReceptionPill>
                </div>
              ))}
            </State>
          )}
        </section>
      </div>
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
      {history && (
        <Modal
          title={
            ar
              ? "سجل التطعيمات وتوصيات الطبيب"
              : "Vaccination history and physician recommendations"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setHistory(false)}
        >
          <State resource={{ ...vaccines, hasMore: false }}>
            {allVaccines.map((entry) => (
              <article className="clinical-history-entry" key={entry.record.id}>
                <h3>
                  {entry.name || (ar ? "تطعيم مسجل" : "Recorded vaccine")}
                </h3>
                <p>
                  {entry.date && date(entry.date)} · {vaccineStatus(entry)}
                </p>
                <PatientRecordBody record={entry.record} />
              </article>
            ))}
            <More resource={vaccines} />
          </State>
        </Modal>
      )}
    </section>
  );
}
