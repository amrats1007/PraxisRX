import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { orderedMeasurementEntries } from "./measurement-order";
import { useActiveWorkspaceRole } from "./active-workspace";
import { PatientRecordBody } from "./patient-record-card";
import { ApplicationScope, useApplicationGate } from "./application-access";
import { PatientName } from "./patient-name";
import { TreatmentPlan } from "./treatment-plan";
import { VisitResults } from "./visit-results";
import { ExternalResultCard } from "./external-result-form";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
} from "react";
import { ResourceLoadingBoundary } from "./resource-loading-boundary";
import {
  ResourceTransitionBoundary,
  useResourceTransition,
} from "./resource-transition";
import { HolidayDateField } from "./holiday-availability";
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  ClipboardPlus,
  FilePenLine,
  FileText,
  Pill,
  Stethoscope,
  Syringe,
} from "lucide-react";
import {
  ClinicalPatientSummary,
  EmptyClinicalPatientSummary,
} from "./clinical-patient-summary";
import {
  ClinicalInvestigations,
  TestRequestForm,
} from "./clinical-investigations";
import { ClinicalRoomList } from "./clinical-room-list";
import { PageHeading, workspacePageDescription } from "./page-heading";
import { ClinicalTabHistory } from "./clinical-tab-history";
import { MeasurementComparison } from "./measurement-comparison";
import { VisitIntake } from "./visit-intake";
import { GrowthPanel } from "./growth";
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
import {
  hasPermission,
  readWorkspaceLocation,
  workspacePageTitle,
} from "./workspace-model";
import {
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
  usePrepareResources,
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
          <Empty context="clinicalPatientResultsSelection" />
        </Card>
      )}
    </>
  );
}
export function Clinical({
  guardian = false,
  clinic,
}: {
  guardian?: boolean;
  clinic: Row;
}) {
  const doctor = useActiveWorkspaceRole() === "doctor" && !guardian;
  return doctor ? (
    <ResourceTransitionBoundary>
      <ClinicalWorkspace guardian={guardian} clinic={clinic} />
    </ResourceTransitionBoundary>
  ) : (
    <ClinicalWorkspace guardian={guardian} clinic={clinic} />
  );
}
function ClinicalWorkspace({
  guardian,
  clinic,
}: {
  guardian: boolean;
  clinic: Row;
}) {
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
  const role = useActiveWorkspaceRole();
  const doctor = !guardian && role === "doctor";
  const mayWriteClinical =
    !guardian && (can("clinical.create") || can("clinical.write"));
  const mayReadTests =
    guardian ||
    [
      "clinical.read",
      "clinical.write",
      "clinical.create",
      "clinical.delete",
      "results.read",
      "results.capture",
      "results.create",
    ].some(can);
  const [patientId, setPatient] = useState(workflowContext?.patientId || "");
  const resourceTransition = useResourceTransition();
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
      ]
    : [];
  const followupTabs = [
    ...(mayWriteClinical ? ["vaccine"] : []),
    ...(mayReadTests ? ["test"] : []),
    ...(mayWriteClinical ? ["prescription"] : []),
    ...(mayWriteClinical ? ["followup"] : []),
  ];
  const availableTabs = [...readTabs, ...documentationTabs, ...followupTabs];
  const [tab, setTab] = useState(availableTabs[0] || "records");
  const tabNavigation = useRef<HTMLElement>(null);
  const tabPanel = useRef<HTMLDivElement>(null);
  const patientPanels = useRef<HTMLDivElement>(null);
  const patientOverview = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panels = patientPanels.current;
    const overview = patientOverview.current;
    if (!doctor || !panels || !overview) return;
    const measure = () => {
      const height = overview.getBoundingClientRect().height;
      if (height)
        panels.style.setProperty(
          "--clinical-summary-panel-height",
          `${height}px`,
        );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(overview);
    return () => observer.disconnect();
  }, [doctor]);
  const [transitionHeight, setTransitionHeight] = useState<number>();
  const releaseTransitionHeight = useCallback(
    () => setTransitionHeight(undefined),
    [],
  );
  const selectTab = (key: string) => {
    if (key === tab && !resourceTransition.pending) return;
    // Prevent the page collapsing to a loading message between tab contents.
    // Paginated reads may finish after the Suspense transition commits; let
    // ResourceLoadingBoundary release the height once those reads settle too.
    resourceTransition.run(() => {
      setTransitionHeight(
        key === tab
          ? undefined
          : tabPanel.current?.getBoundingClientRect().height,
      );
      setTab(key);
    });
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
    // Explicit workflow selection takes precedence over live dashboard context.
    // The doctor's default selection comes from the displayed room list below.
    const context =
      workflowContext != null
        ? workflowContext
        : !guardian && !doctor
          ? clinicalContext
          : null;
    if (context || doctor) {
      const nextPatient = context?.patientId || "";
      const nextVisit = guardian ? "" : context?.visitId || "";
      if (nextPatient !== patientId || nextVisit !== visitId)
        resourceTransition.run(() => {
          setPatient(nextPatient);
          setVisit(nextVisit);
        });
    }
  }, [
    doctor,
    guardian,
    workflowContext?.patientId,
    workflowContext?.visitId,
    clinicalContext?.patientId,
    clinicalContext?.visitId,
  ]);
  const prefix = guardian ? "/guardian" : "/staff";
  const mayReadVisits =
    !guardian && (can("patients.read") || can("clinical.read"));
  const committedSelection = useRef("");
  const selectionKey = `${patientId}|${visitId}`;
  // These independent reads can start together before the first one suspends.
  usePrepareResources(
    doctor && patientId && committedSelection.current !== selectionKey
      ? [
          can("patients.read") ? "/staff/patients/" + patientId : null,
          mayReadVisits ? "/staff/visits?patientId=" + patientId : null,
          mayReadVisits && visitId
            ? "/staff/visits?id=" + encodeURIComponent(visitId)
            : null,
          mayReadTests
            ? "/staff/test-orders?patientId=" + patientId + "&limit=25"
            : null,
        ]
      : [],
  );
  useLayoutEffect(() => {
    committedSelection.current = selectionKey;
  }, [selectionKey]);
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
  const observedVisit = useRef<{ id: string; closed: boolean } | null>(null);
  // Older room reads must not restore a visit whose closure was already seen.
  const closedRoomVisits = useRef(new Set<string>());
  useLayoutEffect(() => {
    const previous = observedVisit.current;
    observedVisit.current =
      doctor && activeVisit
        ? { id: activeVisit.id, closed: activeVisit.lifecycle === "closed" }
        : null;
    // Clear an examination when its open visit closes. A closed visit opened
    // explicitly from history has no prior open selection and remains available.
    if (
      !doctor ||
      activeVisit?.lifecycle !== "closed" ||
      (!closedRoomVisits.current.has(activeVisit.id) &&
        (!previous || previous.id !== activeVisit.id || previous.closed))
    )
      return;
    closedRoomVisits.current.add(activeVisit.id);
    setPatient("");
    setVisit("");
    setTransitionHeight(undefined);
    updateWorkflowContext?.(null);
  }, [doctor, activeVisit?.id, activeVisit?.lifecycle, updateWorkflowContext]);
  const measurementDefinitions = useResource<Row>(
    !guardian &&
      !doctor &&
      activeVisit?.id &&
      (mayReadClinical || can("visits.intake.read") || can("visits.intake"))
      ? "/staff/reception/intake-settings"
      : null,
  );
  const roomWasEmpty = useRef(false);
  const selectRoomVisit = useCallback(
    (visit: Row) => {
      if (closedRoomVisits.current.has(visit.id)) return;
      if (
        visit.patientId === patientId &&
        visit.id === visitId &&
        !resourceTransition.pending
      )
        return;
      resourceTransition.run(() => {
        // Returning to the committed patient cancels the pending selection and
        // keeps the loading boundary's key unchanged, so release here instead.
        setTransitionHeight(
          visit.patientId === patientId && visit.id === visitId
            ? undefined
            : tabPanel.current?.getBoundingClientRect().height,
        );
        setPatient(visit.patientId);
        setVisit(visit.id);
        updateWorkflowContext?.({
          patientId: visit.patientId,
          patientName: visit.patientName,
          visitId: visit.id,
        });
      });
    },
    [
      patientId,
      visitId,
      resourceTransition.pending,
      resourceTransition.run,
      updateWorkflowContext,
    ],
  );
  useEffect(() => {
    if (
      !doctor ||
      !mayReadVisits ||
      resourceTransition.pending ||
      roomVisits.loading ||
      roomVisits.fetching ||
      roomVisits.error ||
      !roomVisits.data ||
      (workflowContext?.patientId &&
        (workflowContext.patientId !== patientId ||
          workflowContext.visitId !== visitId))
    )
      return;
    const available = roomVisits.data.filter(
      (visit) =>
        visit.status === "in_room" &&
        visit.lifecycle !== "closed" &&
        !closedRoomVisits.current.has(visit.id) &&
        visit.id &&
        visit.patientId,
    );
    const first = available[0];
    if (!first) {
      roomWasEmpty.current = true;
      return;
    }
    const unselected =
      !patientId &&
      !visitId &&
      !workflowContext?.patientId &&
      !workflowContext?.visitId;
    const arrivedAfterEmpty =
      roomWasEmpty.current && !available.some((visit) => visit.id === visitId);
    roomWasEmpty.current = false;
    if (unselected || arrivedAfterEmpty) selectRoomVisit(first);
  }, [
    doctor,
    mayReadVisits,
    patientId,
    visitId,
    workflowContext?.patientId,
    workflowContext?.visitId,
    resourceTransition.pending,
    roomVisits.data,
    roomVisits.loading,
    roomVisits.fetching,
    roomVisits.error,
    selectRoomVisit,
  ]);
  const intakeDraftKey = "clinical-intake:" + patientId + "|" + visitId;
  const [comparisonRevision, setComparisonRevision] = useState(0);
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
          (Object.values(draft.fields).some((value) => value.trim() !== "") ||
            draft.medicines.some((medicine) =>
              Object.values(medicine).some(
                (value) => String(value || "").trim() !== "",
              ),
            )),
      )
    );
  };
  const records = useResource<Row[]>(
    patientId && mayReadClinical && tab === "records"
      ? prefix + "/records?patientId=" + patientId + "&limit=25"
      : null,
  );
  const issued = useResource<Row[]>(
    patientId &&
      tab === "records" &&
      (guardian || can("clinical.read") || can("records.read"))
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
              ? "القياسات والعلامات الحيوية"
              : "Measurements and vital signs"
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
                          ? "الفحوصات"
                          : "Tests"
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
          <div className="clinical-page-heading">
            <PageHeading
              title={workspacePageTitle(readWorkspaceLocation().page, lang, t)}
              description={workspacePageDescription("clinical", lang)}
              Icon={ClipboardPlus}
            />
          </div>
        )}
        {doctor && (
          <div ref={patientPanels} className="clinical-patient-panels">
            <ClinicalRoomList
              resource={roomVisits}
              visitTypes={clinic.visitTypes || []}
              selectedVisitId={visitId}
              onSelect={selectRoomVisit}
              hasUnsaved={(v) => hasUnsavedVisitDrafts(v.patientId, v.id)}
            />
            <div
              ref={patientOverview}
              className="clinical-overview"
              inert={resourceTransition.pending || undefined}
            >
              {patientId ? (
                <ClinicalPatientSummary
                  key={patientId + "|" + visitId}
                  patientId={patientId}
                  visit={activeVisit}
                  birthDate={
                    selectedPatient.data
                      ? selectedPatient.data.dob || ""
                      : activeVisit?.patientDob
                  }
                  visitHistory={visitHistory}
                  tests={tests}
                />
              ) : (
                <EmptyClinicalPatientSummary />
              )}
            </div>
          </div>
        )}
        {doctor && activeVisit?.lifecycle === "closed" && (
          <div className="callout clinical-context" aria-live="polite">
            <strong>{lang === "ar" ? "زيارة مغلقة" : "Closed visit"}</strong>
            <span>{field(activeVisit, "patientName")}</span>
            <span>{date(activeVisit.arrivedAt, lang)}</span>
            <Badge>{activeVisit.status}</Badge>
            <small>
              {lang === "ar"
                ? "تُحفظ التعديلات على هذه الزيارة الأصلية في السجل الطبي."
                : "Changes are saved to this original visit in the medical history."}
            </small>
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
                  lang === "ar" ? "تحميل مرضى إضافيين" : "Load more patients"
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
                ? "المسودة مرتبطة بهذا المريض وهذه الزيارة."
                : "Drafts are bound to this patient and visit."}
            </small>
            {activeVisit && (
              <span>
                <Badge>{activeVisit.status}</Badge>
                <span>
                  {activeVisit.lifecycle === "closed"
                    ? lang === "ar"
                      ? "زيارة مغلقة"
                      : "Closed visit"
                    : lang === "ar"
                      ? "زيارة مفتوحة"
                      : "Open visit"}
                </span>
              </span>
            )}
            {activeVisit &&
              (activeVisit.chiefComplaint ||
                parse(activeVisit.observations)) && (
                <p>
                  {activeVisit.chiefComplaint}
                  {orderedMeasurementEntries(
                    Object.entries(parse(activeVisit.observations) || {}),
                    measurementDefinitions.data?.fields || [],
                  ).map(([key, observation]) => (
                    <span key={key}>
                      {" "}
                      · {t(key)}: {(observation as Row)?.value}{" "}
                      {(observation as Row)?.unit}
                    </span>
                  ))}
                </p>
              )}
          </div>
        )}
        {guardian && <p className="callout">{t("savedRecordsVisible")}</p>}
        {!patientId && !doctor ? (
          <Card>
            <Empty context="clinicalPatientSelection" />
          </Card>
        ) : (
          <div className={guardian ? undefined : "clinical-tabbed-surface"}>
            <nav
              ref={tabNavigation}
              className={guardian ? "tabs" : "tabs clinical-workflow-tabs"}
              aria-label={
                lang === "ar" ? "أقسام رعاية المريض" : "Patient care sections"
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
              showLoadingText={false}
            >
              <div
                ref={tabPanel}
                id={!guardian ? "clinical-tab-panel" : undefined}
                className={guardian ? undefined : "clinical-tab-content"}
                aria-busy={
                  resourceTransition.pending || transitionHeight !== undefined
                }
                inert={resourceTransition.pending || undefined}
                style={
                  transitionHeight === undefined
                    ? undefined
                    : { minHeight: transitionHeight }
                }
              >
                {!patientId ? (
                  <div className="clinical-empty-tab-panel" />
                ) : (
                  <>
                    {doctor && mayReadClinical && tab === "visitIntake" && (
                      <Card className="clinical-intake-card">
                        {visitId ? (
                          <MeasurementComparison
                            patientId={patientId}
                            patientName={
                              patientOptions.find(
                                (patient) => patient.id === patientId,
                              )?.name || activeVisit?.patientName
                            }
                            visit={activeVisit}
                            draftKey={intakeDraftKey}
                            revision={comparisonRevision}
                          >
                            <VisitIntake
                              key={patientId + "|" + visitId}
                              visitId={visitId}
                              draftKey={intakeDraftKey}
                              clinical
                              clinicalSection="measurements"
                              onSaved={() =>
                                setComparisonRevision((value) => value + 1)
                              }
                            />
                          </MeasurementComparison>
                        ) : (
                          <p className="muted">
                            {lang === "ar"
                              ? "اختر زيارة لعرض القياسات والعلامات الحيوية المسجلة بها."
                              : "Select a visit to view its measurements and vital signs."}
                          </p>
                        )}
                      </Card>
                    )}
                    {doctor && mayReadClinical && tab === "growth" && (
                      <GrowthPanel
                        key={patientId}
                        patientId={patientId}
                        patient={patientOptions.find((p) => p.id === patientId)}
                        visit={activeVisit}
                      />
                    )}
                    {mayReadClinical && tab === "records" && (
                      <State
                        resource={records}
                        moreLabel={
                          lang === "ar"
                            ? "تحميل سجلات أقدم"
                            : "Load older records"
                        }
                      >
                        <div className="timeline">
                          {!(records.data || []).length &&
                            (guardian ? (
                              <Empty context="guardianAvailableClinicalRecords" />
                            ) : (
                              <div
                                data-empty-state="true"
                                className="empty clinical-records-empty"
                              >
                                <span>
                                  <FileText size={30} aria-hidden="true" />
                                </span>
                                {emptyDataText(
                                  lang === "ar",
                                  "clinicalPatientRecords",
                                )}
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
                          submitAction="download"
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
                        key={patientId + "|" + visitId}
                        patientId={patientId}
                        visitId={visitId}
                        guardian={guardian}
                      />
                    )}
                    {doctor &&
                      mayReadClinical &&
                      tab === "diagnosis" &&
                      visitId && (
                        <Card className="clinical-intake-card clinical-complaint-card">
                          <VisitIntake
                            key={patientId + "|" + visitId + "|complaint"}
                            visitId={visitId}
                            draftKey={intakeDraftKey}
                            clinical
                            clinicalSection="complaint"
                          />
                        </Card>
                      )}
                    {doctor &&
                      (mayReadClinical || mayWriteClinical) &&
                      ["medicalExamination", "diagnosis"].includes(tab) &&
                      (visitId ? (
                        <EncounterDocumentation
                          showTitle={tab === "diagnosis"}
                          sectionHeading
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
                        visits={visits}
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
                        <FollowupDocumentation
                          key={patientId + "|" + visitId + "|" + tab}
                          patientId={patientId}
                          visitId={visitId}
                        />
                      </Card>
                    )}
                    {mayWriteClinical && tab === "vaccine" && (
                      <>
                        <VaccineDocumentation
                          showTitle={false}
                          patientName={
                            selectedPatient.data?.name ||
                            activeVisit?.patientName ||
                            ""
                          }
                          patientNumber={
                            selectedPatient.data?.patientNumber ||
                            activeVisit?.patientNumber
                          }
                          key={"documentation|" + patientId + "|" + visitId}
                          patientId={patientId}
                          visitId={visitId}
                          birthDate={
                            selectedPatient.data
                              ? selectedPatient.data.dob || ""
                              : activeVisit?.patientDob
                          }
                        />
                      </>
                    )}{" "}
                    {doctor &&
                      mayReadClinical &&
                      visitId &&
                      tab !== "growth" &&
                      tab !== "vaccine" && (
                        <ClinicalTabHistory
                          key={
                            "history|" + patientId + "|" + visitId + "|" + tab
                          }
                          patientId={patientId}
                          currentVisit={activeVisit || { id: visitId }}
                          tab={tab}
                          visits={visits}
                          visitResource={visitHistory}
                          ordersResource={tests}
                        />
                      )}
                  </>
                )}
              </div>
            </ResourceLoadingBoundary>
          </div>
        )}
      </div>
    </ApplicationScope>
  );
}
function FollowupDocumentation({
  patientId,
  visitId,
}: {
  patientId: string;
  visitId?: string;
}) {
  const { actor } = useApp();
  const records = useResource<Row[]>(
    hasPermission(actor, "clinical.read")
      ? `/staff/records?patientId=${encodeURIComponent(patientId)}&visitId=${encodeURIComponent(visitId || "")}&kind=followup&limit=25`
      : null,
  );
  const [saved, setSaved] = useState<Row | null>(null);
  const listed = records.data?.find(
    (record) =>
      record.status !== "superseded" &&
      (record.visitId || "") === (visitId || ""),
  );
  const current = !saved
    ? listed
    : !listed
      ? saved
      : listed.id === saved.id
        ? Number(listed.version) > Number(saved.version)
          ? listed
          : saved
        : listed.sourceId === saved.id
          ? listed
          : saved.sourceId === listed.id
            ? saved
            : String(listed.createdAt || "") > String(saved.createdAt || "")
              ? listed
              : saved;
  return (
    <State resource={records}>
      <RecordComposer
        key={`${current?.id || "new"}:${current?.version || 0}`}
        kind="followup"
        patientId={patientId}
        visitId={visitId}
        source={current}
        onSaved={setSaved}
      />
    </State>
  );
}
function RecordComposer({
  kind,
  patientId,
  visitId,
  source,
  onSaved,
}: {
  kind: string;
  patientId: string;
  visitId?: string;
  source?: Row;
  onSaved?: (record: Row) => void;
}) {
  const { t, lang, drafts, actor } = useApp();
  const role = useActiveWorkspaceRole();
  const doctorNote = kind === "note" && role === "doctor";
  const clinic = useResource<Row>(
    kind === "followup" ? "/public/clinic" : null,
  );
  const visitTypes = list(clinic.data?.visitTypes).filter(
    (type) => type.enabled !== false && type.doctorFollowup === true,
  );
  const original = parse(source?.body) || {};
  const unavailableOriginalType =
    kind === "followup" &&
    !!original.type &&
    !visitTypes.some((type) => type.id === original.type);
  const visitTypeOptions = visitTypes.map((type) => ({
    value: type.id,
    label:
      (lang === "ar"
        ? type.nameAr || type.nameEn
        : type.nameEn || type.nameAr) || type.id,
    disabled: false,
  }));
  if (unavailableOriginalType)
    visitTypeOptions.unshift({
      value: original.type,
      label:
        (lang === "ar"
          ? original.typeNameAr || original.typeNameEn
          : original.typeNameEn || original.typeNameAr) || original.type,
      disabled: true,
    });
  const draftKey =
    patientId +
    "|" +
    (visitId || "history") +
    "|" +
    kind +
    "|" +
    (source?.id || "new");
  const saved = drafts.current[draftKey];
  const originalFields = Object.fromEntries(
    Object.entries({
      history: original.history,
      examination: original.examination,
      diagnosis: original.diagnosis,
      instructions: original.instructions,
      followupDate: original.targetDate || original.date,
      timeframe: original.timeframe,
      followupType: original.type,
      followupNotes: original.notes,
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
  useEffect(() => {
    drafts.current[draftKey] = {
      fields:
        drafts.current[draftKey]?.fields ||
        (kind === "followup" ? originalFields : {}),
      medicines,
    };
  }, [draftKey, medicines]);
  if (kind === "followup" && (clinic.loading || clinic.error))
    return <State resource={clinic}>{null}</State>;
  return (
    <CommandForm
      submitAction="save"
      disabled={kind === "followup" && !visitTypes.length}
      editFirst={!!source}
      editKey={draftKey + ":" + source?.version}
      reset={false}
      className={kind === "note" ? "clinical-note-form" : ""}
      submitLabel={t("save")}
      draft={
        kind === "followup"
          ? { ...originalFields, ...saved?.fields }
          : saved?.fields || originalFields
      }
      onDraft={(fields) => {
        drafts.current[draftKey] = { fields, medicines };
      }}
      onCancel={() => {
        delete drafts.current[draftKey];
        setMedicines(
          original.medicines || [
            { name: "", amount: "", unit: "", schedule: "", duration: "" },
          ],
        );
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
        if (kind === "followup") {
          const visitType = visitTypes.find(
            (type) => type.id === v.followupType,
          );
          if (!visitType)
            throw new Error(
              lang === "ar"
                ? "اختر نوع زيارة متاحًا لمتابعة الطبيب"
                : "Choose a visit type available for doctor follow-up",
            );
          body = {
            ...original,
            targetDate: v.followupDate,
            type: visitType.id,
            typeNameAr: visitType.nameAr || visitType.nameEn || visitType.id,
            typeNameEn: visitType.nameEn || visitType.nameAr || visitType.id,
            notes: v.followupNotes || undefined,
          };
        }
        const result = await (source
          ? api("/staff/records/" + source.id, "PUT", {
              version: source.version,
              body,
              reason:
                v.reason ||
                (kind === "followup" && onSaved
                  ? lang === "ar"
                    ? "تحديث المتابعة"
                    : "Update follow-up"
                  : undefined),
            })
          : api("/staff/records", "POST", {
              patientId,
              visitId: visitId || undefined,
              kind,
              body,
            }));
        delete drafts.current[draftKey];
        onSaved?.(result);
        if (!source && kind !== "followup") {
          form.reset();
          setMedicines([
            { name: "", amount: "", unit: "", schedule: "", duration: "" },
          ]);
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
      ) : kind !== "followup" ? (
        <Field
          name="diagnosis"
          label={t("diagnosis")}
          list="praxisrx-diagnoses"
          required
        />
      ) : null}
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
                    <RequiredMark
                      required={["name", "amount", "unit", "schedule"].includes(
                        k,
                      )}
                    />
                  </span>
                  <input
                    aria-label={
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
                    placeholder={fieldPlaceholder(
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
                      )[k],
                      k === "amount" ? "number" : "text",
                    )}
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
            label={t("visitType")}
            options={visitTypeOptions}
            help={
              unavailableOriginalType
                ? lang === "ar"
                  ? "النوع المحفوظ غير متاح لمتابعة الطبيب. اختر نوعًا آخر عند التعديل."
                  : "The saved type is no longer available for doctor follow-up. Choose another type when editing."
                : undefined
            }
            required
          />
          <HolidayDateField
            action="followupBooking"
            name="followupDate"
            label={t("date")}
            defaultValue={(saved?.fields || originalFields).followupDate || ""}
            warningOnly
            futureOnly
            required
          />
          <Field
            name="followupNotes"
            label={t("notes")}
            type="textarea"
            defaultValue={(saved?.fields || originalFields).followupNotes || ""}
          />
          {!visitTypes.length && (
            <p data-empty-state="true" className="wide muted" role="status">
              {emptyDataText(lang === "ar", "clinicalFollowupTypes")}
            </p>
          )}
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
      ) : kind !== "followup" ? (
        <Field name="instructions" label={t("treatment")} type="textarea" />
      ) : null}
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
  const [print, setPrint] = useState(false);
  const templates = useResource<Row[]>(print ? "/staff/print-templates" : null);
  const body = parse(r.body) || {};
  if (r.kind === "external_test_result")
    return body.externalResultId ? (
      <ExternalResultCard id={body.externalResultId} guardian={guardian} />
    ) : (
      <p role="alert">
        {lang === "ar" ? "النتيجة غير متاحة" : "External result unavailable"}
      </p>
    );
  return (
    <Card title={t(r.kind === "note" ? "clinicalNote" : r.kind)}>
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
          {r.status === "saved" && (
            <>
              {can("clinical.write") && r.kind !== "test_result" && (
                <ActionButton
                  action="edit"
                  disabled={!applicationWritable("clinical")}
                  onClick={() => setAmend(!amend)}
                >
                  {t("edit")}
                </ActionButton>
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
      {print && (
        <ApplicationScope id="documents">
          <CommandForm
            submitAction="print"
            submitLabel={t("print")}
            onSubmit={async (v) => {
              const artifact = await api(
                "/staff/records/" + r.id + "/print",
                "POST",
                { templateId: v.templateId, version: r.version },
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
  visits,
}: {
  guardian: boolean;
  patientId: string;
  visitId: string;
  resource: ReturnType<typeof useResource<Row[]>>;
  visits: Row[];
}) {
  const { t, lang, actor } = useApp();
  const can = (p: string) =>
    !!actor?.permissions.some((x) => x === "*" || x === p);
  const role = useActiveWorkspaceRole();
  if (!guardian && role === "doctor")
    return (
      <ClinicalInvestigations
        key={patientId + "|" + visitId}
        patientId={patientId}
        visitId={visitId}
        orders={resource}
        visits={visits}
      />
    );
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
            {(guardian ||
              can("clinical.read") ||
              can("results.read") ||
              can("results.create") ||
              can("results.capture") ||
              can("attachments.upload")) && (
              <Attachments
                patientId={test.patientId || patientId}
                testOrderId={test.id}
                guardian={guardian}
                readOnly={
                  guardian ||
                  !can("attachments.upload") ||
                  test.status === "resulted"
                }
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
                </CommandForm>
              )}
          </Card>
        ))}
        {!(resource.data || []).length && (
          <Empty
            context={
              guardian
                ? "guardianAvailableTestResults"
                : "clinicalPatientTestOrders"
            }
          />
        )}
      </State>
      {!guardian && <TestRequestForm patientId={patientId} visitId={visitId} />}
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
