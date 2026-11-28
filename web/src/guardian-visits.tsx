import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ClipboardList,
  Clock3,
  DoorOpen,
  ExternalLink,
  FileText,
  FlaskConical,
  Hash,
  LogIn,
  LogOut,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { children, field, type Row } from "./api";
import { customTabRecordTitle } from "./clinical-tabs-model";
import { Attachments } from "./communication";
import { ExternalResultCard } from "./external-result-form";
import { guardianFeatureAccess } from "./guardian-permissions";
import {
  GuardianPatientSummary,
  GuardianSelectionEmpty,
} from "./guardian-patient-context";
import { GuardianTestResult } from "./guardian-test-result";
import { fileDate, fileTime } from "./patient-file-date";
import { PatientName } from "./patient-name";
import { PatientRecordBody } from "./patient-record-card";
import {
  PatientVisitDetails,
  useVisitRoomClock,
} from "./patient-visit-details";
import { visitTypeName } from "./patient-visit-type-name";
import { ReceptionPagination } from "./reception-pagination";
import { Badge, Card, State, money, useApp, useResource } from "./ui";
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
  const now = useVisitRoomClock(items);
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
                      now={now}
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
  const { lang, t, actor } = useApp(),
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
  const mayReadPayments = guardianFeatureAccess(actor, "guardian-payments");
  const records = useResource<Row[]>(
    owner && mayReadRecords ? "/guardian/records" + scope : null,
  );
  const tests = useResource<Row[]>(
    owner && mayReadRecords ? "/guardian/test-orders" + scope : null,
  );
  const charges = useResource<Row[]>(
    owner && mayReadPayments ? "/guardian/charges" + scope : null,
  );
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
        <Card
          className="guardian-visit-section"
          title={
            <span className="guardian-visit-section-title">
              <FileText size={18} aria-hidden="true" />
              {ar ? "السجلات الطبية للزيارة" : "Medical Records for This Visit"}
            </span>
          }
        >
          <State
            resource={records}
            moreLabel={ar ? "تحميل سجلات أخرى" : "Load More Records"}
          >
            {(() => {
              const shown = (records.data || []).filter(
                (record) => record.kind !== "test_result",
              );
              return shown.length ? (
                <div className="guardian-visit-records">
                  {shown.map((record) => (
                    <VisitRecord key={record.id} record={record} />
                  ))}
                </div>
              ) : (
                <p className="empty" data-empty-state="true">
                  {ar
                    ? "لا توجد سجلات طبية متاحة لهذه الزيارة."
                    : "No medical records are available for this visit."}
                </p>
              );
            })()}
          </State>
        </Card>
      )}
      {visit && mayReadRecords && (
        <Card
          className="guardian-visit-section"
          title={
            <span className="guardian-visit-section-title">
              <FlaskConical size={18} aria-hidden="true" />
              {ar ? "نتائج الفحوصات" : "Test Results"}
            </span>
          }
        >
          <State
            resource={tests}
            moreLabel={ar ? "تحميل فحوصات أخرى" : "Load More Tests"}
          >
            {(tests.data || []).length ? (
              <ul className="guardian-visit-tests">
                {(tests.data || []).map((test) => (
                  <li key={test.id}>
                    <h3>{test.name}</h3>
                    {test.instructions && (
                      <p className="muted">{test.instructions}</p>
                    )}
                    <Attachments
                      patientId={owner}
                      testOrderId={test.id}
                      guardian
                      readOnly
                      hideWhenEmpty
                    />
                    <GuardianTestResult result={test.result} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty" data-empty-state="true">
                {ar
                  ? "لا توجد نتائج فحوصات متاحة لهذه الزيارة."
                  : "No test results are available for this visit."}
              </p>
            )}
          </State>
        </Card>
      )}
      {visit && mayReadPayments && (
        <Card
          className="guardian-visit-section"
          title={
            <span className="guardian-visit-section-title">
              <Wallet size={18} aria-hidden="true" />
              {ar ? "رسوم الزيارة" : "Visit Charges"}
            </span>
          }
        >
          <State resource={charges}>
            {(() => {
              const items = (charges.data || []).filter(
                (charge) => !charge.originalId,
              );
              return items.length ? (
                <ul className="guardian-visit-charges">
                  {items.map((charge) => {
                    const outstanding = Number(
                      field(charge, "outstandingMinor") || 0,
                    );
                    return (
                      <li key={charge.id}>
                        <span>{t(String(charge.description || ""))}</span>
                        <strong>
                          <bdi>
                            {money(
                              Number(field(charge, "amountMinor") || 0) +
                                Number(field(charge, "adjustedMinor") || 0),
                              lang,
                            )}
                          </bdi>
                        </strong>
                        <Badge
                          status={outstanding > 0 ? "pending" : "completed"}
                        >
                          {outstanding > 0
                            ? (ar ? "متبقي " : "Outstanding ") +
                              money(outstanding, lang)
                            : ar
                              ? "مسدد"
                              : "Paid"}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="empty" data-empty-state="true">
                  {ar
                    ? "لا توجد رسوم مسجلة لهذه الزيارة."
                    : "There are no charges recorded for this visit."}
                </p>
              );
            })()}
          </State>
        </Card>
      )}
    </div>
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
      <PatientRecordBody record={record} legacy />
    </article>
  );
}
