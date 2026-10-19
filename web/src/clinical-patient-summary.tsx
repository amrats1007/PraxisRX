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
  ShieldAlert,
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
import { ClinicalChronicConditions } from "./clinical-chronic-conditions";
import { ClinicalEncounterSummary } from "./clinical-encounter-summary";
import Modal from "./modal";
import {
  formattedMeasurementValue,
  measurementLabel,
  measurementLinkedDetails,
} from "./intake-measurements";

export function ClinicalPatientSummary({
  patientId,
  visit,
  tests,
  onOpenTests,
}: {
  patientId: string;
  visit?: Row;
  tests: ReturnType<typeof useResource<Row[]>>;
  onOpenTests: () => void;
}) {
  const { lang, t, actor } = useApp(),
    ar = lang === "ar";
  const clinicalRead = hasPermission(actor, "clinical.read");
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
    [history, setHistory] = useState(false),
    [allergiesOpen, setAllergiesOpen] = useState<"signed" | "draft" | null>(
      null,
    ),
    [measurementsOpen, setMeasurementsOpen] = useState(false);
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
  const parsedProfile = parse(profile.data?.body);
  const assessment = parsedProfile?.profile || parsedProfile || {};
  const allergies = Array.isArray(assessment.allergies)
    ? assessment.allergies
    : [];
  const allergyRecorded =
    assessment.allergyAssessment === "recorded" && allergies.length > 0;
  const draftProfile = draftProfiles.data?.find(
    (record) =>
      record.kind === "longitudinal_history" && record.status === "draft",
  );
  const parsedDraft = parse(draftProfile?.body);
  const draftAssessment = parsedDraft?.profile || parsedDraft || {};
  const draftAllergies = Array.isArray(draftAssessment.allergies)
    ? draftAssessment.allergies
    : [];
  const draftAllergyRecorded =
    draftAssessment.allergyAssessment === "recorded" &&
    draftAllergies.length > 0;
  const openedAllergies =
    allergiesOpen === "draft" ? draftAllergies : allergies;
  const renderAssessment = (current: Row, unsigned: boolean) => {
    const entries: Row[] = Array.isArray(current.allergies)
      ? current.allergies
      : [];
    const recorded =
      current.allergyAssessment === "recorded" && entries.length > 0;
    return (
      <div className="clinical-allergy-assessment">
        {recorded ? (
          <>
            <div className="clinical-allergy-entries">
              {entries.slice(0, 2).map((allergy, i) => (
                <dl className="clinical-allergy-entry" key={i}>
                  <div>
                    <dt>{ar ? "المسبب" : "Trigger"}</dt>
                    <dd>
                      <strong>{allergy.name || "—"}</strong>
                    </dd>
                  </div>
                  <div>
                    <dt>{ar ? "التفاعل" : "Reaction"}</dt>
                    <dd>{allergy.reaction || "—"}</dd>
                  </div>
                  <div>
                    <dt>{ar ? "الشدة" : "Severity"}</dt>
                    <dd>{allergy.severity ? t(allergy.severity) : "—"}</dd>
                  </div>
                </dl>
              ))}
            </div>
            <button
              type="button"
              className="clinical-overview-link"
              onClick={() => setAllergiesOpen(unsigned ? "draft" : "signed")}
            >
              {ar ? "التفاصيل" : "Details"}
            </button>
          </>
        ) : (
          <span>
            {current.allergyAssessment === "none"
              ? ar
                ? "لا توجد حساسية حسب التقييم المسجل"
                : "No allergies in the recorded assessment"
              : unsigned
                ? ar
                  ? "لم يُحدد تقييم الحساسية في المسودة"
                  : "Allergy assessment not specified in the draft"
                : ar
                  ? "الحساسية غير معلومة؛ لم يُسجل تقييم موقع"
                  : "Allergy status unknown; no signed assessment"}
          </span>
        )}
      </div>
    );
  };
  const observations = Object.entries(parse(visit?.observations) || {});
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
    const definition = list(intakeDefinitions.data?.fields).find(
      (field) => field.key === key,
    ) || {
      key,
      nameAr: labels[key]?.[0] || t(key),
      nameEn: labels[key]?.[1] || t(key),
    };
    const linked = measurementLinkedDetails(definition, observation, lang);
    const valueText =
      `${formattedMeasurementValue(definition, observation.value, lang)} ${observation.unit || ""}`.trim();
    return {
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
  return (
    <section
      className="clinical-patient-summary"
      tabIndex={0}
      aria-label={ar ? "ملخص المريض والزيارة" : "Patient and visit summary"}
    >
      <div className="clinical-history-summary-row">
        <section
          className="clinical-allergies"
          data-recorded={allergyRecorded || draftAllergyRecorded}
          aria-label={ar ? "الحساسية المسجلة" : "Recorded allergies"}
        >
          <strong>
            <ShieldAlert size={18} />
            {ar ? "الحساسية" : "Allergies"}
          </strong>
          {!clinicalRead ? (
            <span>
              {ar
                ? "عرض السجل غير متاح لهذا الحساب"
                : "Clinical history is not available to this account"}
            </span>
          ) : (
            <div className="clinical-allergy-assessments">
              <State resource={profile}>
                {(profile.data || !draftProfile) &&
                  renderAssessment(assessment, false)}
              </State>
              <State resource={draftProfiles}>
                {draftProfile && renderAssessment(draftAssessment, true)}
              </State>
            </div>
          )}
        </section>
        <ClinicalChronicConditions
          profile={profile}
          draftProfiles={draftProfiles}
          canRead={clinicalRead}
        />
      </div>
      <ClinicalEncounterSummary patientId={patientId} visitId={visit?.id} />
      <div
        className="clinical-history-summary-row clinical-intake-summary-row"
        aria-label={ar ? "الشكوى والقياسات" : "Complaint and measurements"}
      >
        <section className="clinical-complaint clinical-intake-summary-card">
          <strong className="clinical-complaint-label">
            <FileText size={16} aria-hidden="true" />
            {ar ? "الشكوى الرئيسية:" : "Chief complaint:"}
          </strong>
          <p>
            {!intakeRead
              ? ar
                ? "بيانات الشكوى غير متاحة لهذا الحساب"
                : "Complaint details are not available to this account"
              : visit?.chiefComplaint ||
                (ar
                  ? "لم تسجل شكوى لهذه الزيارة"
                  : "No complaint recorded for this visit")}
          </p>
        </section>
        <section className="clinical-measurements clinical-intake-summary-card">
          <strong className="clinical-complaint-label">
            <Ruler size={16} aria-hidden="true" />
            {ar ? "القياسات:" : "Measurements:"}
          </strong>
          <div className="clinical-overview-badges">
            {observations.slice(0, 4).map(([key, value]) => {
              const badge = measurement(key, value);
              return (
                <ReceptionPill key={key} Icon={badge.Icon} title={badge.title}>
                  {badge.text}
                </ReceptionPill>
              );
            })}
            {observations.length > 4 && (
              <button
                type="button"
                className="clinical-overview-link"
                onClick={() => setMeasurementsOpen(true)}
              >
                {ar
                  ? `كل القياسات (${observations.length})`
                  : `All measurements (${observations.length})`}
              </button>
            )}
            {!observations.length && (
              <span className="muted">
                {!intakeRead
                  ? ar
                    ? "القياسات غير متاحة لهذا الحساب"
                    : "Measurements are not available to this account"
                  : ar
                    ? "لا توجد قياسات مسجلة"
                    : "No recorded measurements"}
              </span>
            )}
          </div>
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
            {!visibleTests.length && (
              <p className="clinical-overview-empty">
                {ar ? "لا توجد فحوصات مسجلة" : "No recorded test orders"}
              </p>
            )}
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
              {!preview.length && (
                <p className="clinical-overview-empty">
                  {ar
                    ? "لا توجد جرعات أو توصيات موقعة مسجلة"
                    : "No signed doses or recommendations recorded"}
                </p>
              )}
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
            {!allVaccines.length && (
              <p>
                {ar
                  ? "لا توجد جرعات أو توصيات موقعة مسجلة"
                  : "No signed doses or recommendations recorded"}
              </p>
            )}
            <More resource={vaccines} />
          </State>
        </Modal>
      )}
      {allergiesOpen && (
        <Modal
          title={
            ar
              ? "الحساسية المسجلة ومسبباتها"
              : "Recorded allergies and triggers"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setAllergiesOpen(null)}
        >
          <p className="muted">
            {allergiesOpen === "draft"
              ? ar
                ? "مسودة غير موقعة"
                : "Unsigned draft"
              : ar
                ? "تقييم موقع"
                : "Signed assessment"}
          </p>
          {openedAllergies.map((allergy: Row, i: number) => (
            <article className="clinical-history-entry" key={i}>
              <h3>{allergy.name}</h3>
              <p>
                {ar ? "التفاعل" : "Reaction"}: {allergy.reaction || "—"}
              </p>
              <p>
                {ar ? "الشدة" : "Severity"}:{" "}
                {allergy.severity ? t(allergy.severity) : "—"}
              </p>
            </article>
          ))}
        </Modal>
      )}
      {measurementsOpen && (
        <Modal
          title={
            ar
              ? "القياسات المسجلة عند الحضور"
              : "Measurements recorded at arrival"
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setMeasurementsOpen(false)}
        >
          <div className="clinical-overview-badges">
            {observations.map(([key, value]) => {
              const badge = measurement(key, value);
              return (
                <ReceptionPill key={key} Icon={badge.Icon} title={badge.title}>
                  {badge.text}
                </ReceptionPill>
              );
            })}
          </div>
        </Modal>
      )}
    </section>
  );
}
