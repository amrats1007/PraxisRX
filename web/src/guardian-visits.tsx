import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Clock3,
  DoorOpen,
  ExternalLink,
  FlaskConical,
  Hash,
  LogIn,
  LogOut,
  Pill,
  Syringe,
  type LucideIcon,
} from "lucide-react";
import { children, type Row } from "./api";
import { customTabRecordTitle } from "./clinical-tabs-model";
import { ExternalResultCard } from "./external-result-form";
import { guardianFeatureAccess } from "./guardian-permissions";
import { investigationCategoryLabel } from "./investigation-categories";
import {
  GuardianPatientSummary,
  GuardianSelectionEmpty,
} from "./guardian-patient-context";
import { fileDate, fileTime } from "./patient-file-date";
import { PatientName } from "./patient-name";
import { PatientRecordBody } from "./patient-record-card";
import { PatientVisitDetails } from "./patient-visit-details";
import { visitTypeName } from "./patient-visit-type-name";
import { ReceptionPagination } from "./reception-pagination";
import { Badge, Card, State, useApp, useResource } from "./ui";
import { visitDateValue } from "./visit-date";
import "./guardian-visits.css";

type Lang = "ar" | "en";

/** How the visit went, in the words a guardian expects. */
export function guardianVisitStatus(visit: Row, lang: Lang) {
  const labels: Record<string, [string, string]> = {
    cancelled: ["ملغاة", "Cancelled"],
    completed: ["تم الكشف", "Seen by the Doctor"],
    in_room: ["مع الطبيب الآن", "With the Doctor Now"],
    waiting: ["في الانتظار", "Waiting"],
    closed: ["انتهت دون كشف", "Closed Without Consultation"],
  };
  const key =
    visit.status === "cancelled" || visit.cancelledAt
      ? "cancelled"
      : visit.clinicalFinalizedAt ||
          visit.status === "post_consultation" ||
          // A day that closed while the patient was in the room still had
          // the consultation; the doctor just never pressed finish.
          (visit.status === "in_room" && visit.lifecycle === "closed")
        ? "completed"
        : visit.status === "in_room"
          ? "in_room"
          : visit.lifecycle === "closed"
            ? "closed"
            : "waiting";
  return { key, label: labels[key][lang === "ar" ? 0 : 1] };
}

function recordKindLabel(
  kind: string,
  t: (key: string) => string,
  ar: boolean,
) {
  const key = kind === "note" ? "clinicalNote" : kind;
  const label = t(key);
  return label && label !== key ? label : ar ? "سجل طبي" : "Medical Record";
}

function VisitFact({
  icon: Icon,
  label,
  children: value,
  ltr = false,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
  ltr?: boolean;
}) {
  return (
    <div>
      <dt>
        <Icon size={14} aria-hidden="true" />
        {label}
      </dt>
      <dd>
        <bdi dir={ltr ? "ltr" : "auto"}>{value || "—"}</bdi>
      </dd>
    </div>
  );
}

