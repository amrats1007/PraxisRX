import { PlanDocumentView } from "../treatment-plans/plan-document-editor";
import { useDeviceClass } from "../shared/device-class";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CalendarDays,
  CircleCheck,
  ClipboardList,
  ExternalLink,
  FilePenLine,
  FlaskConical,
  Pill,
  Stethoscope,
  Syringe,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { children, parse, type Row } from "../shared/api";
import { ClinicalHistoryTestResult } from "../clinical/clinical-history-test-card";
import { GuardianRequestedTest } from "../investigations/guardian-requested-test";
import { guardianFeatureAccess } from "./guardian-permissions";
import {
  GuardianPatientSummary,
  GuardianSelectionEmpty,
} from "./guardian-patient-context";
import { fileDate } from "../patients/patient-file-date";
import { LocalizedDateTime } from "../shared/localized-date-time";
import { PatientName } from "../patients/patient-name";
import { PatientRecordBody } from "../patients/patient-record-card";
import { PatientVisitDetails } from "../patients/patient-visit-details";
import { visitTypeName } from "../patients/patient-visit-type-name";
import { ReceptionPagination } from "../reception/reception-pagination";
import { Card, State, useApp, useResource } from "../shared/ui";
import { visitDateValue } from "../visits/visit-date";
import {
  clinicVaccinationKinds,
  isClinicVaccination,
} from "../vaccination/vaccination-model";
import { VaccinationRecordDetails } from "../vaccination/vaccination-record-details";
import "../clinical/clinical-tab-history.css";
import "./guardian-booking-tags.css";
import "../vaccination/vaccination.css";
import "./guardian-visits.css";

function guardianVisitStatus(visit: Row) {
  return visit.status === "cancelled" || visit.cancelledAt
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
}

type VisitListResource = ReturnType<typeof useResource<Row[]>>;

export function GuardianVisits({
  clinic,
  patients,
  visits,
}: {
  clinic: Row;
  patients: ReturnType<typeof useResource<Row>>;
  visits: VisitListResource;
}) {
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
              visits={visits}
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
  visits,
  clinic,
  onOpen,
}: {
  visits: VisitListResource;
  clinic: Row;
  onOpen: (visit: Row) => void;
}) {
  const { lang, online } = useApp(),
    ar = lang === "ar";
  const device = useDeviceClass();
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
                      singleColumnBelow={device === "desktop" ? 480 : 2000}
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
  const { lang, actor, t } = useApp(),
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
  // Load every page of the record kinds displayed in these sections.
  const records = useResource<Row[]>(
    owner && mayReadRecords
      ? "/guardian/records" + scope + "&kind=" + VISIT_RECORD_KINDS.join(",")
      : null,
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
      <div className="guardian-visit-details-header">
        {back}
        <div>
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
        </div>
      </div>
      {visit && mayReadRecords && (
        <>
          <VisitDataSection
            icon={Pill}
            title={ar ? "الروشتة" : "Prescription"}
            empty={
              ar
                ? "لا توجد روشتة مسجلة في هذه الزيارة."
                : "No prescription was recorded in this visit."
            }
            resource={records}
          >
            {grouped.prescriptions.length > 0 && (
              <VisitClinicalRecords records={grouped.prescriptions} />
            )}
          </VisitDataSection>
          <VisitDataSection
            icon={FilePenLine}
            title={ar ? "خطة العلاج" : "Treatment Plan"}
            empty={
              ar
                ? "لا توجد خطة علاج مسجلة في هذه الزيارة."
                : "No treatment plan was recorded in this visit."
            }
            resource={records}
          >
            {grouped.treatmentPlans.length > 0 && (
              <VisitClinicalRecords records={grouped.treatmentPlans} />
            )}
          </VisitDataSection>
          <VisitDataSection
            icon={FlaskConical}
            title={ar ? "الفحوصات المطلوبة" : "Requested Tests"}
            empty={
              ar
                ? "لا توجد فحوصات مطلوبة في هذه الزيارة."
                : "No tests were requested in this visit."
            }
            resource={requested}
          >
            {requestedTests.length > 0 && (
              <div className="clinical-details-content clinical-history-detail-record clinical-history-test-dialog visit-test-groups guardian-requested-tests">
                {requestedTests.map((test) =>
                  test.status === "resulted" ? (
                    <ClinicalHistoryTestResult
                      key={test.id}
                      order={test}
                      patientId={owner}
                    />
                  ) : (
                    <GuardianRequestedTest
                      key={test.id}
                      order={test}
                      onSubmitted={requested.reload}
                    />
                  ),
                )}
              </div>
            )}
          </VisitDataSection>
          <VisitDataSection
            icon={Syringe}
            title={ar ? "التطعيم" : "Vaccinations"}
            empty={
              ar
                ? "لا توجد تطعيمات أُعطيت داخل العيادة في هذه الزيارة."
                : "No vaccinations were administered in the clinic during this visit."
            }
            resource={records}
          >
            {grouped.vaccinations.length > 0 &&
              grouped.vaccinations.map((record) => (
                <article
                  key={record.id}
                  className="clinical-details-content clinical-history-detail-record"
                  data-record-kind={record.kind}
                >
                  {record.kind === "vaccination" && (
                    <header>
                      <strong>{t(record.kind)}</strong>
                    </header>
                  )}
                  <VaccinationRecordDetails record={record} guardian />
                </article>
              ))}
          </VisitDataSection>
          <VisitDataSection
            icon={CalendarCheck}
            title={ar ? "المتابعة" : "Follow-up"}
            empty={
              ar
                ? "لا توجد متابعة مسجلة في هذه الزيارة."
                : "No follow-up was recorded in this visit."
            }
            resource={records}
          >
            {grouped.followups.length > 0 && (
              <VisitClinicalRecords records={grouped.followups} />
            )}
          </VisitDataSection>
        </>
      )}
    </div>
  );
}

