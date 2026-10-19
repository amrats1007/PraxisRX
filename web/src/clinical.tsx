import { resourceAccess } from "./permissions";
import { PatientRecordBody } from "./patient-record-card";
import { ApplicationScope, useApplicationGate } from "./application-access";
import { PatientName } from "./patient-name";
import { TreatmentPlan } from "./treatment-plan";
import { VisitResults } from "./visit-results";
import { ExternalResultCard } from "./external-result-form";
import { useState, useEffect, useRef, useCallback } from "react";
import { ResourceLoadingBoundary } from "./resource-loading-boundary";
import {
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FilePenLine,
  FileText,
  Info,
  Pill,
  Save,
  Stethoscope,
  Syringe,
} from "lucide-react";
import { ClinicalPatientSummary } from "./clinical-patient-summary";
import { ClinicalRoomList } from "./clinical-room-list";
import { VisitIntake } from "./visit-intake";
import "./clinical-intake.css";
import { ClinicalNoteField } from "./clinical-note-field";
import { EncounterDocumentation } from "./encounter-documentation";
import { PrescriptionComposer } from "./prescription-composer";
import { ClinicalDatalists } from "./clinical-master";
import { Attachments } from "./communication";
import {
  ClinicalProfile,
  VaccineDocumentation,
  ProfileSummary,
  VaccineRevision,
} from "./clinical-history";
import { api, download, field, list, children, parse, type Row } from "./api";
import { hasPermission, staffWorkspaceRole } from "./workspace-model";
import {
  Action,
  Badge,
  Card,
  CommandForm,
  date,
  Empty,
  Field,
  More,
  Rows,
  SelectPatient,
  State,
  useApp,
  useResource,
} from "./ui";
export function Results() {
  const { t, workflowContext, actor, updateWorkflowContext } = useApp();
  const [patientId, setPatient] = useState(workflowContext?.patientId || "");
  const patients = useResource<Row[]>(
    hasPermission(actor, "patients.read") ? "/staff/patients?search=" : null,
  );
  const patientOptions = [...(patients.data || [])];
  if (
    workflowContext?.patientId &&
    !patientOptions.some((patient) => patient.id === workflowContext.patientId)
  )
    patientOptions.push({
      id: workflowContext.patientId,
      name: workflowContext.patientName || t("patient"),
    });
  return (
    <>
      {(hasPermission(actor, "clinical.write") ||
        hasPermission(actor, "clinical.create")) && <ClinicalDatalists />}
      <div className="toolbar">
        <SelectPatient
          patients={patientOptions}
          value={patientId}
          onChange={(id) => {
            setPatient(id);
            updateWorkflowContext?.({
              patientId: id,
              patientName: patients.data?.find((patient) => patient.id === id)
                ?.name,
              visitId: "",
            });
          }}
        />
      </div>
      {patientId ? (
        <VisitResults
          patientId={patientId}
          visitId={
            workflowContext?.patientId === patientId
              ? workflowContext?.visitId
              : undefined
          }
          draftKey={"results:" + patientId}
        />
      ) : (
        <Card title={t("results")}>
          <Empty />
        </Card>
      )}
    </>
  );
}
export function Clinical({ guardian = false }: { guardian?: boolean }) {
  const {
    t,
    lang,
    clinicalContext,
    workflowContext,
    updateWorkflowContext,
    actor,
    drafts,
    receptionDrafts,
    notify,
    online,
    changed,
  } = useApp();
  const can = (permission: string) =>
    actor?.permissions.some((p) => p === "*" || p === permission);
  const mayReadClinical = guardian || can("clinical.read");
  const doctor = !guardian && staffWorkspaceRole(actor) === "doctor";
  const mayWriteClinical =
    !guardian && (can("clinical.create") || can("clinical.write"));
  const mayReadTests =
    guardian ||
    [
      "clinical.read",
      "clinical.write",
      "clinical.create",
      "clinical.delete",
      "results.capture",
      "results.create",
    ].some(can);
  const [patientId, setPatient] = useState(workflowContext?.patientId || "");
  const [visitId, setVisit] = useState(
    guardian ? "" : workflowContext?.visitId || "",
  );
  const readTabs = mayReadClinical
    ? [
        ...(doctor
          ? [
              "visitIntake",
              "clinicalProfile",
              "medicalExamination",
              "diagnosis",
              "treatmentPlan",
            ]
          : ["records", "clinicalProfile"]),
        ...(doctor ? ["growth"] : []),
      ]
    : [];
  const documentationTabs = mayWriteClinical
    ? [
        ...(!doctor || !mayReadClinical ? ["treatmentPlan"] : []),
        ...(!mayReadClinical && doctor
          ? ["medicalExamination", "diagnosis"]
          : []),
        "prescription",
      ]
    : [];
  const followupTabs = [
    ...(mayReadTests ? ["test"] : []),
    ...(mayWriteClinical ? ["vaccine", "followup"] : []),
  ];
  const availableTabs = [...readTabs, ...documentationTabs, ...followupTabs];
  const [tab, setTab] = useState(availableTabs[0] || "records");
  const tabNavigation = useRef<HTMLElement>(null);
  const tabPanel = useRef<HTMLDivElement>(null);
  const [transitionHeight, setTransitionHeight] = useState<number>();
  const releaseTransitionHeight = useCallback(
    () => setTransitionHeight(undefined),
    [],
  );
  const selectTab = (key: string) => {
    if (key === tab) return;
    // Prevent the page collapsing to a loading message between tab contents.
    setTransitionHeight(tabPanel.current?.getBoundingClientRect().height);
    setTab(key);
  };
  const [, setDraftRevision] = useState(0);
  useEffect(() => {
    if (!availableTabs.includes(tab)) setTab(availableTabs[0] || "records");
  }, [availableTabs.join("|"), tab]);
  useEffect(() => {
    const nav = tabNavigation.current;
    const active = nav?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (guardian || !nav || !active) return;
    const rail = nav.getBoundingClientRect();
    const selected = active.getBoundingClientRect();
    const offset =
      selected.left < rail.left
        ? selected.left - rail.left
        : selected.right > rail.right
          ? selected.right - rail.right
          : 0;
    if (offset) nav.scrollBy({ left: offset, behavior: "instant" });
  }, [guardian, patientId, availableTabs.join("|"), tab]);
  useEffect(() => {
    const context =
      workflowContext != null
        ? workflowContext
        : !guardian
          ? clinicalContext
          : null;
    if (context) {
      setPatient(context.patientId || "");
      setVisit(guardian ? "" : context.visitId || "");
    }
  }, [
    guardian,
    workflowContext?.patientId,
    workflowContext?.visitId,
    clinicalContext?.patientId,
    clinicalContext?.visitId,
  ]);
  const prefix = guardian ? "/guardian" : "/staff";
  const mayReadVisits =
    !guardian && (can("patients.read") || can("clinical.read"));
  const roomVisits = useResource<Row[]>(
    doctor && mayReadVisits ? "/staff/visits?status=in_room&limit=200" : null,
  );
  const patients = useResource<any>(
    guardian || (!doctor && can("patients.read"))
      ? prefix + (guardian ? "/children" : "/patients?search=")
      : null,
  );
  const selectedPatient = useResource<Row>(
    !guardian &&
      patientId &&
      can("patients.read") &&
      !children(patients.data).some((patient) => patient.id === patientId)
      ? "/staff/patients/" + patientId
      : null,
  );
  const patientOptions = [...children(patients.data)];
  if (
    !guardian &&
    patientId &&
    !patientOptions.some((patient) => patient.id === patientId) &&
    (selectedPatient.data ||
      clinicalContext?.patientId === patientId ||
      workflowContext?.patientId === patientId)
  )
    patientOptions.push(
      selectedPatient.data || {
        id: patientId,
        name:
          workflowContext?.patientId === patientId
            ? workflowContext?.patientName
            : clinicalContext?.patientName,
      },
    );
  const visitHistory = useResource<Row[]>(
    mayReadVisits && patientId ? "/staff/visits?patientId=" + patientId : null,
  );
  const selectedVisit = useResource<Row[]>(
    mayReadVisits && visitId
      ? "/staff/visits?id=" + encodeURIComponent(visitId)
      : null,
  );
  const visits = [...(visitHistory.data || [])];
  const exactVisit = selectedVisit.data?.find((visit) => visit.id === visitId);
  if (exactVisit && !visits.some((visit) => visit.id === visitId))
    visits.unshift(exactVisit);
  const historyVisit = visits.find((visit) => visit.id === visitId);
  const selectedActiveVisit =
    exactVisit && (!historyVisit || exactVisit.version >= historyVisit.version)
      ? exactVisit
      : historyVisit;
  const roomVisit = roomVisits.data?.find((visit) => visit.id === visitId);
  const activeVisit =
    roomVisit &&
    (!selectedActiveVisit || roomVisit.version > selectedActiveVisit.version)
      ? roomVisit
      : selectedActiveVisit;
  const selectRoomVisit = (visit: Row) => {
    setPatient(visit.patientId);
    setVisit(visit.id);
    updateWorkflowContext?.({
      patientId: visit.patientId,
      patientName: visit.patientName,
      visitId: visit.id,
    });
  };
  useEffect(() => {
    if (
      !doctor ||
      patientId ||
      workflowContext != null ||
      clinicalContext ||
      roomVisits.loading
    )
      return;
    const first = roomVisits.data?.find((visit) => visit.status === "in_room");
    if (first) selectRoomVisit(first);
  }, [
    doctor,
    patientId,
    workflowContext,
    clinicalContext,
    roomVisits.loading,
    roomVisits.data,
  ]);
  const intakeDraftKey = "clinical-intake:" + patientId + "|" + visitId;
  const hasUnsavedVisitDrafts = (patient = patientId, visit = visitId) => {
    if (!patient || !visit) return false;
    const intakeDraft =
      receptionDrafts.current["clinical-intake:" + patient + "|" + visit];
    const intakeAttempt = intakeDraft?.attempts["visit.intake"];
    return !!(
      intakeDraft?.versions["dirty:intake"] ||
      (intakeAttempt && intakeAttempt.status !== "confirmed") ||
      Object.entries(drafts.current).some(
        ([key, draft]) =>
          (key.startsWith(patient + "|" + visit + "|") ||
            key === patient + "|profile") &&
          (draft.task ||
            Object.values(draft.fields).some((value) => value.trim() !== "") ||
            draft.medicines.some((medicine) =>
              Object.values(medicine).some(
                (value) => String(value || "").trim() !== "",
              ),
            )),
      )
    );
  };
  const records = useResource<Row[]>(
    patientId && mayReadClinical
      ? prefix + "/records?patientId=" + patientId + "&limit=25"
      : null,
  );
  const issued = useResource<Row[]>(
    patientId && (guardian || can("clinical.read") || can("records.read"))
      ? prefix + "/print-artifacts?patientId=" + patientId
      : null,
  );
  const tests = useResource<Row[]>(
    patientId && mayReadTests
      ? prefix + "/test-orders?patientId=" + patientId + "&limit=25"
      : null,
  );
  const tabIcons = {
    visitIntake: Stethoscope,
    records: FileText,
    clinicalProfile: ClipboardList,
    medicalExamination: Stethoscope,
    diagnosis: ClipboardList,
    growth: BarChart3,
    treatmentPlan: FilePenLine,
    prescription: Pill,
    vaccine: Syringe,
    followup: CalendarDays,
    test: Stethoscope,
  };
  const navigationButtons = (
    guardian ? ["records", "clinicalProfile", "test"] : availableTabs
  ).map((key) => {
    const Icon = tabIcons[key as keyof typeof tabIcons];
    return (
      <button
        type="button"
        className={tab === key ? "active" : ""}
        key={key}
        aria-pressed={tab === key}
        aria-controls={!guardian ? "clinical-tab-panel" : undefined}
        onClick={() => selectTab(key)}
      >
        {!guardian && <Icon size={18} aria-hidden="true" />}
        <span>
          {key === "visitIntake"
            ? lang === "ar"
              ? "الشكوى والقياسات"
              : "Complaint and measurements"
            : key === "clinicalProfile"
              ? lang === "ar"
                ? "التاريخ المرضى"
                : "Medical history"
              : key === "medicalExamination"
                ? lang === "ar"
                  ? "الفحص الطبى"
                  : "Medical examination"
                : key === "growth"
                  ? lang === "ar"
                    ? "النمو"
                    : "Growth"
                  : key === "treatmentPlan"
                    ? lang === "ar"
                      ? "خطة العلاج"
                      : "Treatment plan"
                    : key === "prescription"
                      ? lang === "ar"
                        ? "الروشتة"
                        : "Prescription"
                      : key === "test"
                        ? lang === "ar"
                          ? "الفحوصات المطلوبة"
                          : "Requested tests"
                        : t(key)}
        </span>
      </button>
    );
  });
  return (
    <ApplicationScope
      id={
        tab === "visitIntake"
          ? "intake"
          : tab === "test"
            ? "results"
            : "clinical"
      }
    >
      <div
        className="clinical-workspace"
        onChange={() => setDraftRevision((revision) => revision + 1)}
      >
        {doctor && (
          <div className="clinical-overview">
            <ClinicalRoomList
              resource={roomVisits}
              selectedVisitId={visitId}
              onSelect={selectRoomVisit}
              hasUnsaved={(v) => hasUnsavedVisitDrafts(v.patientId, v.id)}
            />
            {patientId ? (
              <ClinicalPatientSummary
                key={patientId + "|" + visitId}
                patientId={patientId}
                visit={activeVisit}
                tests={tests}
                onOpenTests={() => selectTab("test")}
              />
            ) : (
              <section className="clinical-patient-summary clinical-overview-placeholder">
                <Stethoscope size={30} />
                <h2>
                  {lang === "ar"
                    ? "اختر مريضًا من قائمة الغرفة"
                    : "Select a patient from the room list"}
                </h2>
                <p>
                  {lang === "ar"
                    ? "ستظهر بيانات الزيارة والسجل المرتبط بالمريض هنا."
                    : "The selected patient’s visit and clinical history appear here."}
                </p>
              </section>
            )}
          </div>
        )}
        {!doctor && (
          <div className="toolbar">
            <SelectPatient
              patients={patientOptions}
              value={patientId}
              clinical={doctor}
              searchable={!doctor}
              onChange={(v) => {
                setPatient(v);
                setVisit("");
                updateWorkflowContext?.({
                  patientId: v,
                  patientName: patientOptions.find(
                    (patient) => patient.id === v,
                  )?.name,
                  visitId: "",
                });
              }}
            />
            {!guardian && !doctor && (
              <label className="field">
                <span>{t("clinical")}</span>
                <select
                  aria-label={t("clinical")}
                  value={visitId}
                  onChange={(e) => {
                    setVisit(e.target.value);
                    updateWorkflowContext?.({
                      patientId,
                      patientName: patientOptions.find(
                        (patient) => patient.id === patientId,
                      )?.name,
                      visitId: e.target.value,
                    });
                  }}
                >
                  <option value="">
                    {lang === "ar" ? "سجل بدون زيارة" : "Record without visit"}
                  </option>
                  {visits.map((v) => (
                    <option key={v.id} value={v.id}>
                      {field(v, "patientName")} ·{" "}
                      {date(field(v, "arrivedAt"), lang)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!guardian && !doctor && (
              <More
                resource={visitHistory}
                label={
                  lang === "ar" ? "تحميل زيارات أقدم" : "Load older visits"
                }
              />
            )}
            {guardian && (
              <More
                resource={patients}
                label={
                  lang === "ar" ? "تحميل أطفال إضافيين" : "Load more children"
                }
              />
            )}
            {doctor && (
              <More
                resource={patients}
                label={
                  lang === "ar" ? "تحميل مرضى إضافيين" : "Load more patients"
                }
              />
            )}
          </div>
        )}
        {!guardian && <ClinicalDatalists />}
        {!guardian && !doctor && patientId && (
          <div className="callout clinical-context" aria-live="polite">
            <strong>
              <PatientName>
                {patientOptions.find((p) => p.id === patientId)?.name ||
                  (clinicalContext?.patientId === patientId
                    ? clinicalContext?.patientName
                    : "")}
              </PatientName>
            </strong>
            <span>
              {visitId
                ? activeVisit?.arrivedAt
                  ? date(activeVisit.arrivedAt, lang)
                  : lang === "ar"
                    ? "الزيارة المحددة"
                    : "Selected visit"
                : lang === "ar"
                  ? "سجل تاريخي دون زيارة"
                  : "Historical record without a visit"}
            </span>
            <small>
              {lang === "ar"
                ? "المسودة مرتبطة بهذا الطفل وهذه الزيارة."
                : "Drafts are bound to this child and visit."}
            </small>
            {activeVisit && (
              <span>
                <Badge>{activeVisit.status}</Badge>
                {activeVisit.clinicalFinalizedAt && <Badge>signed</Badge>}
              </span>
            )}
            {activeVisit &&
              (activeVisit.chiefComplaint ||
                parse(activeVisit.observations)) && (
                <p>
                  {activeVisit.chiefComplaint}
                  {Object.entries(parse(activeVisit.observations) || {}).map(
                    ([key, observation]) => (
                      <span key={key}>
                        {" "}
                        · {t(key)}: {(observation as Row)?.value}{" "}
                        {(observation as Row)?.unit}
                      </span>
                    ),
                  )}
                </p>
              )}
          </div>
        )}
        {guardian && <p className="callout">{t("signedOnly")}</p>}
        {!patientId ? (
          doctor ? null : (
            <Card>
              <Empty />
            </Card>
          )
        ) : (
          <div className={guardian ? undefined : "clinical-tabbed-surface"}>
            <nav
              ref={tabNavigation}
              className={guardian ? "tabs" : "tabs clinical-workflow-tabs"}
              aria-label={
                lang === "ar" ? "أقسام رعاية الطفل" : "Child care sections"
              }
            >
              {guardian ? (
                <div className="guardian-record-tabs">
                  <div>{navigationButtons}</div>
                </div>
              ) : (
                navigationButtons
              )}
            </nav>
            <ResourceLoadingBoundary
              transitionKey={`${patientId}|${visitId}|${tab}`}
              onReady={releaseTransitionHeight}
            >
              <div
                ref={tabPanel}
                id={!guardian ? "clinical-tab-panel" : undefined}
                className={guardian ? undefined : "clinical-tab-content"}
                aria-busy={transitionHeight !== undefined}
                style={
                  transitionHeight === undefined
                    ? undefined
                    : { minHeight: transitionHeight }
                }
              >
                {doctor && mayReadClinical && tab === "visitIntake" && (
                  <Card className="clinical-intake-card">
                    {visitId ? (
                      <VisitIntake
                        key={patientId + "|" + visitId}
                        visitId={visitId}
                        draftKey={intakeDraftKey}
                        clinical
                      />
                    ) : (
                      <p className="muted">
                        {lang === "ar"
                          ? "اختر زيارة لعرض الشكوى والقياسات والعلامات الحيوية المسجلة بها."
                          : "Select a visit to view its complaint, measurements and vital signs."}
                      </p>
                    )}
                  </Card>
                )}
                {mayReadClinical && tab === "records" && (
                  <State
                    resource={records}
                    moreLabel={
                      lang === "ar" ? "تحميل سجلات أقدم" : "Load older records"
                    }
                  >
                    <div className="timeline">
                      {!(records.data || []).length &&
                        (guardian ? (
                          <Empty />
                        ) : (
                          <div className="empty clinical-records-empty">
                            <span>
                              <FileText size={30} aria-hidden="true" />
                            </span>
                            {t("empty")}
                          </div>
                        ))}
                      {(records.data || []).map((r) => (
                        <Record
                          key={r.id}
                          record={r}
                          guardian={guardian}
                          artifacts={(issued.data || []).filter(
                            (item) => item.recordId === r.id,
                          )}
                        />
                      ))}
                    </div>
                  </State>
                )}
                {mayReadClinical && tab === "records" && (
                  <Card
                    title={
                      lang === "ar"
                        ? "تصدير السجل الزمني"
                        : "Export clinical timeline"
                    }
                  >
                    <CommandForm
                      submitLabel={t("download")}
                      onSubmit={(v) =>
                        download(
                          prefix +
                            "/records/export?patientId=" +
                            patientId +
                            "&format=" +
                            v.format +
                            "&from=" +
                            v.from +
                            "&to=" +
                            v.to,
                          "PraxisRX-timeline-" + patientId + "." + v.format,
                        )
                      }
                    >
                      <Field
                        name="from"
                        label={lang === "ar" ? "من تاريخ" : "From"}
                        type="date"
                        required
                      />
                      <Field
                        name="to"
                        label={lang === "ar" ? "إلى تاريخ" : "To"}
                        type="date"
                        required
                      />
                      <Field
                        name="format"
                        label={lang === "ar" ? "صيغة الملف" : "File format"}
                        required
                        options={["pdf", "docx", "xlsx"].map((value) => ({
                          value,
                          label: value.toUpperCase(),
                        }))}
                      />
                    </CommandForm>
                  </Card>
                )}
                {mayReadClinical && tab === "clinicalProfile" && (
                  <ClinicalProfile
                    key={patientId}
                    patientId={patientId}
                    guardian={guardian}
                  />
                )}
                {doctor &&
                  (mayReadClinical || mayWriteClinical) &&
                  ["medicalExamination", "diagnosis"].includes(tab) &&
                  (visitId ? (
                    <EncounterDocumentation
                      showTitle={false}
                      key={patientId + "|" + visitId + "|" + tab}
                      patientId={patientId}
                      visitId={visitId}
                      kind={
                        tab === "diagnosis"
                          ? "diagnosis"
                          : "medical_examination"
                      }
                    />
                  ) : (
                    <p className="empty">
                      {lang === "ar"
                        ? "اختر زيارة لتسجيل الفحص والتشخيص"
                        : "Select a visit to document examination and diagnosis"}
                    </p>
                  ))}
                {mayReadTests && tab === "test" && (
                  <Tests
                    guardian={guardian}
                    patientId={patientId}
                    visitId={visitId}
                    resource={tests}
                  />
                )}{" "}
                {!guardian &&
                  tab === "treatmentPlan" &&
                  (mayReadClinical || mayWriteClinical) && (
                    <TreatmentPlan
                      showTitle={false}
                      key={patientId + "|" + visitId}
                      patientId={patientId}
                      visitId={visitId}
                    />
                  )}
                {mayWriteClinical && tab === "prescription" && (
                  <PrescriptionComposer
                    key={patientId + "|" + visitId}
                    patientId={patientId}
                    visitId={visitId}
                  />
                )}
                {mayWriteClinical && tab === "followup" && (
                  <Card>
                    <RecordComposer
                      key={patientId + "|" + visitId + "|" + tab}
                      kind="followup"
                      patientId={patientId}
                      visitId={visitId}
                    />
                  </Card>
                )}
                {mayWriteClinical && tab === "vaccine" && (
                  <>
                    <VaccineDocumentation
                      showTitle={false}
                      key={"documentation|" + patientId + "|" + visitId}
                      patientId={patientId}
                      visitId={visitId}
                    />
                    {(can("clinical.create") ||
                      (can("clinical.write") &&
                        can("vaccinations.administer"))) &&
                      (can("vaccinations.administer") ||
                        can("stock.manage")) && (
                        <Vaccination
                          key={"administration|" + patientId + "|" + visitId}
                          patientId={patientId}
                          visitId={visitId}
                        />
                      )}
                  </>
                )}{" "}
              </div>
            </ResourceLoadingBoundary>
          </div>
        )}
      </div>
    </ApplicationScope>
  );
}
function RecordComposer({
  kind,
  patientId,
  visitId,
  source,
}: {
  kind: string;
  patientId: string;
  visitId?: string;
  source?: Row;
}) {
  const { t, lang, drafts, actor } = useApp();
  const doctorNote = kind === "note" && staffWorkspaceRole(actor) === "doctor";
  const draftKey =
    patientId +
    "|" +
    (visitId || "history") +
    "|" +
    kind +
    "|" +
    (source?.id || "new");
  const saved = drafts.current[draftKey];
  const original = parse(source?.body) || {};
  const postTask = original.postTask || {};
  const originalFields = Object.fromEntries(
    Object.entries({
      history: original.history,
      examination: original.examination,
      diagnosis: original.diagnosis,
      instructions: original.instructions,
      followupDate: original.targetDate || original.date,
      timeframe: original.timeframe,
      followupType: original.type,
      taskKind: postTask.kind,
      taskTitle: postTask.title,
      taskProductId: postTask.productId,
      taskQuantity: postTask.quantity,
      taskDoseAmount: postTask.doseAmount,
      taskDoseUnit: postTask.doseUnit,
      taskInstructions: postTask.instructions,
    })
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, String(value)]),
  );
  const [medicines, setMedicines] = useState<Row[]>(
    saved?.medicines ||
      original.medicines || [
        { name: "", amount: "", unit: "", schedule: "", duration: "" },
      ],
  );
  const [task, setTask] = useState(saved?.task ?? !!original.postTask);
  const assistantTaskChoice = (
    <label
      className={doctorNote ? "check clinical-assistant-task" : "check wide"}
    >
      <input
        type="checkbox"
        checked={task}
        onChange={(event) => setTask(event.target.checked)}
      />
      {lang === "ar" ? "طلب مهمة من المساعد" : "Request assistant task"}
    </label>
  );
  useEffect(() => {
    drafts.current[draftKey] = {
      fields: drafts.current[draftKey]?.fields || {},
      medicines,
      task,
    };
  }, [draftKey, medicines, task]);
  const stock = useResource<Row>(
    task &&
      ["clinical.write", "vaccinations.administer", "stock.manage"].some(
        (permission) => hasPermission(actor, permission),
      )
      ? "/staff/vaccine-options"
      : null,
  );
  return (
    <CommandForm
      editFirst={!!source}
      editKey={draftKey + ":" + source?.version}
      reset={false}
      className={kind === "note" ? "clinical-note-form" : ""}
      submitLabel={
        kind === "note"
          ? lang === "ar"
            ? "حفظ المسودة"
            : "Save draft"
          : undefined
      }
      submitIcon={doctorNote ? <Save size={21} /> : undefined}
      submitHint={
        doctorNote ? (
          <>
            <Info size={19} aria-hidden="true" />
            <span>
              {lang === "ar"
                ? "تُحفظ كمسودة قبل إنهاء الزيارة"
                : "Saved as a draft before completing the visit"}
            </span>
            {assistantTaskChoice}
          </>
        ) : undefined
      }
      draft={saved?.fields || originalFields}
      onDraft={(fields) => {
        drafts.current[draftKey] = { fields, medicines, task };
      }}
      onSubmit={async (v, form) => {
        let body: Row = {
          history: v.history,
          examination: v.examination,
          diagnosis: v.diagnosis,
          instructions: v.instructions,
        };
        if (kind === "prescription") {
          if (
            medicines.some(
              (m) =>
                !m.name || !(Number(m.amount) > 0) || !m.unit || !m.schedule,
            )
          )
            throw new Error(
              lang === "ar"
                ? "أدخل اسم كل دواء وجرعته وتكراره يدوياً"
                : "Enter every medicine name, dose and frequency manually",
            );
          body = {
            diagnosis: v.diagnosis,
            medicines: medicines.map((m) => ({
              ...m,
              amount: Number(m.amount),
            })),
            instructions: v.instructions,
          };
        }
        if (kind === "followup")
          body = {
            targetDate: v.followupDate || undefined,
            timeframe: v.timeframe || undefined,
            type: v.followupType,
            instructions: v.instructions,
          };
        if (task)
          body.postTask = {
            kind: v.taskKind,
            title: v.taskTitle,
            instructions: v.taskInstructions,
            ...(["vaccination", "vaccine", "administer_vaccine"].includes(
              v.taskKind,
            )
              ? {
                  productId: v.taskProductId,
                  quantity: Number(v.taskQuantity),
                  doseAmount: Number(v.taskDoseAmount),
                  doseUnit: v.taskDoseUnit,
                }
              : {}),
          };
        const result = await (source
          ? api(
              "/staff/records/" +
                source.id +
                (source.status === "draft" ? "" : "/amend"),
              source.status === "draft" ? "PUT" : "POST",
              {
                version: source.version,
                body,
                reason: v.reason,
              },
            )
          : api("/staff/records", "POST", {
              patientId,
              visitId: visitId || undefined,
              kind,
              body,
            }));
        delete drafts.current[draftKey];
        if (!source) {
          form.reset();
          setMedicines([
            { name: "", amount: "", unit: "", schedule: "", duration: "" },
          ]);
          setTask(false);
        }
        return result;
      }}
    >
      {kind === "note" && (
        <>
          {doctorNote ? (
            <ClinicalNoteField
              name="history"
              label={t("medicalHistory")}
              placeholder={
                lang === "ar"
                  ? "أدخل التاريخ المرضي وسبب الزيارة الحالية…"
                  : "Enter the history and reason for this visit…"
              }
              initialValue={(saved?.fields || originalFields).history}
              Icon={FileText}
            />
          ) : (
            <Field name="history" label={t("medicalHistory")} type="textarea" />
          )}
          {doctorNote ? (
            <ClinicalNoteField
              name="examination"
              label={t("examination")}
              placeholder={
                lang === "ar"
                  ? "أدخل نتائج الفحص السريري…"
                  : "Enter the clinical examination findings…"
              }
              initialValue={(saved?.fields || originalFields).examination}
              Icon={Stethoscope}
              required
            />
          ) : (
            <Field
              name="examination"
              label={t("examination")}
              type="textarea"
              required
            />
          )}
        </>
      )}
      {doctorNote ? (
        <ClinicalNoteField
          name="diagnosis"
          label={t("diagnosis")}
          placeholder={lang === "ar" ? "أدخل التشخيص…" : "Enter the diagnosis…"}
          initialValue={(saved?.fields || originalFields).diagnosis}
          Icon={FileText}
          list="praxisrx-diagnoses"
          required
        />
      ) : (
        <Field
          name="diagnosis"
          label={t("diagnosis")}
          list="praxisrx-diagnoses"
          required={kind !== "followup"}
        />
      )}
      {kind === "prescription" && (
        <div className="wide medicine-editor">
          {medicines.map((m, i) => (
            <div className="medicine-row" key={i}>
              {["name", "amount", "unit", "schedule", "duration"].map((k) => (
                <label className="field" key={k}>
                  <span>
                    {
                      (
                        {
                          name: t("name"),
                          amount:
                            lang === "ar" ? "الجرعة اليدوية" : "Manual dose",
                          unit: lang === "ar" ? "وحدة الجرعة" : "Dose unit",
                          schedule:
                            lang === "ar" ? "التكرار والجدول" : "Dose schedule",
                          duration: lang === "ar" ? "المدة" : "Duration",
                        } as Row
                      )[k]
                    }
                  </span>
                  <input
                    list={k === "name" ? "praxisrx-medications" : undefined}
                    value={m[k]}
                    type={k === "amount" ? "number" : "text"}
                    min={k === "amount" ? 0.0001 : undefined}
                    step="any"
                    required={["name", "amount", "unit", "schedule"].includes(
                      k,
                    )}
                    onChange={(e) =>
                      setMedicines(
                        medicines.map((x, index) =>
                          index === i ? { ...x, [k]: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
              ))}
              <button
                type="button"
                onClick={() =>
                  setMedicines(medicines.filter((_, j) => j !== i))
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setMedicines([
                ...medicines,
                { name: "", amount: "", unit: "", schedule: "", duration: "" },
              ])
            }
          >
            {t("new")} {lang === "ar" ? "دواء" : "medicine"}
          </button>
        </div>
      )}
      {kind === "followup" && (
        <>
          <Field
            name="followupType"
            label={lang === "ar" ? "نوع المتابعة" : "Follow-up type"}
            required
          />
          <Field name="followupDate" label={t("date")} type="date" />
          <Field
            name="timeframe"
            label={
              lang === "ar" ? "الفترة المحددة للمتابعة" : "Follow-up timeframe"
            }
            help={
              lang === "ar"
                ? "حدد تاريخاً أو فترة صريحة."
                : "Specify a date or an explicit timeframe."
            }
          />
        </>
      )}
      {doctorNote ? (
        <ClinicalNoteField
          name="instructions"
          label={lang === "ar" ? "التعليمات" : "Instructions"}
          placeholder={
            lang === "ar"
              ? "أدخل الخطة العلاجية والتعليمات الموجهة لولي الأمر…"
              : "Enter the treatment plan and guardian instructions…"
          }
          initialValue={(saved?.fields || originalFields).instructions}
          Icon={FileText}
        />
      ) : (
        <Field name="instructions" label={t("treatment")} type="textarea" />
      )}
      {!doctorNote && assistantTaskChoice}
      {task && (
        <>
          <Field
            name="taskKind"
            label={lang === "ar" ? "نوع المهمة" : "Task kind"}
            required
            options={["followup", "check", "procedure", "vaccination"].map(
              (x) => ({
                value: x,
                label: t(x),
              }),
            )}
          />
          <Field name="taskTitle" label={t("title")} required />
          <div className="wide callout">
            {lang === "ar"
              ? "عند اختيار التطعيم، سجّل المنتج والوحدات والجرعة المقصودة يدوياً"
              : "For vaccination tasks, manually specify product, stock units and intended dose"}
          </div>
          <Field
            name="taskProductId"
            label={t("productId")}
            options={list(stock.data?.products).map((p) => ({
              value: p.id,
              label: p.name,
            }))}
          />
          <Field
            name="taskQuantity"
            label={t("quantity")}
            type="number"
            min={1}
          />
          <Field
            name="taskDoseAmount"
            label={
              lang === "ar" ? "كمية الجرعة المقصودة" : "Intended dose amount"
            }
            type="number"
            min={0}
            step="any"
          />
          <Field
            name="taskDoseUnit"
            label={
              lang === "ar" ? "وحدة الجرعة المقصودة" : "Intended dose unit"
            }
          />
          <Field
            name="taskInstructions"
            label={t("notes")}
            type="textarea"
            required
          />
        </>
      )}
      {source && (
        <Field name="reason" label={t("reason")} type="textarea" required />
      )}
      {stock.error && <p>{stock.error}</p>}
    </CommandForm>
  );
}
function Record({
  record: r,
  guardian,
  artifacts = [],
}: {
  record: Row;
  guardian: boolean;
  artifacts?: Row[];
}) {
  const applicationWritable = useApplicationGate();
  const { t, lang, notify, actor } = useApp();
  const can = (permission: string) =>
    actor?.permissions.some((p) => p === "*" || p === permission);
  const [amend, setAmend] = useState(false);
  const [restrict, setRestrict] = useState(false);
  const [print, setPrint] = useState(false);
  const templates = useResource<Row[]>(print ? "/staff/print-templates" : null);
  const body = parse(r.body) || {};
  if (r.kind === "external_test_result")
    return body.externalResultId ? (
      <ExternalResultCard
        id={body.externalResultId}
        guardian={guardian}
        record={r}
      />
    ) : (
      <p role="alert">
        {lang === "ar" ? "النتيجة غير متاحة" : "External result unavailable"}
      </p>
    );
  return (
    <Card
      title={t(r.kind === "note" ? "clinicalNote" : r.kind)}
      aside={<Badge>{r.status}</Badge>}
    >
      <div className="record-meta">
        {date(field(r, "createdAt"), lang)}{" "}
        {field(r, "signedAt") && " · " + date(field(r, "signedAt"), lang)}
      </div>
      {artifacts.length > 0 && (
        <div className="row-actions">
          {artifacts.map((item) => (
            <button
              key={item.id}
              onClick={() =>
                download(
                  (guardian ? "/guardian" : "/staff") +
                    "/print-artifacts/" +
                    item.id,
                  "PraxisRX-record-" + item.id + ".pdf",
                ).catch((error) => notify(error.message, true))
              }
            >
              {lang === "ar" ? "تنزيل نسخة PDF صادرة" : "Download issued PDF"} ·{" "}
              {date(item.createdAt, lang)}
            </button>
          ))}
        </div>
      )}
      <PatientRecordBody record={r} legacy />
      {!guardian && (
        <div className="row-actions">
          {r.status === "draft" && (
            <>
              {can("clinical.write") && r.kind !== "test_result" && (
                <button
                  disabled={!applicationWritable("clinical")}
                  onClick={() => setAmend(!amend)}
                >
                  {lang === "ar" ? "مراجعة المسودة" : "Revise draft"}
                </button>
              )}
              {can("clinical.sign") && (
                <Action
                  path={"/staff/records/" + r.id + "/sign"}
                  body={{ version: r.version }}
                >
                  {lang === "ar" ? "توقيع السجل" : "Sign record"}
                </Action>
              )}
            </>
          )}
          {r.status === "signed" && (
            <>
              {can("clinical.write") && r.kind !== "test_result" && (
                <button
                  disabled={!applicationWritable("clinical")}
                  onClick={() => setAmend(!amend)}
                >
                  {lang === "ar" ? "إضافة تعديل موثق" : "Create amendment"}
                </button>
              )}
              {can("records.print") && (
                <button
                  disabled={!applicationWritable("documents")}
                  onClick={() => setPrint(!print)}
                >
                  {t("print")}
                </button>
              )}
            </>
          )}
          {can("clinical.restrict") && (
            <button
              disabled={!applicationWritable("clinical")}
              onClick={() => setRestrict(!restrict)}
            >
              {lang === "ar" ? "إدارة رؤية ولي الأمر" : "Guardian visibility"}
            </button>
          )}
        </div>
      )}
      {amend &&
        (r.kind.startsWith("vaccination") ? (
          <VaccineRevision record={r} />
        ) : r.kind === "longitudinal_history" ? (
          <ClinicalProfile patientId={field(r, "patientId")} revision={r} />
        ) : r.kind === "medical_examination" || r.kind === "diagnosis" ? (
          <EncounterDocumentation
            source={r}
            kind={r.kind}
            patientId={field(r, "patientId")}
            visitId={field(r, "visitId")}
          />
        ) : r.kind === "treatment_plan" ? (
          <TreatmentPlan
            source={r}
            patientId={field(r, "patientId")}
            visitId={field(r, "visitId")}
          />
        ) : r.kind === "prescription" ? (
          <PrescriptionComposer
            source={r}
            patientId={field(r, "patientId")}
            visitId={field(r, "visitId")}
          />
        ) : (
          <RecordComposer
            source={r}
            kind={r.kind}
            patientId={field(r, "patientId")}
            visitId={field(r, "visitId")}
          />
        ))}{" "}
      {restrict && (
        <CommandForm
          editFirst
          editKey={r.id + ":" + r.version}
          onSubmit={(v) =>
            api("/staff/records/" + r.id + "/restrict", "POST", {
              version: r.version,
              restricted: v.restricted === "true",
              reason: v.reason,
            })
          }
        >
          <Field
            name="restricted"
            defaultValue={String(!!r.restricted)}
            label={lang === "ar" ? "الرؤية" : "Visibility"}
            options={[
              {
                value: "true",
                label:
                  lang === "ar" ? "مقيد بقرار الطبيب" : "Restricted by doctor",
              },
              {
                value: "false",
                label:
                  lang === "ar"
                    ? "متاح لولي الأمر المتحقق"
                    : "Visible to verified guardian",
              },
            ]}
            required
          />
          <Field name="reason" label={t("reason")} required />
        </CommandForm>
      )}
      {print && (
        <ApplicationScope id="documents">
          <CommandForm
            submitLabel={t("print")}
            onSubmit={async (v) => {
              const artifact = await api(
                "/staff/records/" + r.id + "/print",
                "POST",
                { templateId: v.templateId },
              );
              await download(
                "/staff/print-artifacts/" + artifact.id,
                "prescription.pdf",
              );
              notify(artifact.hash);
            }}
          >
            <Field
              name="templateId"
              label={
                lang === "ar" ? "قالب الطباعة المنشور" : "Published template"
              }
              required
              options={(templates.data || [])
                .filter((x) => x.status === "published")
                .map((x) => ({ value: x.id, label: x.name }))}
            />
          </CommandForm>
        </ApplicationScope>
      )}
    </Card>
  );
}
function Tests({
  guardian,
  patientId,
  visitId,
  resource,
}: {
  guardian: boolean;
  patientId: string;
  visitId: string;
  resource: ReturnType<typeof useResource<Row[]>>;
}) {
  const { t, lang, actor } = useApp();
  const can = (p: string) =>
    !!actor?.permissions.some((x) => x === "*" || x === p);
  return (
    <>
      <State
        resource={resource}
        moreLabel={
          lang === "ar" ? "تحميل طلبات فحوص أقدم" : "Load older test orders"
        }
      >
        {(resource.data || []).map((test) => (
          <Card
            key={test.id}
            title={test.name}
            aside={<Badge>{test.status}</Badge>}
          >
            <p>{test.instructions}</p>
            {can("attachments.upload") && (
              <Attachments
                patientId={test.patientId || patientId}
                testOrderId={test.id}
                guardian={guardian}
              />
            )}
            {test.result && (
              <p className="preserve-lines">
                {parse(test.result)?.text || JSON.stringify(parse(test.result))}
              </p>
            )}
            {!guardian &&
              (test.status === "ordered"
                ? can("clinical.create") || can("results.create")
                : can("clinical.write") || can("results.capture")) &&
              test.status !== "cancelled" && (
                <CommandForm
                  editFirst={test.status !== "ordered"}
                  editKey={test.id + ":" + test.version}
                  onSubmit={(v) =>
                    api("/staff/test-orders/" + test.id + "/result", "POST", {
                      version: test.version,
                      result: { text: v.text },
                      reason: v.reason || undefined,
                    })
                  }
                >
                  <Field
                    name="text"
                    defaultValue={parse(test.result)?.text || ""}
                    label={
                      lang === "ar" ? "النتيجة المستلمة" : "Received result"
                    }
                    type="textarea"
                    required
                  />
                  {test.status !== "ordered" && (
                    <Field
                      name="reason"
                      label={
                        lang === "ar"
                          ? "سبب تصحيح النتيجة"
                          : "Result correction reason"
                      }
                      type="textarea"
                      required
                    />
                  )}
                </CommandForm>
              )}
            {!guardian &&
              can("clinical.sign") &&
              test.status === "resulted" && (
                <CommandForm
                  editFirst
                  editKey={test.id + ":" + test.version}
                  submitLabel={
                    lang === "ar"
                      ? "مراجعة واعتماد النتيجة"
                      : "Review and approve result"
                  }
                  onSubmit={(v) =>
                    api("/staff/test-orders/" + test.id + "/review", "POST", {
                      version: test.version,
                      restricted: v.restricted === "true",
                    })
                  }
                >
                  <Field
                    name="restricted"
                    label={lang === "ar" ? "رؤية النتيجة" : "Result visibility"}
                    defaultValue={String(!!test.restricted)}
                    options={[
                      {
                        value: "false",
                        label: lang === "ar" ? "متاحة" : "Visible",
                      },
                      {
                        value: "true",
                        label: lang === "ar" ? "مقيدة" : "Restricted",
                      },
                    ]}
                  />
                </CommandForm>
              )}
          </Card>
        ))}
        {!(resource.data || []).length && <Empty />}
      </State>
      {!guardian && can("clinical.create") && (
        <Card title={lang === "ar" ? "طلب فحص" : "Order test"}>
          <CommandForm
            onSubmit={(v) =>
              api("/staff/test-orders", "POST", {
                ...v,
                patientId,
                visitId: visitId || undefined,
              })
            }
          >
            <Field
              name="name"
              label={t("name")}
              required
              list="praxisrx-investigations"
            />
            <Field
              name="category"
              label={lang === "ar" ? "الفئة" : "Category"}
              required
              options={["laboratory", "imaging", "other"].map((x) => ({
                value: x,
                label: t(x),
              }))}
            />
            <Field name="instructions" label={t("notes")} type="textarea" />
          </CommandForm>
        </Card>
      )}
    </>
  );
}
export function Vaccination({
  patientId,
  visitId,
}: {
  patientId: string;
  visitId?: string;
}) {
  const { t, lang } = useApp();
  const [productId, setProduct] = useState("");
  const stock = useResource<Row>("/staff/vaccine-options");
  return (
    <Card title={t("vaccine")}>
      <State resource={stock}>
        <CommandForm
          onSubmit={(v) =>
            api("/staff/vaccinations", "POST", {
              patientId,
              visitId,
              productId: v.productId,
              containerId: v.containerId || undefined,
              quantity: Number(v.quantity),
              body: {
                site: v.site,
                route: v.route,
                doseAmount: Number(v.doseAmount),
                doseUnit: v.doseUnit,
                notes: v.notes,
              },
              discrepancyReason: v.discrepancyReason,
            })
          }
        >
          <Field
            name="productId"
            onValue={setProduct}
            label={lang === "ar" ? "التطعيم" : "Vaccine product"}
            required
            options={list(stock.data?.products).map((x) => ({
              value: x.id,
              label: x.name,
            }))}
          />
          <Field
            name="containerId"
            label={lang === "ar" ? "العبوة الفعلية" : "Actual container"}
            options={list(stock.data?.containers)
              .filter(
                (x) =>
                  x.productId === productId &&
                  !x.expired &&
                  !x.quarantined &&
                  x.balance > 0,
              )
              .map((x) => ({ value: x.id, label: x.id + " · " + x.balance }))}
          />
          <Field
            name="quantity"
            label={lang === "ar" ? "الوحدات المستهلكة" : "Units used"}
            type="number"
            min={1}
            required
          />
          <Field
            name="doseAmount"
            label={lang === "ar" ? "الجرعة المعطاة" : "Administered dose"}
            type="number"
            step="any"
            min={0.0001}
            required
          />
          <Field
            name="doseUnit"
            label={lang === "ar" ? "وحدة الجرعة" : "Dose unit"}
            required
          />
          <Field
            name="site"
            label={lang === "ar" ? "موضع الإعطاء" : "Administration site"}
            required
          />
          <Field
            name="route"
            label={lang === "ar" ? "طريقة الإعطاء" : "Administration route"}
            required
          />
          <Field name="notes" label={t("notes")} type="textarea" />
          <Field
            name="discrepancyReason"
            label={
              lang === "ar"
                ? "سبب فروق المخزون إن تعذر الخصم"
                : "Stock discrepancy reason if debit is unavailable"
            }
            type="textarea"
          />
        </CommandForm>
      </State>
    </Card>
  );
}
function TaskPatient({ task }: { task: Row }) {
  const { actor, lang, workflowContext } = useApp();
  const knownName =
    task.patientName ||
    (workflowContext?.patientId === task.patientId
      ? workflowContext?.patientName
      : "");
  const patient = useResource<Row>(
    !knownName && task.patientId && hasPermission(actor, "patients.read")
      ? "/staff/patients/" + task.patientId
      : null,
  );
  return (
    <p>
      <PatientName>
        {knownName ||
          patient.data?.name ||
          (lang === "ar"
            ? "ملف الطفل المرتبط بالمهمة"
            : "Patient file linked to this task")}
      </PatientName>
    </p>
  );
}
export function Tasks() {
  const { t, lang, actor, workflowContext } = useApp();
  const can = (permission: string) => hasPermission(actor, permission);
  const [history, setHistory] = useState(false);
  const [allPatients, setAllPatients] = useState(false);
  const query = new URLSearchParams({ limit: "25" });
  if (!history) query.set("status", "pending");
  if (!allPatients && workflowContext?.patientId)
    query.set("patientId", workflowContext.patientId);
  if (!allPatients && workflowContext?.visitId)
    query.set("visitId", workflowContext.visitId);
  const r = useResource<Row[]>(
    resourceAccess(actor, "tasks.manage")
      ? "/staff/tasks?" + query.toString()
      : null,
  );
  const stock = useResource<Row>(
    ["clinical.write", "vaccinations.administer", "stock.manage"].some(can)
      ? "/staff/vaccine-options"
      : null,
  );
  return (
    <>
      <div className="toolbar">
        <button
          className={!history ? "selected" : ""}
          onClick={() => setHistory(false)}
        >
          {lang === "ar" ? "تحتاج التنفيذ" : "Pending work"}
        </button>
        <button
          className={history ? "selected" : ""}
          onClick={() => setHistory(true)}
        >
          {lang === "ar" ? "سجل جميع المهام" : "All task history"}
        </button>
        {workflowContext?.patientId && (
          <button onClick={() => setAllPatients(!allPatients)}>
            {allPatients
              ? lang === "ar"
                ? "مهام الطفل المحدد"
                : "Selected child's tasks"
              : lang === "ar"
                ? "مهام جميع الأطفال"
                : "All children's tasks"}
          </button>
        )}
      </div>
      {!allPatients && workflowContext?.patientId && (
        <p className="callout">
          <PatientName>
            {workflowContext?.patientName || t("patient")}
          </PatientName>
          {workflowContext.visitId
            ? lang === "ar"
              ? " · أوامر هذه الزيارة"
              : " · Orders for this visit"
            : ""}
        </p>
      )}
      <State resource={r}>
        {(r.data || []).map((task) => (
          <Card
            title={task.title}
            key={task.id}
            aside={<Badge>{task.status}</Badge>}
          >
            <p>{parse(task.body)?.instructions}</p>
            <TaskPatient task={task} />
            {task.status === "pending" && (
              <TaskCompletion task={task} stock={stock.data || {}} />
            )}
          </Card>
        ))}
        {!(r.data || []).length && (
          <p className="callout">
            {history
              ? lang === "ar"
                ? "لا توجد مهام في هذا السجل."
                : "No tasks in this history."
              : lang === "ar"
                ? "لا توجد أوامر معلقة. تظهر المهمة هنا بعد اعتماد الطبيب لها."
                : "No pending orders. Tasks appear here once released by the doctor."}
          </p>
        )}
      </State>
    </>
  );
}

export function TaskCompletion({
  task,
  stock,
  allowComplete = true,
  requireReason = false,
  statusLabel,
  draft,
  onDraft,
}: {
  task: Row;
  stock: Row;
  allowComplete?: boolean;
  requireReason?: boolean;
  statusLabel?: (value: string) => string;
  draft?: Record<string, string>;
  onDraft?: (fields: Record<string, string>) => void;
}) {
  const { t, lang, actor } = useApp();
  const permittedStatuses = (
    allowComplete
      ? ["completed", "declined", "cancelled"]
      : ["declined", "cancelled"]
  ).filter((value) =>
    hasPermission(
      actor,
      value === "cancelled" ? "tasks.delete" : "tasks.manage",
    ),
  );
  const initialStatus = permittedStatuses.includes(draft?.status || "")
    ? draft!.status
    : permittedStatuses[0];
  const [status, setStatus] = useState(initialStatus);
  return (
    <CommandForm
      draft={draft && { ...draft, status: initialStatus }}
      onDraft={onDraft}
      onSubmit={(v) =>
        api("/staff/tasks/" + task.id + "/complete", "POST", {
          version: task.version,
          status: v.status,
          result: {
            text: v.text,
            site: v.site,
            route: v.route,
            dose: v.dose,
            ...(v.doseAmount
              ? {
                  doseAmount: Number(v.doseAmount),
                  doseUnit: v.doseUnit,
                }
              : {}),
          },
          reason: v.reason,
          containerId: v.containerId,
        })
      }
    >
      <Field
        name="status"
        label={t("status")}
        defaultValue={initialStatus}
        onValue={(value) => setStatus(value)}
        required
        options={permittedStatuses.map((x) => ({
          value: x,
          label: statusLabel ? statusLabel(x) : t(x),
        }))}
      />
      <Field
        name="text"
        label={lang === "ar" ? "توثيق التنفيذ" : "Completion record"}
        type="textarea"
        required
      />
      {["vaccine", "vaccination", "administer_vaccine"].includes(task.kind) &&
        status === "completed" && (
          <>
            <Field
              name="containerId"
              label={lang === "ar" ? "العبوة" : "Container"}
              help={
                lang === "ar"
                  ? "اختر العبوة الفعلية، أو سجّل سبب فرق المخزون"
                  : "Select actual container, or record a stock discrepancy reason"
              }
              options={list(stock.containers)
                .filter(
                  (x) =>
                    !x.expired &&
                    !x.quarantined &&
                    x.balance > 0 &&
                    x.productId === parse(task.body)?.productId,
                )
                .map((x) => ({ value: x.id, label: x.id }))}
            />
            <Field
              name="site"
              label={lang === "ar" ? "موضع الإعطاء" : "Site"}
              required
            />
            <Field
              name="route"
              label={lang === "ar" ? "طريقة الإعطاء" : "Route"}
              required
            />
            <Field
              name="doseAmount"
              label={
                lang === "ar"
                  ? "كمية الجرعة المعطاة"
                  : "Administered dose amount"
              }
              type="number"
              step="any"
              min={0}
              required
            />
            <Field
              name="doseUnit"
              label={
                lang === "ar" ? "وحدة الجرعة المعطاة" : "Administered dose unit"
              }
              required
            />
            <p className="wide callout">
              {lang === "ar" ? "أمر الطبيب" : "Doctor order"}:{" "}
              {parse(task.body)?.doseAmount} {parse(task.body)?.doseUnit} ·{" "}
              {t("quantity")}: {parse(task.body)?.quantity}
            </p>
          </>
        )}
      <Field
        name="reason"
        label={t("reason")}
        type="textarea"
        required={requireReason || status !== "completed"}
      />
    </CommandForm>
  );
}