export function GuardianVisits({ clinic }: { clinic: Row }) {
  const { lang, workflowContext, updateWorkflowContext } = useApp(),
    ar = lang === "ar";
  const patientId = workflowContext?.patientId || "";
  const [visitId, setVisitId] = useState<string>(
    workflowContext?.visitId || "",
  );
  useEffect(
    () => setVisitId(workflowContext?.visitId || ""),
    [workflowContext?.visitId],
  );
  const patients = useResource<Row>("/guardian/children?limit=25");
  const linked = children(patients.data);
  const patient = linked.find((item) => item.id === patientId);
  // Verify the current link even when a context patient is on a later page.
  useEffect(() => {
    if (
      patientId &&
      !patient &&
      patients.hasMore &&
      !patients.fetching &&
      !patients.error
    )
      patients.loadMore();
  }, [patientId, patient, patients.hasMore, patients.fetching, patients.error]);
  const choose = (id: string) => {
    setVisitId("");
    updateWorkflowContext?.({
      patientId: id,
      patientName: linked.find((item) => item.id === id)?.name,
      visitId: "",
    });
  };
  const openVisit = (visit: Row | null) => {
    setVisitId(visit?.id || "");
    updateWorkflowContext?.({
      patientId: activeId,
      patientName:
        workflowContext?.patientName ||
        linked.find((item) => item.id === activeId)?.name,
      visitId: visit?.id || "",
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const ready = !patientId || !!patient;
  // There is no "all patients" view: without a chosen patient, the first
  // linked one is shown.
  const activeId = patientId || linked[0]?.id || "";
  return (
    <div className="guardian-visits">
      <State
        resource={patients}
        moreLabel={ar ? "تحميل مرضى إضافيين" : "Load More Patients"}
      >
        {linked.length === 0 && !patients.loading ? (
          <GuardianSelectionEmpty />
        ) : !ready ? (
          <p className="callout" role="status">
            {patients.hasMore || patients.fetching
              ? ar
                ? "جارٍ التحقق من ارتباط المريض…"
                : "Checking the patient's current link…"
              : ar
                ? "المريض المختار غير متاح ضمن الروابط الحالية."
                : "The selected patient is unavailable in your current links."}
            {!patients.hasMore && !patients.fetching && (
              <button type="button" onClick={() => choose("")}>
                {ar ? "العودة إلى المرضى المرتبطين" : "Back to Linked Patients"}
              </button>
            )}
          </p>
        ) : visitId ? (
          <GuardianVisitDetails
            key={visitId}
            visitId={visitId}
            patientId={patientId}
            clinic={clinic}
            onBack={() => openVisit(null)}
          />
        ) : (
          <>
            {linked.length > 1 && (
              <div
                className="guardian-visit-filter"
                role="group"
                aria-label={ar ? "عرض زيارات" : "Show Visits For"}
              >
                {linked.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={item.id === activeId}
                    onClick={() => choose(item.id)}
                  >
                    <PatientName>{item.name}</PatientName>
                  </button>
                ))}
              </div>
            )}
            {patient && linked.length === 1 && (
              <GuardianPatientSummary patient={patient} />
            )}
            <GuardianVisitList
              key={activeId}
              patientId={activeId}
              clinic={clinic}
              onOpen={openVisit}
            />
          </>
        )}
      </State>
    </div>
  );
}

function GuardianVisitList({
  patientId,
  clinic,
  onOpen,
}: {
  patientId: string;
  clinic: Row;
  onOpen: (visit: Row) => void;
}) {
  const { lang, online } = useApp(),
    ar = lang === "ar";
  const visits = useResource<Row[]>(
    patientId
      ? "/guardian/visits?limit=10&patientId=" + encodeURIComponent(patientId)
      : null,
    "page",
  );
  const items = visits.data || [];
  return (
    <State resource={{ ...visits, paginationMode: undefined, hasMore: false }}>
      {visits.data && items.length === 0 && (
        <div className="guardian-selection-empty" data-empty-state="true">
          <span className="guardian-empty-icon">
            <ClipboardList size={30} aria-hidden="true" />
          </span>
          <h2>{ar ? "لا توجد زيارات بعد" : "No Visits Yet"}</h2>
          <p>
            {ar
              ? "ستظهر هنا زيارات العيادة وتفاصيلها بعد تسجيل الحضور."
              : "Clinic visits and their details appear here once attendance is registered."}
          </p>
        </div>
      )}
      {(items.length > 0 || visits.hasPrevious) && (
        <Card className="guardian-visit-history">
          <div className="guardian-visit-list">
            {items.map((visit, index) => {
              const date = fileDate(visitDateValue(visit), lang);
              return (
                <Fragment key={visit.id}>
                  {index > 0 && <hr className="guardian-visit-separator" />}
                  <article className="guardian-visit-card">
                    <PatientVisitDetails
                      visit={visit}
                      clinic={clinic}
                      guardian
                      showMeasurements={false}
                    />
                    <button
                      type="button"
                      onClick={() => onOpen(visit)}
                      aria-label={`${ar ? "تفاصيل زيارة" : "Visit Details"} ${date}`}
                    >
                      <ExternalLink size={16} aria-hidden="true" />
                      {ar ? "تفاصيل الزيارة" : "Visit Details"}
                    </button>
                  </article>
                </Fragment>
              );
            })}
          </div>
          <ReceptionPagination
            page={visits.page}
            hasMore={visits.hasMore}
            loading={visits.fetching || !online}
            onPrevious={visits.previousPage}
            onNext={visits.loadMore}
          />
        </Card>
      )}
    </State>
  );
}

function visitPriority(visit: Row, ar: boolean) {
  return visit.priority === "urgent"
    ? ar
      ? "عاجلة"
      : "Urgent"
    : ar
      ? "عادية"
      : "Normal";
}

function GuardianVisitDetails({
  visitId,
  patientId,
  clinic,
  onBack,
}: {
  visitId: string;
  patientId: string;
  clinic: Row;
  onBack: () => void;
}) {
  const { lang, actor } = useApp(),
    ar = lang === "ar";
  const visitResource = useResource<Row[]>(
    "/guardian/visits?id=" +
      encodeURIComponent(visitId) +
      (patientId ? "&patientId=" + encodeURIComponent(patientId) : ""),
  );
  const visit = (visitResource.data || [])[0];
  const owner = visit?.patientId || "";
  const scope = owner
    ? "?patientId=" +
      encodeURIComponent(owner) +
      "&visitId=" +
      encodeURIComponent(visitId) +
      "&limit=50"
    : "";
  const mayReadRecords = guardianFeatureAccess(actor, "guardian-records");
  // Every record of the visit is needed to sort it into its section.
  const records = useResource<Row[]>(
    owner && mayReadRecords ? "/guardian/records" + scope : null,
    "all",
  );
  const requested = useResource<Row[]>(
    owner && mayReadRecords
      ? "/guardian/test-orders" + scope + "&requested=1"
      : null,
    "all",
  );
  const requestedTests = (requested.data || []).filter(
    (test) => test.status === "ordered" || test.status === "resulted",
  );
  const grouped = groupVisitRecords(records.data || []);
  const back = (
    <button type="button" className="guardian-visit-back" onClick={onBack}>
      {ar ? (
        <ArrowRight size={16} aria-hidden="true" />
      ) : (
        <ArrowLeft size={16} aria-hidden="true" />
      )}
      {ar ? "كل الزيارات" : "All Visits"}
    </button>
  );
  return (
    <div className="guardian-visit-details">
      {back}
      <State resource={visitResource}>
        {!visit ? (
          <p className="callout" role="status">
            {ar
              ? "هذه الزيارة غير متاحة ضمن روابط حسابك الحالية."
              : "This visit is unavailable in your account's current links."}
          </p>
        ) : (
          <VisitSummary visit={visit} clinic={clinic} />
        )}
      </State>
      {visit && mayReadRecords && (
        <>
          <VisitRecordSection
            icon={Syringe}
            title={ar ? "التطعيمات" : "Vaccinations"}
            empty={
              ar
                ? "لا توجد تطعيمات مسجلة في هذه الزيارة."
                : "No vaccinations were recorded in this visit."
            }
            resource={records}
            records={grouped.vaccinations}
          />
          <VisitRecordSection
            icon={Pill}
            title={ar ? "الروشتة" : "Prescription"}
            empty={
              ar
                ? "لا توجد روشتة مسجلة في هذه الزيارة."
                : "No prescription was recorded in this visit."
            }
            resource={records}
            records={grouped.prescriptions}
          />
          <Card
            className="guardian-visit-section"
            title={
              <span className="guardian-visit-section-title">
                <FlaskConical size={18} aria-hidden="true" />
                {ar ? "الفحوصات المطلوبة" : "Requested Tests"}
              </span>
            }
          >
            <State resource={requested}>
              {requestedTests.length ? (
                <ul className="guardian-visit-requested">
                  {requestedTests.map((test) => (
                    <li key={test.id}>
                      <div>
                        <h3>
                          <bdi dir="auto">{test.name || "—"}</bdi>
                        </h3>
                        <p className="muted">
                          {investigationCategoryLabel(
                            String(test.category || "").trim() || "other",
                            ar,
                          )}
                          {test.instructions ? " · " + test.instructions : ""}
                        </p>
                      </div>
                      <Badge
                        status={
                          test.status === "resulted" ? "completed" : "pending"
                        }
                      >
                        {test.status === "resulted"
                          ? ar
                            ? "ظهرت النتيجة"
                            : "Result Ready"
                          : ar
                            ? "في انتظار النتيجة"
                            : "Awaiting Result"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty" data-empty-state="true">
                  {ar
                    ? "لا توجد فحوصات مطلوبة في هذه الزيارة."
                    : "No tests were requested in this visit."}
                </p>
              )}
            </State>
          </Card>
          <VisitRecordSection
            icon={CalendarCheck}
            title={ar ? "المتابعة" : "Follow-up"}
            empty={
              ar
                ? "لا توجد متابعة مسجلة في هذه الزيارة."
                : "No follow-up was recorded in this visit."
            }
            resource={records}
            records={grouped.followups}
          />
        </>
      )}
    </div>
  );
}

const VACCINATION_KINDS = new Set([
  "vaccination",
  "vaccination_administration",
  "vaccination_recommendation",
  "vaccination_history",
]);

/** Split a visit's records into the sections a guardian looks for. */
export function groupVisitRecords(records: Row[]) {
  const out = {
    vaccinations: [] as Row[],
    prescriptions: [] as Row[],
    followups: [] as Row[],
  };
  for (const record of records) {
    // Test results are shown with their test, not as loose records.
    if (record.kind === "test_result" || record.kind === "test_order") continue;
    if (VACCINATION_KINDS.has(record.kind)) out.vaccinations.push(record);
    else if (record.kind === "prescription") out.prescriptions.push(record);
    else if (record.kind === "followup") out.followups.push(record);
  }
  return out;
}

function VisitRecordSection({
  icon: Icon,
  title,
  empty,
  resource,
  records,
}: {
  icon: LucideIcon;
  title: string;
  empty: string;
  resource: Parameters<typeof State>[0]["resource"];
  records: Row[];
}) {
  return (
    <Card
      className="guardian-visit-section"
      title={
        <span className="guardian-visit-section-title">
          <Icon size={18} aria-hidden="true" />
          {title}
        </span>
      }
    >
      <State resource={resource}>
        {records.length ? (
          <div className="guardian-visit-records">
            {records.map((record) => (
              <VisitRecord key={record.id} record={record} />
            ))}
          </div>
        ) : (
          <p className="empty" data-empty-state="true">
            {empty}
          </p>
        )}
      </State>
    </Card>
  );
}

function VisitSummary({ visit, clinic }: { visit: Row; clinic: Row }) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const status = guardianVisitStatus(visit, lang);
  const at = (value: unknown) => (value ? fileTime(String(value), lang) : "");
  return (
    <section
      className="guardian-visit-summary"
      data-status={status.key}
      aria-label={ar ? "ملخص الزيارة" : "Visit Summary"}
    >
      <header>
        <div>
          <span className="guardian-visit-date">
            <CalendarDays size={18} aria-hidden="true" />
            <bdi dir="ltr">{fileDate(visitDateValue(visit), lang)}</bdi>
          </span>
          <h2>{visitTypeName(visit, clinic, ar)}</h2>
          <p className="guardian-visit-patient">
            <PatientName>{visit.patientName}</PatientName>
          </p>
        </div>
        <Badge status={status.key}>{status.label}</Badge>
      </header>
      <dl>
        <VisitFact icon={ClipboardList} label={ar ? "الأولوية" : "Priority"}>
          {visitPriority(visit, ar)}
        </VisitFact>
        {visit.bookingOrder != null && visit.bookingOrder !== "" && (
          <VisitFact
            icon={Hash}
            label={ar ? "رقم الحجز" : "Booking Number"}
            ltr
          >
            {String(visit.bookingOrder)}
          </VisitFact>
        )}
        <VisitFact icon={LogIn} label={ar ? "وقت الوصول" : "Arrival Time"} ltr>
          {at(visit.arrivedAt)}
        </VisitFact>
        {visit.consultationStartedAt && (
          <VisitFact
            icon={DoorOpen}
            label={ar ? "دخول غرفة الكشف" : "Entered the Consultation Room"}
            ltr
          >
            {at(visit.consultationStartedAt)}
          </VisitFact>
        )}
        {visit.consultationEndedAt && (
          <VisitFact
            icon={LogOut}
            label={ar ? "انتهاء الكشف" : "Consultation Ended"}
            ltr
          >
            {at(visit.consultationEndedAt)}
          </VisitFact>
        )}
        {visit.cancelledAt && (
          <VisitFact
            icon={Clock3}
            label={ar ? "تاريخ الإلغاء" : "Cancelled On"}
            ltr
          >
            {fileDate(String(visit.cancelledAt), lang)}
          </VisitFact>
        )}
      </dl>
    </section>
  );
}

function VisitRecord({ record }: { record: Row }) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  if (record.kind === "external_test_result") {
    let body: Row = {};
    try {
      body =
        typeof record.body === "string" ? JSON.parse(record.body) : record.body;
    } catch {
      body = {};
    }
    return body?.externalResultId ? (
      <ExternalResultCard id={body.externalResultId} guardian />
    ) : null;
  }
  return (
    <article className="guardian-visit-record">
      <h3>
        {customTabRecordTitle(record, ar) ||
          recordKindLabel(record.kind, t, ar)}
      </h3>
      <PatientRecordBody record={record} legacy hideRequestedTests />
    </article>
  );
}
