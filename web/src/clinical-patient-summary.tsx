import { useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  Clock3,
  DoorOpen,
  Eye,
  FileText,
  FlaskConical,
  Folder,
  Pencil,
  Ruler,
  Scale,
  ShieldAlert,
  Stethoscope,
  Syringe,
  Thermometer,
  UserRound,
} from "lucide-react";
import { parse, type Row } from "./api";
import { displayLocale } from "./i18n";
import { receptionAge, requestBookingDay } from "./reception-model";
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
import Modal from "./modal";

export function ClinicalPatientSummary({
  patient,
  patientId,
  patientName,
  visit,
  visitId,
  tests,
  onOpenTests,
}: {
  patient?: Row;
  patientId: string;
  patientName: string;
  visit?: Row;
  visitId: string;
  tests: ReturnType<typeof useResource<Row[]>>;
  onOpenTests: () => void;
}) {
  const { lang, t, actor } = useApp(),
    ar = lang === "ar";
  const clinicalRead = hasPermission(actor, "clinical.read");
  const intakeRead = clinicalRead || hasPermission(actor, "visits.intake");
  const capture =
    hasPermission(actor, "clinical.write") ||
    hasPermission(actor, "results.capture");
  const profile = useResource<Row>(
    clinicalRead
      ? "/staff/clinical-profiles?patientId=" + encodeURIComponent(patientId)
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
    [allergiesOpen, setAllergiesOpen] = useState(false),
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
    return `${labels[key]?.[ar ? 0 : 1] || t(key)}: ${typeof value === "object" && value !== null ? `${value.value ?? "—"} ${value.unit || ""}` : String(value ?? "—")}`;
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
      aria-label={ar ? "ملخص المريض والزيارة" : "Patient and visit summary"}
    >
      <header className="clinical-overview-identity">
        <span className="clinical-overview-avatar">
          <UserRound size={30} />
        </span>
        <div>
          <h2>{patient?.name || patientName}</h2>
          <div className="clinical-overview-badges">
            <ReceptionPill Icon={Folder}>
              {ar ? "ملف" : "Record"}{" "}
              {patient?.patientNumber || visit?.patientNumber || "—"}
            </ReceptionPill>
            {(patient?.dob || visit?.patientDob) && (
              <ReceptionPill Icon={UserRound}>
                {receptionAge(
                  patient?.dob || visit?.patientDob,
                  visit?.arrivedAt ? requestBookingDay(visit.arrivedAt) : today,
                  lang,
                )}
              </ReceptionPill>
            )}
            {visit?.arrivedAt && (
              <ReceptionPill Icon={CalendarDays}>
                {date(visit.arrivedAt)}
              </ReceptionPill>
            )}
            <ReceptionPill Icon={DoorOpen}>
              {visit
                ? t(visit.status)
                : visitId
                  ? ar
                    ? "الزيارة المحددة"
                    : "Selected visit"
                  : ar
                    ? "سجل بدون زيارة"
                    : "Record without visit"}
            </ReceptionPill>
            {visit?.priority === "urgent" && (
              <ReceptionPill Icon={AlertTriangle} tone="danger">
                {ar ? "عاجل" : "Urgent"}
              </ReceptionPill>
            )}
            <ReceptionPill Icon={visit?.clinicalFinalizedAt ? Check : Pencil}>
              {visit?.clinicalFinalizedAt
                ? ar
                  ? "موقّعة"
                  : "Signed"
                : ar
                  ? "مسودة"
                  : "Draft"}
            </ReceptionPill>
          </div>
        </div>
      </header>
      <section
        className="clinical-allergies"
        data-recorded={allergyRecorded}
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
          <State resource={profile}>
            {allergyRecorded ? (
              <>
                <div className="clinical-overview-badges">
                  {allergies.slice(0, 2).map((allergy: Row, i: number) => (
                    <ReceptionPill key={i} tone="neutral">
                      {allergy.name}
                      {allergy.reaction ? ` · ${allergy.reaction}` : ""}
                    </ReceptionPill>
                  ))}
                  <ReceptionPill Icon={CalendarDays}>
                    {ar ? "من سجل سابق" : "Previous signed record"}
                  </ReceptionPill>
                </div>
                <button
                  type="button"
                  className="clinical-overview-link"
                  onClick={() => setAllergiesOpen(true)}
                >
                  {ar ? "التفاصيل" : "Details"}
                </button>
              </>
            ) : (
              <span>
                {assessment.allergyAssessment === "none"
                  ? ar
                    ? "لا توجد حساسية حسب التقييم المسجل"
                    : "No allergies in the recorded assessment"
                  : ar
                    ? "الحساسية غير معلومة؛ لم يُسجل تقييم موقع"
                    : "Allergy status unknown; no signed assessment"}
              </span>
            )}
          </State>
        )}
      </section>
      <section
        className="clinical-complaint"
        aria-label={ar ? "الشكوى والقياسات" : "Complaint and measurements"}
      >
        <div>
          <h3>
            <Stethoscope size={18} />
            {ar ? "الشكوى والقياسات" : "Complaint and measurements"}
          </h3>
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
        </div>
        <div className="clinical-overview-badges">
          {observations.slice(0, 4).map(([key, value]) => (
            <ReceptionPill
              key={key}
              Icon={
                key === "temperature"
                  ? Thermometer
                  : key === "height"
                    ? Ruler
                    : key === "weight"
                      ? Scale
                      : Stethoscope
              }
            >
              {measurement(key, value)}
            </ReceptionPill>
          ))}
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
          onClose={() => setAllergiesOpen(false)}
        >
          {allergies.map((allergy: Row, i: number) => (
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
            {observations.map(([key, value]) => (
              <ReceptionPill key={key}>{measurement(key, value)}</ReceptionPill>
            ))}
          </div>
        </Modal>
      )}
    </section>
  );
}
