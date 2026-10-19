import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  CalendarDays,
  FileText,
  IdCard,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  UserRound,
} from "lucide-react";
import { westernDigits } from "./i18n";
import { ApplicationScope } from "./application-access";
import { api, download, parse, type Row } from "./api";
import {
  Badge,
  Card,
  Rows,
  State,
  More,
  date,
  day,
  money,
  useApp,
  useResource,
} from "./ui";
import { PatientSearch } from "./patient-search";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { AppointmentSchedule } from "./appointment-schedule";
import { PatientFileVisits } from "./patient-file-visits";
import {
  PatientRecordCard,
  PatientExternalResult,
} from "./patient-record-card";
import { PatientGuardianLinks } from "./patient-guardian-links";
import Modal from "./modal";
import { PatientDemographics } from "./patient-demographics";
import { ProfileSummary } from "./clinical-history";
import { hasPermission, workspaceNavigation } from "./workspace-model";
import {
  receptionCapabilities,
  receptionAge,
  receptionFinanceAccess,
  receptionLabel,
  receptionPatientReference,
  type PatientFileContext,
} from "./reception-model";
import type { ReceptionDraft } from "./reception-state";
import "./patient-file.css";
import "./reception-apps.css";
import "./patient-file-design.css";
export function PatientFile({ clinic }: { clinic: Row }) {
  const {
      actor,
      lang,
      t,
      workflowContext,
      updateWorkflowContext,
      navigate,
      receptionDrafts,
      receptionAccessPending,
      notify,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    can = (p: string) => hasPermission(actor, p);
  const [saved] = useState<ReceptionDraft>(
    () =>
      receptionDrafts.current["patient-file:context"] ||
      (receptionDrafts.current["patient-file:context"] = {
        key: "patient-file:context",
        context: {},
        completedStages: [],
        versions: {},
        sections: { fileContext: {} },
        attempts: {},
      }),
  );
  const initial = saved.sections.fileContext || {},
    [selection, setSelection] = useState<(PatientFileContext & Row) | null>(
      initial.cleared
        ? null
        : initial.selection ||
            (workflowContext && {
              patientId: workflowContext.patientId,
              patientNumber: workflowContext.patientNumber,
              canonicalPatientId:
                workflowContext.canonicalPatientId || workflowContext.patientId,
              canonicalPatientNumber: workflowContext.canonicalPatientNumber,
              patientName: workflowContext.patientName,
              visitId: workflowContext.visitId,
            }) ||
            null,
    ),
    [selectedTab, setTab] = useState(
      initial.tab || (c.clinicalRead ? "visits" : "overview"),
    ),
    [knownId, setKnownId] = useState(""),
    [editingPatient, setEdit] = useState<Row | null>(null),
    [showId, setShowId] = useState(false),
    [refresh, setRefresh] = useState(0);
  const tabs = [
      {
        id: "overview",
        label: ar ? "نظرة عامة" : "Overview",
        allowed:
          c.registryRead ||
          c.clinicalRead ||
          c.booking ||
          c.resultsRead ||
          c.uploadAttachments ||
          can("clinical.sign") ||
          c.tasksRead ||
          receptionFinanceAccess(actor) ||
          c.messaging ||
          can("guardians.manage"),
      },
      {
        id: "details",
        label: ar ? "بيانات المريض" : "Patient details",
        allowed: c.registryRead,
      },
      {
        id: "visits",
        label: ar ? "الزيارات السريرية" : "Clinical visits",
        allowed: c.clinicalRead,
      },
      {
        id: "appointments",
        label: ar ? "المواعيد" : "Appointments",
        allowed: c.booking,
      },
      {
        id: "results",
        label: ar ? "النتائج والمرفقات" : "Results and attachments",
        allowed:
          c.clinicalRead ||
          c.resultsRead ||
          c.uploadAttachments ||
          can("clinical.sign"),
      },
      {
        id: "tasks",
        label: ar ? "المهام" : "Patient tasks",
        allowed: c.tasksRead,
      },
      {
        id: "account",
        label: ar ? "الحساب" : "Patient account",
        allowed: receptionFinanceAccess(actor),
      },
      {
        id: "messages",
        label: ar ? "مراسلات الأسرة" : "Family messages",
        allowed: c.messaging,
      },
      {
        id: "family",
        label: ar ? "روابط الأسرة" : "Family links",
        allowed: [
          "guardians.read",
          "guardians.manage",
          "guardians.create",
          "guardians.delete",
        ].some(can),
      },
    ].filter((tab) => tab.allowed),
    active = tabs.some((tab) => tab.id === selectedTab)
      ? selectedTab
      : tabs[0]?.id;
  const patient = useResource<Row>(
    c.registryRead && selection && !receptionAccessPending
      ? `/staff/patients/${encodeURIComponent(selection.patientId)}`
      : null,
  );
  useEffect(() => {
    if (receptionDrafts.current["patient-file:context"] === saved)
      saved.sections.fileContext = {
        ...saved.sections.fileContext,
        selection,
        tab: selectedTab,
        cleared: !selection,
      };
  }, [selection, selectedTab]);
  const choose = (row: Row) => {
    const value = {
      patientId: row.id,
      patientNumber: row.patientNumber,
      canonicalPatientId: row.canonicalId || row.canonicalPatientId || row.id,
      canonicalPatientNumber: row.canonicalPatientNumber,
      patientName: row.name || row.patientName,
      visitId: "",
    };
    setSelection(value);
    setShowId(false);
    setTab(c.clinicalRead ? "visits" : tabs[0]?.id || "details");
    updateWorkflowContext?.(value);
  };
  const openVisit = (visit: Row) => {
    if (!selection) return;
    const value = {
      patientId: visit.patientId,
      patientNumber: visit.patientNumber || selection.patientNumber,
      canonicalPatientId:
        visit.canonicalPatientId ||
        patient.data?.canonicalId ||
        selection.canonicalPatientId,
      canonicalPatientNumber:
        visit.canonicalPatientNumber ||
        patient.data?.canonicalPatientNumber ||
        selection.canonicalPatientNumber,
      patientName: visit.patientName || selection.patientName,
      visitId: visit.id,
    };
    setSelection(value);
    updateWorkflowContext?.(value);
    return value;
  };
  const clear = () => {
    setSelection(null);
    setKnownId("");
    setEdit(null);
    setShowId(false);
    saved.sections.fileContext = {
      cleared: true,
      selection: null,
      tab: selectedTab,
    };
    updateWorkflowContext?.(null);
  };
  const identity = patient.data || {
      id: selection?.patientId,
      patientNumber: selection?.patientNumber,
      name: selection?.patientName,
    },
    group = patient.data?.canonicalId || selection?.canonicalPatientId,
    patientNumber = receptionPatientReference(identity),
    canonicalNumber = receptionPatientReference({
      patientNumber:
        patient.data?.canonicalPatientNumber ||
        selection?.canonicalPatientNumber,
    });
  if (!tabs.length || actor?.mustChangePassword)
    return (
      <p role="status">
        {ar
          ? "لا توجد أقسام ملف مخوّلة لهذا الحساب"
          : "No patient file sections are authorized for this account"}
      </p>
    );
  return (
    <ApplicationScope
      id={
        (
          {
            visits: "clinical",
            appointments: "appointments",
            results: "results",
            tasks: "tasks",
            account: "payments",
            messages: "chat",
            family: "guardians",
          } as Record<string, string>
        )[active] || "patients"
      }
    >
      <section
        className="patient-file reception-app-panel"
        data-design="visits"
      >
        <div className="patient-file-search">
          {c.registryRead ? (
            <div className="file-search-field">
              <PatientSearch
                value={selection?.patientName || ""}
                onSelect={choose}
                onNew={() => navigate?.("reception")}
                label={ar ? "ابحث عن ملف المريض" : "Find a patient file"}
                showNew={false}
                placeholder={
                  ar
                    ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
                    : "Patient name, patient number, phone or address"
                }
              />
              <Search
                className="file-search-icon"
                size={20}
                aria-hidden="true"
              />
            </div>
          ) : (
            <form
              className="toolbar"
              onSubmit={(e) => {
                e.preventDefault();
                if (knownId.trim()) choose({ id: knownId.trim() });
              }}
            >
              <label className="field">
                <span>
                  {ar ? "معرّف الطفل المعروف" : "Known child identifier"}
                </span>
                <input
                  aria-label={
                    ar ? "معرّف الطفل المعروف" : "Known child identifier"
                  }
                  value={knownId}
                  onChange={(e) => setKnownId(e.target.value)}
                />
              </label>
              <button type="submit">
                {ar ? "فتح الأقسام المخوّلة" : "Open authorized sections"}
              </button>
            </form>
          )}
          <button
            type="button"
            className="file-refresh"
            onClick={() => {
              patient.reload();
              setRefresh((v) => v + 1);
            }}
          >
            <RefreshCw size={18} aria-hidden="true" />
            {ar ? "تحديث الملف" : "Refresh file"}
          </button>
          {selection && (
            <button type="button" onClick={clear}>
              <ArrowRightLeft size={18} aria-hidden="true" />
              {ar ? "تغيير المريض" : "Change patient"}
            </button>
          )}
        </div>
        {selection ? (
          <>
            <Card className="patient-file-header reception-file-identity">
              <div className="file-identity-row">
                <h2>
                  <PatientName>
                    {identity.name ||
                      selection.patientName ||
                      (ar ? "ملف الطفل" : "Patient file")}
                  </PatientName>
                </h2>
                <dl className="file-identity-facts">
                  <div>
                    <dt>{ar ? "رقم المريض" : "Patient number"}</dt>
                    <dd className="reception-file-number">
                      <button
                        type="button"
                        className="file-identifier-toggle"
                        aria-label={
                          ar
                            ? "معرّف المريض الحالي"
                            : "Current patient identifier"
                        }
                        aria-expanded={showId}
                        aria-controls="patient-file-identifier"
                        onClick={() => setShowId(!showId)}
                      >
                        <IdCard size={18} aria-hidden="true" />
                      </button>
                      <bdi dir="ltr">{patientNumber}</bdi>
                      <PatientNationalIdBadge patient={identity} />
                    </dd>
                  </div>
                  {c.registryRead && patient.data && (
                    <>
                      <div>
                        <dt>{ar ? "العمر" : "Age"}</dt>
                        <dd>
                          <CalendarDays size={18} aria-hidden="true" />
                          <span>
                            {patient.data.dobEstimated ? "≈ " : ""}
                            {receptionAge(patient.data.dob, day(), lang)}
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt>{ar ? "الجنس" : "Gender"}</dt>
                        <dd>
                          <UserRound size={18} aria-hidden="true" />
                          {patient.data.gender ? t(patient.data.gender) : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>{ar ? "رقم الهاتف" : "Phone"}</dt>
                        <dd>
                          <Phone size={18} aria-hidden="true" />
                          <bdi dir="ltr">
                            {westernDigits(patient.data.phone) || "—"}
                          </bdi>
                        </dd>
                      </div>
                      <div>
                        <dt>{ar ? "العنوان" : "Address"}</dt>
                        <dd>
                          <MapPin size={18} aria-hidden="true" />
                          <span>{patient.data.address || "—"}</span>
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
                <div className="row-actions file-identity-actions">
                  {c.registryRead && c.registryWrite && patient.data && (
                    <button
                      type="button"
                      onClick={() => setEdit(patient.data!)}
                    >
                      <Pencil size={17} aria-hidden="true" />
                      {ar ? "تعديل البيانات" : "Edit patient details"}
                    </button>
                  )}
                  {workspaceNavigation(actor, "work").some(
                    (item) => item.id === "reception",
                  ) && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate?.("reception", {
                          ...selection,
                          canonicalPatientId: group || selection.patientId,
                        })
                      }
                    >
                      {ar ? (
                        <ArrowLeft size={17} aria-hidden="true" />
                      ) : (
                        <ArrowRight size={17} aria-hidden="true" />
                      )}
                      {ar ? "العودة لمكتب الاستقبال" : "Return to reception"}
                    </button>
                  )}
                </div>
              </div>
              {showId && (
                <div
                  id="patient-file-identifier"
                  className="file-identifier-details"
                >
                  <bdi dir="ltr">{patientNumber}</bdi>
                  <button
                    disabled={patientNumber === "—"}
                    onClick={() =>
                      navigator.clipboard
                        .writeText(patientNumber)
                        .then(() =>
                          notify(
                            ar
                              ? "تم نسخ معرّف المريض"
                              : "Patient identifier copied",
                          ),
                        )
                        .catch((e) => notify(e.message, true))
                    }
                  >
                    {ar ? "نسخ المعرّف" : "Copy identifier"}
                  </button>
                  {group && group !== selection.patientId && (
                    <>
                      <br />
                      {ar
                        ? "مرجع تجميع التاريخ: "
                        : "History grouping reference: "}
                      <bdi dir="ltr">{canonicalNumber}</bdi>
                    </>
                  )}
                </div>
              )}
            </Card>
            <div
              className="patient-file-tabs"
              role="tablist"
              aria-label={ar ? "أقسام ملف الطفل" : "Patient file sections"}
            >
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active === tab.id}
                  aria-controls={`patient-file-${tab.id}`}
                  id={`patient-tab-${tab.id}`}
                  tabIndex={active === tab.id ? 0 : -1}
                  onKeyDown={(e) => {
                    const at = tabs.findIndex((item) => item.id === tab.id);
                    let next = at;
                    if (e.key === "Home") next = 0;
                    else if (e.key === "End") next = tabs.length - 1;
                    else if (e.key === "ArrowRight")
                      next = (at + (ar ? -1 : 1) + tabs.length) % tabs.length;
                    else if (e.key === "ArrowLeft")
                      next = (at + (ar ? 1 : -1) + tabs.length) % tabs.length;
                    else return;
                    e.preventDefault();
                    setTab(tabs[next].id);
                    document
                      .getElementById(`patient-tab-${tabs[next].id}`)
                      ?.focus();
                  }}
                  onClick={() => setTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <section
              role="tabpanel"
              id={`patient-file-${active}`}
              aria-labelledby={`patient-tab-${active}`}
              key={`${selection.patientId}|${refresh}|${active}`}
            >
              {active === "overview" && (
                <div className="reception-file-overview">
                  {c.registryRead && (
                    <article className="reception-app-row">
                      <strong>
                        {ar
                          ? "البيانات الأساسية والأسرة"
                          : "Basic details and family"}
                      </strong>
                      <small>
                        {patient.data?.guardianName ||
                          patient.data?.phone ||
                          (ar
                            ? "أرقام التواصل · العلاقة بولي الأمر · سجل تعديلات الهوية"
                            : "Contact details · Family relationships · Identity amendment history")}
                      </small>
                      <div className="row-actions">
                        <button onClick={() => setTab("details")}>
                          {ar ? "البيانات الأساسية" : "Basic details"}
                        </button>
                        {can("guardians.manage") && (
                          <button onClick={() => setTab("family")}>
                            {ar ? "روابط الأسرة" : "Family links"}
                          </button>
                        )}
                      </div>
                    </article>
                  )}
                  {(c.clinicalRead || c.booking) && (
                    <article className="reception-app-row">
                      <strong>
                        {ar ? "الزيارات والمواعيد" : "Visits and appointments"}
                      </strong>
                      <small>
                        {ar
                          ? "زيارة اليوم · الزيارات السابقة · المواعيد المرتبطة بالطفل"
                          : "Today's visit · Previous visits · Appointments linked to the child"}
                      </small>
                      <div className="row-actions">
                        {c.clinicalRead && (
                          <button onClick={() => setTab("visits")}>
                            {ar ? "عرض الزيارات" : "View visits"}
                          </button>
                        )}
                        {c.booking && (
                          <button onClick={() => setTab("appointments")}>
                            {ar ? "عرض المواعيد" : "View appointments"}
                          </button>
                        )}
                      </div>
                    </article>
                  )}
                  {(c.clinicalRead ||
                    c.resultsRead ||
                    c.uploadAttachments ||
                    can("clinical.sign")) && (
                    <article className="reception-app-row">
                      <strong>
                        {ar
                          ? "ملف سريري حسب صلاحية الحساب"
                          : "Clinical file according to account access"}
                      </strong>
                      <small>
                        {ar
                          ? "البيانات والنتائج والمرفقات المسموح بعرضها"
                          : "Authorized clinical data, results and attachments"}
                      </small>
                      <button onClick={() => setTab("results")}>
                        {ar
                          ? "عرض النتائج والمرفقات"
                          : "View results and attachments"}
                      </button>
                    </article>
                  )}
                  {receptionFinanceAccess(actor) && (
                    <article className="reception-app-row">
                      <strong>
                        {ar ? "الحساب المالي" : "Financial account"}
                      </strong>
                      <small>
                        {ar
                          ? "الرسوم والمدفوعات والإيصالات حسب الصلاحية"
                          : "Charges, payments and receipts according to account access"}
                      </small>
                      <button onClick={() => setTab("account")}>
                        {ar ? "عرض حساب الطفل" : "View patient account"}
                      </button>
                    </article>
                  )}
                  {c.tasks && (
                    <article className="reception-app-row">
                      <strong>{ar ? "مهام الطفل" : "Patient tasks"}</strong>
                      <button onClick={() => setTab("tasks")}>
                        {ar ? "عرض المهام" : "View tasks"}
                      </button>
                    </article>
                  )}
                  {c.messaging && (
                    <article className="reception-app-row">
                      <strong>
                        {ar ? "مراسلات الأسرة" : "Family messages"}
                      </strong>
                      <button onClick={() => setTab("messages")}>
                        {ar ? "عرض المحادثات" : "View conversations"}
                      </button>
                    </article>
                  )}
                </div>
              )}
              {active === "details" && (
                <State resource={patient}>
                  {patient.data && <PatientDetails patient={patient.data} />}
                </State>
              )}
              {active === "visits" && (
                <PatientFileVisits
                  patientId={selection.patientId}
                  selectedVisitId={selection.visitId}
                  patientNumber={patientNumber}
                  clinic={clinic}
                  onVisit={openVisit}
                  onOpen={
                    workspaceNavigation(actor, "work").some(
                      (item) => item.id === "clinical",
                    )
                      ? (visit) => {
                          const value = openVisit(visit);
                          if (value) navigate?.("clinical", value);
                        }
                      : undefined
                  }
                >
                  {selection.visitId && (
                    <PatientClinicalHistory
                      key={`${selection.patientId}|${selection.visitId}`}
                      patientId={selection.patientId}
                      visitId={selection.visitId}
                    />
                  )}
                </PatientFileVisits>
              )}
              {active === "appointments" && (
                <PatientAppointments
                  patientId={selection.patientId}
                  clinic={clinic}
                />
              )}
              {active === "results" && (
                <PatientResultHistory
                  patientId={selection.patientId}
                  visitId={selection.visitId}
                />
              )}
              {active === "tasks" && (
                <PatientTasks patientId={selection.patientId} />
              )}
              {active === "account" && (
                <PatientAccount patientId={selection.patientId} />
              )}
              {active === "messages" && (
                <PatientMessages patientId={selection.patientId} />
              )}
              {active === "family" && (
                <PatientGuardianLinks
                  patient={
                    patient.data || {
                      id: selection.patientId,
                      name: selection.patientName,
                    }
                  }
                  visitId={selection.visitId}
                />
              )}
            </section>
            {editingPatient &&
              c.registryRead &&
              c.registryWrite &&
              !receptionAccessPending && (
                <ApplicationScope id="patients">
                  <Modal
                    title={
                      ar ? "تعديل البيانات الأساسية" : "Edit basic details"
                    }
                    closeLabel={ar ? "إغلاق" : "Close"}
                    onClose={() => setEdit(null)}
                    className="patient-demographics-dialog"
                  >
                    <PatientDemographics
                      key={`${editingPatient.id}|${editingPatient.version}`}
                      patient={editingPatient}
                      editFirst={false}
                      hideIdentityStatus
                      submitLabel={ar ? "حفظ" : "Save"}
                      onSubmit={async (values) => {
                        await api(
                          `/staff/patients/${encodeURIComponent(editingPatient.id)}`,
                          "PUT",
                          {
                            ...values,
                            version: editingPatient.version,
                            temporary: values.temporary === "true",
                          },
                        );
                        setEdit(null);
                        patient.reload();
                      }}
                    />
                  </Modal>
                </ApplicationScope>
              )}
          </>
        ) : (
          <p className="callout">
            {ar
              ? "اختر طفلًا لعرض أقسام ملفه حسب صلاحيات حسابك"
              : "Select a child to view the sections authorized for your account"}
          </p>
        )}
      </section>
    </ApplicationScope>
  );
}
function PatientDetails({ patient }: { patient: Row }) {
  const { lang, t, actor } = useApp(),
    ar = lang === "ar",
    [historyOpen, setHistory] = useState(false);
  const history = useResource<Row[]>(
    historyOpen && hasPermission(actor, "patients.read")
      ? `/staff/patients/${patient.id}/history?limit=25`
      : null,
  );
  return (
    <>
      <Card
        title={ar ? "الهوية وبيانات التواصل" : "Identity and contact details"}
      >
        <dl className="patient-file-facts">
          {[
            "name",
            "dob",
            "gender",
            "phone",
            "address",
            "guardianName",
            "guardianPhone",
            "temporary",
          ]
            .filter((key) => patient[key] != null && patient[key] !== "")
            .map((key) => (
              <div key={key}>
                <dt>{t(key)}</dt>
                <dd>
                  {typeof patient[key] === "boolean"
                    ? patient[key]
                      ? ar
                        ? "نعم"
                        : "Yes"
                      : ar
                        ? "لا"
                        : "No"
                    : key === "gender"
                      ? t(String(patient[key]))
                      : String(patient[key])}
                </dd>
              </div>
            ))}
        </dl>
      </Card>
      <button onClick={() => setHistory(!historyOpen)}>
        {ar
          ? "سجل تعديلات بيانات الطفل"
          : "Patient demographic amendment history"}
      </button>
      {historyOpen && (
        <State resource={history}>
          {(history.data || []).map((row) => (
            <Card
              key={row.id}
              title={date(row.changedAt || row.createdAt, lang)}
            >
              <p>{row.reason}</p>
            </Card>
          ))}
          <More resource={history} />
        </State>
      )}
    </>
  );
}
function PatientClinicalHistory({
  patientId,
  visitId,
}: {
  patientId: string;
  visitId: string;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    allowed = hasPermission(actor, "clinical.read"),
    [detailId, setDetail] = useState("");
  const records = useResource<Row[]>(
      allowed
        ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId)}&limit=25`
        : null,
    ),
    profile = useResource<Row>(
      allowed
        ? `/staff/clinical-profiles?patientId=${encodeURIComponent(patientId)}`
        : null,
    ),
    detail = useResource<Row>(
      allowed && detailId ? `/staff/records/${detailId}` : null,
    );
  return (
    <>
      {profile.data && (
        <Card
          title={
            ar
              ? "ملخص التاريخ المرضي المعتمد"
              : "Signed longitudinal history summary"
          }
        >
          <ProfileSummary profile={parse(profile.data.body)?.profile || {}} />
        </Card>
      )}
      <State resource={{ ...records, hasMore: false }}>
        {records.data?.length === 0 && (
          <p className="file-muted">
            {ar
              ? "لا توجد سجلات محفوظة لهذه الزيارة."
              : "No saved records for this visit."}
          </p>
        )}
        {(records.data || []).map((record) => (
          <PatientRecordCard
            key={record.id}
            record={record}
            presentation="file"
            footer={
              <button type="button" onClick={() => setDetail(record.id)}>
                <FileText size={16} aria-hidden="true" />
                {ar ? "عرض السجل" : "Review current record"}
              </button>
            }
          />
        ))}
        <More resource={records} />
      </State>
      {detailId && (
        <Modal
          title={ar ? "السجل السريري" : "Clinical record"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => setDetail("")}
        >
          <State resource={detail}>
            {detail.data && (
              <PatientRecordCard record={detail.data} presentation="file" />
            )}
          </State>
        </Modal>
      )}
    </>
  );
}
function PatientAppointments({
  patientId,
  clinic,
}: {
  patientId: string;
  clinic: Row;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar";
  const appointments = useResource<Row[]>(
    hasPermission(actor, "appointments.manage")
      ? `/staff/appointments?patientId=${encodeURIComponent(patientId)}&status=all&limit=25`
      : null,
  );
  return (
    <State resource={appointments}>
      <Rows
        rows={appointments.data || []}
        columns={[
          {
            key: "startAt",
            title: ar ? "الموعد" : "Appointment",
            render: (r) => <AppointmentSchedule appointment={r} lang={lang} />,
          },
          {
            key: "visitType",
            title: ar ? "نوع الزيارة" : "Visit type",
            render: (r) =>
              (clinic.visitTypes || []).find(
                (type: Row) => type.id === r.visitType,
              )?.[ar ? "nameAr" : "nameEn"] || r.visitType,
          },
          {
            key: "status",
            title: ar ? "الحالة" : "Status",
            render: (r) => receptionLabel(r.status, lang),
          },
        ]}
      />
      <More resource={appointments} />
    </State>
  );
}
function PatientResultHistory({
  patientId,
  visitId,
}: {
  patientId: string;
  visitId?: string;
}) {
  const { actor, lang, notify } = useApp(),
    ar = lang === "ar",
    can = (p: string) => hasPermission(actor, p),
    query = `patientId=${encodeURIComponent(patientId)}${visitId ? "&visitId=" + encodeURIComponent(visitId) : ""}&limit=25`;
  const tests = useResource<Row[]>(
      [
        "clinical.read",
        "clinical.write",
        "results.capture",
        "results.read",
      ].some(can)
        ? `/staff/test-orders?${query}`
        : null,
    ),
    external = useResource<Row[]>(
      [
        "clinical.read",
        "clinical.sign",
        "results.capture",
        "results.read",
      ].some(can)
        ? `/staff/external-results?${query}`
        : null,
    ),
    files = useResource<Row[]>(
      ["attachments.upload", "clinical.read", "results.capture"].some(can)
        ? `/staff/attachments?patientId=${encodeURIComponent(patientId)}&limit=25`
        : null,
    );
  return (
    <>
      <Card title={ar ? "طلبات الفحوص ونتائجها" : "Test orders and results"}>
        <State resource={tests}>
          {(tests.data || []).map((test) => (
            <div key={test.id}>
              <h4>{test.name}</h4>
              <Badge status={test.status}>
                {(
                  {
                    ordered: ar ? "مطلوبة" : "Ordered",
                    resulted: ar ? "نتيجة مستلمة" : "Result received",
                    reviewed: ar ? "معتمدة" : "Reviewed",
                  } as Record<string, string>
                )[test.status] || test.status}
              </Badge>
              <p>{test.instructions}</p>
              {test.result && (
                <pre>
                  {typeof test.result.text === "string"
                    ? test.result.text
                    : JSON.stringify(test.result, null, 2)}
                </pre>
              )}
            </div>
          ))}
          <More resource={tests} />
        </State>
      </Card>
      <Card
        title={
          ar
            ? "الفحوص المرفوعة والنتائج الخارجية"
            : "Uploaded and external results"
        }
      >
        <State resource={external}>
          {(external.data || []).map((result) => (
            <PatientExternalResult key={result.id} id={result.id} />
          ))}
          <More resource={external} />
        </State>
      </Card>
      <Card title={ar ? "المرفقات المخوّلة" : "Authorized attachments"}>
        <State resource={files}>
          {(files.data || []).map((file) => (
            <button
              key={file.id}
              onClick={() =>
                download(`/staff/attachments/${file.id}`, file.name).catch(
                  (e) => notify(e.message, true),
                )
              }
            >
              {file.name} · {date(file.createdAt, lang)}
            </button>
          ))}
          <More resource={files} />
        </State>
      </Card>
    </>
  );
}
function PatientTasks({ patientId }: { patientId: string }) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    tasks = useResource<Row[]>(
      ["tasks.read", "tasks.manage", "tasks.delete"].some((permission) =>
        hasPermission(actor, permission),
      )
        ? `/staff/tasks?patientId=${encodeURIComponent(patientId)}&limit=25`
        : null,
    );
  return (
    <State resource={tasks}>
      {(tasks.data || []).map((task) => (
        <Card
          key={task.id}
          title={task.title}
          aside={
            <Badge status={task.status}>
              {receptionLabel(task.status, lang)}
            </Badge>
          }
        >
          <p>{parse(task.body)?.instructions}</p>
          {task.activeAppointment && (
            <p>
              {ar ? "الموعد المرتبط الحالي: " : "Current linked appointment: "}
              <AppointmentSchedule
                appointment={task.activeAppointment}
                lang={lang}
              />{" "}
              · {receptionLabel(task.activeAppointment.status, lang)}
            </p>
          )}
        </Card>
      ))}
      <More resource={tasks} />
    </State>
  );
}
function PatientAccount({ patientId }: { patientId: string }) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    allowed = receptionFinanceAccess(actor),
    can = (p: string) => hasPermission(actor, p),
    summary = useResource<Row>(
      allowed
        ? `/staff/financial-summary?patientId=${encodeURIComponent(patientId)}`
        : null,
    ),
    charges = useResource<Row[]>(
      allowed
        ? `/staff/charges?patientId=${encodeURIComponent(patientId)}&limit=25`
        : null,
    ),
    payments = useResource<Row[]>(
      allowed
        ? `/staff/payments?patientId=${encodeURIComponent(patientId)}&limit=25`
        : null,
    );
  return (
    <>
      <State resource={summary}>
        {summary.data && (
          <div className="patient-file-metrics">
            {[
              "chargesMinor",
              "receiptsMinor",
              "chargeOutstandingMinor",
              "unallocatedCreditMinor",
            ].map((key) => (
              <Card
                key={key}
                title={
                  (
                    {
                      chargesMinor: ar ? "إجمالي الرسوم" : "Total charges",
                      receiptsMinor: ar ? "المدفوعات" : "Receipts",
                      chargeOutstandingMinor: ar
                        ? "رسوم غير مسددة"
                        : "Outstanding charges",
                      unallocatedCreditMinor: ar
                        ? "رصيد غير مخصص"
                        : "Unallocated credit",
                    } as Row
                  )[key]
                }
              >
                <strong>{money(summary.data![key], lang)}</strong>
              </Card>
            ))}
          </div>
        )}
      </State>
      <Card title={ar ? "سجل رسوم الزيارات" : "Visit charge history"}>
        <State resource={charges}>
          <Rows
            rows={charges.data || []}
            columns={[
              {
                key: "createdAt",
                title: ar ? "التاريخ" : "Date",
                render: (r) => date(r.createdAt, lang),
              },
              {
                key: "amountMinor",
                title: ar ? "المبلغ" : "Amount",
                render: (r) => money(r.amountMinor, lang),
              },
              {
                key: "visitId",
                title: ar ? "الزيارة الأصلية" : "Original visit",
              },
            ]}
          />
          <More resource={charges} />
        </State>
      </Card>
      <Card title={ar ? "سجل المدفوعات" : "Payment history"}>
        <State resource={payments}>
          <Rows
            rows={payments.data || []}
            columns={[
              {
                key: "createdAt",
                title: ar ? "التاريخ" : "Date",
                render: (r) => date(r.createdAt, lang),
              },
              {
                key: "amountMinor",
                title: ar ? "المبلغ" : "Amount",
                render: (r) => money(r.amountMinor, lang),
              },
              {
                key: "method",
                title: ar ? "طريقة الدفع" : "Payment method",
                render: (r) =>
                  (
                    ({
                      cash: ar ? "نقدي" : "Cash",
                      transfer: ar ? "تحويل" : "Transfer",
                      card: ar ? "بطاقة" : "Card",
                    }) as Row
                  )[r.method] || r.method,
              },
            ]}
          />
          <More resource={payments} />
        </State>
      </Card>
    </>
  );
}
function PatientMessages({ patientId }: { patientId: string }) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    [selected, setSelected] = useState("");
  const threads = useResource<Row[]>(
      hasPermission(actor, "chat.use")
        ? `/staff/chat?patientId=${encodeURIComponent(patientId)}&limit=25`
        : null,
    ),
    messages = useResource<Row[]>(
      hasPermission(actor, "chat.use") && selected
        ? `/staff/chat/${selected}/messages?limit=25`
        : null,
    );
  return (
    <>
      <State resource={threads}>
        {(threads.data || []).map((thread) => (
          <button key={thread.id} onClick={() => setSelected(thread.id)}>
            {thread.title} · {date(thread.createdAt, lang)}
          </button>
        ))}
        <More resource={threads} />
      </State>
      {selected && (
        <Card
          title={ar ? "سجل المراسلات المخوّل" : "Authorized message history"}
        >
          <State resource={messages}>
            {(messages.data || []).map((message) => (
              <div key={message.id}>
                <strong>{message.actorName || message.senderName}</strong>
                <p>{message.body || message.text}</p>
                <small>{date(message.createdAt, lang)}</small>
              </div>
            ))}
            <More resource={messages} />
          </State>
        </Card>
      )}
    </>
  );
}