const VISIT_RECORD_KINDS = [
  ...clinicVaccinationKinds,
  "prescription",
  "treatment_plan",
  "followup",
];

function groupVisitRecords(records: Row[]) {
  const out = {
    vaccinations: [] as Row[],
    prescriptions: [] as Row[],
    treatmentPlans: [] as Row[],
    followups: [] as Row[],
  };
  for (const record of records) {
    if (isClinicVaccination(record)) out.vaccinations.push(record);
    else if (record.kind === "prescription") out.prescriptions.push(record);
    // Only the plan's current saved version; corrections replace it.
    else if (record.kind === "treatment_plan") {
      if (record.status !== "superseded") out.treatmentPlans.push(record);
    } else if (record.kind === "followup") out.followups.push(record);
  }
  return out;
}

function VisitDataSection({
  icon: Icon,
  title,
  empty,
  resource,
  children,
}: {
  icon: LucideIcon;
  title: string;
  empty: string;
  resource: Parameters<typeof State>[0]["resource"];
  children: ReactNode;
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
        {children ? (
          <div className="guardian-visit-records">{children}</div>
        ) : (
          <p className="empty" data-empty-state="true">
            {empty}
          </p>
        )}
      </State>
    </Card>
  );
}

// Follow-up notes are the clinic's own; guardians see only the type and date.
function withoutFollowupNotes(record: Row): Row {
  const { notes: _notes, ...body } = parse(record.body) || {};
  return { ...record, body };
}

function VisitClinicalRecords({ records }: { records: Row[] }) {
  const { lang, t } = useApp();
  return records.map((record) => (
    <article
      key={record.id}
      className={`clinical-details-content clinical-history-detail-record clinical-history-content clinical-history-dialog-${record.kind}`}
    >
      <div
        className="clinical-history-detail-record"
        data-record-kind={record.kind}
      >
        {records.length > 1 && (
          <header>
            <strong>
              {record.kind === "prescription"
                ? lang === "ar"
                  ? "الروشتة"
                  : "Prescription"
                : record.kind === "treatment_plan"
                  ? lang === "ar"
                    ? "خطة العلاج"
                    : "Treatment Plan"
                  : t("followup")}
            </strong>
            <LocalizedDateTime value={record.createdAt} lang={lang} />
          </header>
        )}
        {record.kind === "treatment_plan" && parse(record.body)?.document ? (
          <PlanDocumentView value={parse(record.body).document} />
        ) : record.kind === "treatment_plan" ? (
          <p className="preserve-lines" dir="auto">
            {parse(record.body)?.instructions || "—"}
          </p>
        ) : (
          <PatientRecordBody
            record={
              record.kind === "followup" ? withoutFollowupNotes(record) : record
            }
            hideRequestedTests
          />
        )}
      </div>
    </article>
  ));
}

function VisitSummary({ visit, clinic }: { visit: Row; clinic: Row }) {
  const { lang, t } = useApp(),
    ar = lang === "ar";
  const visitDate = visitDateValue(visit);
  const visitType = visitTypeName(visit, clinic, ar);
  return (
    <section
      className="guardian-visit-summary"
      data-status={guardianVisitStatus(visit)}
      aria-label={ar ? "ملخص الزيارة" : "Visit Summary"}
    >
      <header>
        <h2>
          <PatientName>{visit.patientName}</PatientName>
        </h2>
        <div className="guardian-booking-tags">
          <span className="guardian-booking-tag guardian-visit-date">
            <CalendarDays size={14} aria-hidden="true" />
            <time dateTime={visitDate || undefined} dir="ltr">
              {fileDate(visitDate, lang)}
            </time>
          </span>
          {visitType && (
            <span className="guardian-booking-tag">
              <Stethoscope size={14} aria-hidden="true" />
              <bdi>{visitType}</bdi>
            </span>
          )}
          {(visit.priority === "normal" || visit.priority === "urgent") && (
            <span
              className="guardian-booking-tag guardian-visit-priority"
              data-tone={visit.priority}
            >
              {visit.priority === "urgent" ? (
                <TriangleAlert size={14} aria-hidden="true" />
              ) : (
                <CircleCheck size={14} aria-hidden="true" />
              )}
              {t(visit.priority)}
            </span>
          )}
        </div>
      </header>
    </section>
  );
}
