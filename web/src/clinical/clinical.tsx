import { ActionButton } from "../shared/action-button";
import { fileDate } from "../patients/patient-file-date";
import { visitDateValue } from "../visits/visit-date";
import { RequiredMark } from "../shared/required-mark";
import {
  guardianFeatureAccess,
  guardianPageAccess,
} from "../guardian/guardian-permissions";
import {
  GuardianPatientSummary,
  GuardianSelectionEmpty,
} from "../guardian/guardian-patient-context";
import { GuardianTestResult } from "../investigations/guardian-test-result";
import { ClinicalTimelineExport } from "./clinical-timeline-export";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { emptyDataText } from "../shared/i18n";
import { orderedMeasurementEntries } from "../measurements/measurement-order";
import { measurementUnitLabel } from "../measurements/measurement-units";
import { useActiveWorkspaceRole } from "../workspaces/active-workspace";
import { PatientRecordBody } from "../patients/patient-record-card";
import { ApplicationScope, useApplicationGate } from "../access/application-access";
import { PatientName } from "../patients/patient-name";
import { TreatmentPlan } from "../treatment-plans/treatment-plan";
import { VisitResults } from "../investigations/visit-results";
import { ExternalResultCard } from "../investigations/external-result-form";
import { resultText } from "../investigations/result-content";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
} from "react";
import { ResourceLoadingBoundary } from "../shared/resource-loading-boundary";
import { PageModuleLoading } from "../shared/page-module-boundary";
import {
  ResourceTransitionBoundary,
  useResourceTransition,
} from "../shared/resource-transition";
import { HolidayDateField } from "../scheduling/holiday-availability";
import {
  BarChart3,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  ClipboardPlus,
  FilePenLine,
  FileText,
  Pill,
  Stethoscope,
  Syringe,
  UsersRound,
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
import { useDeviceClass, useFingerInput } from "../shared/device-class";
import Modal from "../shared/modal";
import { PageHeading, workspacePageDescription } from "../shared/page-heading";
import { ClinicalTabHistory } from "./clinical-tab-history";
import {
  ClinicalHistoryTimeline,
  ClinicalHistoryTimelineEntry,
} from "./clinical-history-timeline";
import {
  clinicVaccinationKinds,
  isClinicVaccination,
} from "../vaccination/vaccination-model";
import { PatientFileClinical } from "../patients/patient-file-clinical";
import { VaccinationRecordDetails } from "../vaccination/vaccination-record-details";
import "../vaccination/vaccination.css";
import { MeasurementComparison } from "../measurements/measurement-comparison";
import { VisitIntake } from "../visits/visit-intake";
import { GrowthPanel } from "../growth/growth";
import "./clinical-intake.css";
import { ClinicalNoteField } from "./clinical-note-field";
import { EncounterDocumentation } from "./encounter-documentation";
import { CustomTabDocumentation } from "./custom-tab-documentation";
import {
  builtinClinicalTabs,
  customClinicalTabKind,
  customTabRecordTitle,
  initialClinicalTab,
  isCustomClinicalTabKind,
  resolveClinicalTabs,
  type ClinicalTabsSetting,
} from "./clinical-tabs-model";
import { PrescriptionComposer } from "../prescriptions/prescription-composer";
import { ClinicalDatalists } from "./clinical-master";
import { Attachments } from "../messages/communication";
import {
  ClinicalProfile,
  VaccineDocumentation,
  ProfileSummary,
  VaccineRevision,
} from "./clinical-history";
import { api, download, field, list, children, parse, type Row } from "../shared/api";
import { isTreatmentPlanLayout } from "../prescriptions/print-template-purpose";
import {
  hasPermission,
  readWorkspaceLocation,
  workspacePageTitle,
} from "../workspaces/workspace-model";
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
} from "../shared/ui";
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
type GuardianRecordsResources = {
  guardianPatients?: ReturnType<typeof useResource<Row>>;
  guardianVisitHistory?: {
    patientId: string;
    visits: ReturnType<typeof useResource<Row[]>>;
  };
};

export function Clinical({
  guardian = false,
  clinic,
  hidden = false,
  guardianPatients,
  guardianVisitHistory,
}: {
  guardian?: boolean;
  clinic: Row;
  hidden?: boolean;
} & GuardianRecordsResources) {
  const doctor = useActiveWorkspaceRole() === "doctor" && !guardian;
  return doctor ? (
    // Show the workspace frame immediately; later patient/tab changes still
    // prepare their data together without replacing the displayed forms.
    <ResourceTransitionBoundary prepareInitial={false}>
      <ClinicalWorkspace guardian={guardian} clinic={clinic} hidden={hidden} />
    </ResourceTransitionBoundary>
  ) : (
    <ClinicalWorkspace
      guardian={guardian}
      clinic={clinic}
      hidden={hidden}
      guardianPatients={guardianPatients}
      guardianVisitHistory={guardianVisitHistory}
    />
  );
}
function ClinicalWorkspace({
  guardian,
  clinic,
  hidden,
  guardianPatients,
  guardianVisitHistory,
}: {
  guardian: boolean;
  clinic: Row;
  hidden: boolean;
} & GuardianRecordsResources) {
  const {
    t,
    lang,
    clinicalContext,
    workspaceLocation,
    workflowContext,
    updateWorkflowContext,
    actor,
    drafts,
    receptionDrafts,
    notify,
    online,
    changed,
    navigate,
  } = useApp();
  const can = (permission: string) =>
    actor?.permissions.some((p) => p === "*" || p === permission);
  const mayReadClinical = guardian || can("clinical.read");
  // Guardians open records from a patient's button on the patients page; only
  // a role without that page keeps an in-page picker so records stay reachable.
  const guardianPicksFromPatientsPage =
    guardian && Boolean(navigate) && guardianPageAccess(actor, "children");
  const mayReadDocuments =
    !guardian || guardianFeatureAccess(actor, "guardian-documents");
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
  const readTabs =
    mayReadClinical && !guardian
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
  // Guardians read every visit's records in their own fixed order.
  const followupTabs = guardian
    ? [
        "prescription",
        "treatmentPlan",
        ...(mayReadTests ? ["test"] : []),
        "vaccine",
        "followup",
      ]
    : [
        ...(mayWriteClinical ? ["vaccine"] : []),
        ...(mayReadTests ? ["test"] : []),
        ...(mayWriteClinical ? ["prescription", "followup"] : []),
      ];
  const baseTabs = [...readTabs, ...documentationTabs, ...followupTabs];
  const mayUseCustomTabs = !guardian && (mayReadClinical || mayWriteClinical);
  // The administrator's layout orders, renames and hides tabs for every user;
  // permissions still decide which built-in tabs this user may open.
  const tabCatalog = useResource<Row>(
    mayUseCustomTabs ? "/staff/clinical-master-data" : null,
  );
  const [tabLayout, setTabLayout] = useState<{
    value?: ClinicalTabsSetting;
  } | null>(null);
  useEffect(() => {
    if (tabCatalog.data)
      setTabLayout({ value: tabCatalog.data.value?.clinicalTabs });
  }, [tabCatalog.data]);
  const tabsReady = !mayUseCustomTabs || !!tabLayout || !!tabCatalog.error;
  const resolvedTabs = mayUseCustomTabs
    ? resolveClinicalTabs(tabLayout?.value, baseTabs, true)
    : [];
  const availableTabs = !mayUseCustomTabs
    ? baseTabs
    : tabsReady
      ? resolvedTabs.map((item) => item.id)
      : [];
  const preferredTab = mayUseCustomTabs
    ? initialClinicalTab(tabLayout?.value, resolvedTabs)
    : availableTabs[0];
  const [tab, setTab] = useState(preferredTab || "records");
  const [guardianVisiblePanel, setGuardianVisiblePanel] = useState<{
    patientId: string;
    tab: string;
  }>();
  const guardianVisibleTab =
    guardianVisiblePanel?.patientId === patientId
      ? guardianVisiblePanel?.tab
      : undefined;
  const guardianTabsToRender =
    guardianVisibleTab && guardianVisibleTab !== tab
      ? [guardianVisibleTab, tab]
      : [tab];
  const guardianVisits =
    guardianVisitHistory?.patientId === patientId
      ? guardianVisitHistory?.visits
      : undefined;
  const customTab = resolvedTabs.find((item) => item.custom && item.id === tab);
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
    if (guardian) {
      setTab(key);
      return;
    }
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
  const appliedDefaultTab = useRef(!mayUseCustomTabs);
  useEffect(() => {
    if (!tabsReady) return;
    if (!appliedDefaultTab.current) {
      // Open the administrator's default tab once the layout first arrives.
      appliedDefaultTab.current = true;
      if (preferredTab && preferredTab !== tab) setTab(preferredTab);
      return;
    }
    if (!availableTabs.includes(tab))
      setTab(preferredTab || availableTabs[0] || "records");
  }, [tabsReady, availableTabs.join("|"), preferredTab, tab]);
  useEffect(() => {
    const nav = tabNavigation.current;
    const active = nav?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (hidden || guardian || !nav || !active) return;
    const rail = nav.getBoundingClientRect();
    const selected = active.getBoundingClientRect();
    const offset =
      selected.left < rail.left
        ? selected.left - rail.left
        : selected.right > rail.right
          ? selected.right - rail.right
          : 0;
    if (offset) nav.scrollBy({ left: offset, behavior: "instant" });
  }, [hidden, guardian, patientId, availableTabs.join("|"), tab]);
  useEffect(() => {
    // Explicit workflow selection takes precedence over live dashboard context.
    // The doctor's default selection comes from the displayed room list below.
    const context =
      workflowContext != null
        ? workflowContext
        : !guardian && !doctor
          ? clinicalContext
          : null;
    if (context || doctor || guardian) {
      const nextPatient = context?.patientId || "";
      const nextVisit = guardian ? "" : context?.visitId || "";
      if (nextPatient !== patientId || nextVisit !== visitId)
        resourceTransition.run(() => {
          if (guardian && nextPatient !== patientId)
            setGuardianVisiblePanel(undefined);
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
  // Prepare exact identities together; complete history reads paginate separately.
  usePrepareResources(
    doctor && patientId && committedSelection.current !== selectionKey
      ? [
          can("patients.read") ? "/staff/patients/" + patientId : null,
          mayReadVisits && visitId
            ? "/staff/visits?id=" + encodeURIComponent(visitId)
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
  // Phones used by finger fold the visit summary to what matters at a glance
  // (allergies, complaint, a note to the doctor), so the visit sections sit
  // near the top; the whole summary is one tap away.
  const fingerInput = useFingerInput();
  const deviceClass = useDeviceClass();
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const showSectionPicker =
    !guardian && deviceClass !== "desktop" && availableTabs.length > 1;
  const sectionPickerLabel = lang === "ar" ? "أقسام الكشف" : "Visit Sections";
  const foldSummary = fingerInput && deviceClass === "phone";
  const [summaryOpen, setSummaryOpen] = useState(false);
  useEffect(() => setSummaryOpen(false), [patientId]);
  // The public catalog is a boot-time list of bookable types. Existing visits
  // also need current names for types that have since been added or disabled.
  const roomSettings = useResource<Row>(
    doctor && mayReadClinical ? "/staff/clinic-settings" : null,
  );
  const loadedPatients = useResource<Row>(
    (guardian && !guardianPatients) ||
      (!guardian && !doctor && can("patients.read"))
      ? prefix + (guardian ? "/children" : "/patients?search=")
      : null,
  );
  const patients = guardianPatients ?? loadedPatients;
  const selectedPatient = useResource<Row>(
    !guardian &&
      patientId &&
      can("patients.read") &&
      !children(patients.data).some((patient) => patient.id === patientId)
      ? "/staff/patients/" + patientId
      : null,
  );
  const patientOptions = [...children(patients.data)];
  const selectPatient = (nextPatientId: string) => {
    if (guardian && nextPatientId !== patientId)
      setGuardianVisiblePanel(undefined);
    setPatient(nextPatientId);
    setVisit("");
    updateWorkflowContext?.({
      patientId: nextPatientId,
      patientName: patientOptions.find(
        (patient) => patient.id === nextPatientId,
      )?.name,
      visitId: "",
    });
  };
  useEffect(() => {
    if (
      guardian &&
      patientId &&
      patients.data &&
      !patients.loading &&
      !patients.error &&
      patients.hasMore &&
      !patients.fetching &&
      !patientOptions.some((patient) => patient.id === patientId)
    )
      patients.loadMore();
  }, [
    guardian,
    patientId,
    patients.data,
    patients.loading,
    patients.error,
    patients.hasMore,
    patients.fetching,
  ]);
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
    doctor ? "all" : "append",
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
  const observedVisit = useRef<{
    id: string;
    closed: boolean;
    inRoom: boolean;
  } | null>(null);
  // Older room reads must not restore a visit whose closure was already seen.
  const closedRoomVisits = useRef(new Set<string>());
  // Room exits are reversible, so only reads up to the exit version are stale.
  const exitedRoomVisits = useRef(new Map<string, number>());
  const staleRoomVisit = (visit: Row) =>
    closedRoomVisits.current.has(visit.id) ||
    (exitedRoomVisits.current.has(visit.id) &&
      Number(visit.version) <= exitedRoomVisits.current.get(visit.id)!);
  useLayoutEffect(() => {
    const previous = observedVisit.current;
    const closed = activeVisit?.lifecycle === "closed";
    const inRoom = !closed && activeVisit?.status === "in_room";
    observedVisit.current =
      doctor && activeVisit ? { id: activeVisit.id, closed, inRoom } : null;
    if (!doctor || !activeVisit) return;
    const sameVisit = previous != null && previous.id === activeVisit.id;
    // Clear an examination when its open visit closes or leaves the room
    // (finish consultation). A visit opened explicitly from history has no
    // prior in-room selection and remains available.
    const closedNow =
      closed &&
      (closedRoomVisits.current.has(activeVisit.id) ||
        (sameVisit && !previous.closed));
    const exitedNow = !inRoom && sameVisit && previous.inRoom;
    if (!closedNow && !exitedNow) return;
    if (closed) closedRoomVisits.current.add(activeVisit.id);
    else
      exitedRoomVisits.current.set(
        activeVisit.id,
        Number(activeVisit.version) || 0,
      );
    setPatient("");
    setVisit("");
    setTransitionHeight(undefined);
    updateWorkflowContext?.(null);
  }, [
    doctor,
    activeVisit?.id,
    activeVisit?.lifecycle,
    activeVisit?.status,
    updateWorkflowContext,
  ]);
  const measurementDefinitions = useResource<Row>(
    !guardian &&
      !doctor &&
      activeVisit?.id &&
      (mayReadClinical || can("visits.intake.read") || can("visits.intake"))
      ? "/staff/reception/intake-settings"
      : null,
  );
  // Keep intake with the selected visit so tab changes do not recreate its read.
  const intakePreparation = useResource<Row>(
    doctor && mayReadClinical && activeVisit?.id
      ? "/staff/reception/visits/" +
          encodeURIComponent(activeVisit.id) +
          "/preparation"
      : null,
  );
  const roomWasEmpty = useRef(false);
  const selectRoomVisit = useCallback(
    (visit: Row) => {
      if (staleRoomVisit(visit)) return;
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
        !staleRoomVisit(visit) &&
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
      mayReadDocuments &&
      (guardian || can("clinical.read") || can("records.read"))
      ? prefix + "/print-artifacts?patientId=" + patientId
      : null,
  );
  // Guardians read tests through the all-visits history below instead.
  const tests = useResource<Row[]>(
    patientId && mayReadTests && !guardian
      ? prefix + "/test-orders?patientId=" + patientId + "&limit=25"
      : null,
    doctor ? "all" : "append",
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
  const navigationButtons = availableTabs.map((key) => {
    const configured = guardian
      ? undefined
      : resolvedTabs.find(
          (item) =>
            item.id === key &&
            (item.custom ||
              builtinClinicalTabs.some((builtin) => builtin.id === key)),
        );
    const Icon = configured?.icon || tabIcons[key as keyof typeof tabIcons];
    const active = (guardian ? guardianVisibleTab ?? tab : tab) === key;
    return (
      <button
        type="button"
        className={active ? "active" : ""}
        key={key}
        aria-pressed={active}
        aria-controls={!guardian ? "clinical-tab-panel" : undefined}
        onClick={() => {
          if (sectionsOpen) setSectionsOpen(false);
          selectTab(key);
        }}
      >
        <Icon size={18} aria-hidden="true" />
        <span>
          {configured
            ? lang === "ar"
              ? configured.nameAr
              : configured.nameEn
            : key === "visitIntake"
              ? lang === "ar"
                ? "القياسات والعلامات الحيوية"
                : "Measurements and Vital Signs"
              : key === "clinicalProfile"
                ? lang === "ar"
                  ? "التاريخ المرضى"
                  : "Medical History"
                : key === "medicalExamination"
                  ? lang === "ar"
                    ? "الفحص الطبى"
                    : "Medical Examination"
                  : key === "growth"
                    ? lang === "ar"
                      ? "النمو"
                      : "Growth"
                    : key === "treatmentPlan"
                      ? lang === "ar"
                        ? "خطة العلاج"
                        : "Treatment Plan"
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
  const sectionNavigation = (
    <nav
      ref={tabNavigation}
      className={guardian ? "tabs" : "tabs clinical-workflow-tabs"}
      aria-label={lang === "ar" ? "أقسام رعاية المريض" : "Patient Care Sections"}
    >
      {guardian ? (
        <div className="guardian-record-tabs">
          <div>{navigationButtons}</div>
        </div>
      ) : (
        navigationButtons
      )}
    </nav>
  );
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
        className={`clinical-workspace${guardian ? " guardian-records" : ""}`}
        hidden={hidden}
        style={hidden ? { display: "none" } : undefined}
        onChange={() => setDraftRevision((revision) => revision + 1)}
      >
        {doctor && (
          <div className="clinical-page-heading">
            <PageHeading
              title={workspacePageTitle(
                (workspaceLocation || readWorkspaceLocation()).page,
                lang,
                t,
              )}
              description={workspacePageDescription("clinical", lang)}
              Icon={ClipboardPlus}
            />
          </div>
        )}
        {doctor && (
          <div ref={patientPanels} className="clinical-patient-panels">
            <ClinicalRoomList
              resource={roomVisits}
              visitTypes={
                roomSettings.data?.schedule?.visitTypes ||
                clinic.visitTypes ||
                []
              }
              selectedVisitId={visitId}
              onSelect={selectRoomVisit}
              hasUnsaved={(v) => hasUnsavedVisitDrafts(v.patientId, v.id)}
            />
            <div
              ref={patientOverview}
              className="clinical-overview"
              data-touch-summary={
                foldSummary && patientId
                  ? summaryOpen
                    ? "open"
                    : "folded"
                  : undefined
              }
              inert={resourceTransition.pending || undefined}
            >
              {foldSummary && patientId && (
                <button
                  type="button"
                  className="clinical-summary-fold"
                  aria-expanded={summaryOpen}
                  onClick={() => setSummaryOpen((open) => !open)}
                >
                  {summaryOpen
                    ? lang === "ar"
                      ? "إخفاء باقي الملخص"
                      : "Hide Rest of Summary"
                    : lang === "ar"
                      ? "عرض الملخص كاملًا"
                      : "Show Full Summary"}
                </button>
              )}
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
            <strong>{lang === "ar" ? "زيارة مغلقة" : "Closed Visit"}</strong>
            <span>{field(activeVisit, "patientName")}</span>
            <span>{fileDate(visitDateValue(activeVisit), lang)}</span>
            <Badge>{activeVisit.status}</Badge>
            <small>
              {lang === "ar"
                ? "تُحفظ التعديلات على هذه الزيارة الأصلية في السجل الطبي."
                : "Changes are saved to this original visit in the medical history."}
            </small>
          </div>
        )}
        {!doctor && !guardianPicksFromPatientsPage && (
          <div className="toolbar">
            <State
              resource={
                guardian
                  ? { ...patients, hasMore: false }
                  : { loading: false, error: "", reload: () => {} }
              }
            >
              <SelectPatient
                patients={patientOptions}
                value={patientId}
                clinical={doctor}
                searchable={!doctor}
                onChange={selectPatient}
              />
            </State>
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
                    {lang === "ar" ? "سجل بدون زيارة" : "Record Without Visit"}
                  </option>
                  {visits.map((v) => (
                    <option key={v.id} value={v.id}>
                      {field(v, "patientName")} ·{" "}
                      {fileDate(visitDateValue(v), lang)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!guardian && !doctor && (
              <More
                resource={visitHistory}
                label={
                  lang === "ar" ? "تحميل زيارات أقدم" : "Load Older Visits"
                }
              />
            )}
            {guardian && (
              <More
                resource={patients}
                label={
                  lang === "ar" ? "تحميل مرضى إضافيين" : "Load More Patients"
                }
              />
            )}
            {doctor && (
              <More
                resource={patients}
                label={
                  lang === "ar" ? "تحميل مرضى إضافيين" : "Load More Patients"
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
                ? visitDateValue(activeVisit)
                  ? fileDate(visitDateValue(activeVisit), lang)
                  : lang === "ar"
                    ? "الزيارة المحددة"
                    : "Selected Visit"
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
                      : "Closed Visit"
                    : lang === "ar"
                      ? "زيارة مفتوحة"
                      : "Open Visit"}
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
                      {measurementUnitLabel((observation as Row)?.unit, lang)}
                    </span>
                  ))}
                </p>
              )}
          </div>
        )}
        {guardian && patientId && (
          <GuardianPatientSummary
            patient={patientOptions.find((patient) => patient.id === patientId)}
          >
            {guardianPicksFromPatientsPage && (
              <button
                type="button"
                onClick={() => {
                  selectPatient("");
                  navigate?.("children");
                }}
              >
                <UsersRound size={18} aria-hidden="true" />
                {lang === "ar" ? "تغيير المريض" : "Change Patient"}
              </button>
            )}
          </GuardianPatientSummary>
        )}
        {!patientId && !doctor ? (
          guardian ? (
            <GuardianSelectionEmpty
              fromPatientsPage={guardianPicksFromPatientsPage}
            />
          ) : (
            <Card>
              <Empty context="clinicalPatientSelection" />
            </Card>
          )
        ) : (
          <div className={guardian ? undefined : "clinical-tabbed-surface"}>
            {showSectionPicker ? (
              <div className="clinical-section-navigation">
                {sectionNavigation}
                <button
                  type="button"
                  className="clinical-section-picker"
                  aria-haspopup="dialog"
                  aria-expanded={sectionsOpen}
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setSectionsOpen(true);
                  }}
                >
                  <span>{sectionPickerLabel}</span>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              sectionNavigation
            )}
            {showSectionPicker && sectionsOpen && !hidden && (
              <Modal
                title={sectionPickerLabel}
                subtitle={
                  lang === "ar"
                    ? "اختر القسم الذي تريد فتحه في هذه الزيارة."
                    : "Choose a section to open for this visit."
                }
                closeLabel={lang === "ar" ? "إغلاق" : "Close"}
                onClose={() => setSectionsOpen(false)}
              >
                <div className="clinical-section-options">{navigationButtons}</div>
              </Modal>
            )}
            <ResourceLoadingBoundary
              transitionKey={`${patientId}|${visitId}|${tab}`}
              onReady={releaseTransitionHeight}
              showLoadingText={guardian}
            >
              <div
                ref={tabPanel}
                id={!guardian ? "clinical-tab-panel" : undefined}
                className={guardian ? undefined : "clinical-tab-content"}
                aria-busy={
                  guardian
                    ? guardianVisibleTab !== tab
                    : resourceTransition.pending || transitionHeight !== undefined
                }
                inert={resourceTransition.pending || undefined}
                style={
                  transitionHeight === undefined
                    ? undefined
                    : { minHeight: transitionHeight }
                }
              >
                {!patientId ? (
                  <div className="clinical-empty-tab-panel">
                    <Empty
                      context="clinicalRoomPatientSelection"
                      icon={false}
                    />
                  </div>
                ) : guardian ? (
                  <>
                    {!guardianVisibleTab && <PageModuleLoading />}
                    {guardianTabsToRender.map((panelTab) => {
                      const key = `${patientId}|${panelTab}`;
                      return (
                        // Mount the next section without replacing the current timeline.
                        <div key={key} hidden={panelTab !== guardianVisibleTab}>
                          <ResourceLoadingBoundary
                            transitionKey={key}
                            loading={panelTab !== "vaccine" && guardianVisits?.loading}
                            showLoadingText={false}
                            onReady={() => {
                              if (panelTab === tab && panelTab !== guardianVisibleTab)
                                setGuardianVisiblePanel({
                                  patientId,
                                  tab: panelTab,
                                });
                            }}
                          >
                            {panelTab === "vaccine" ? (
                              <GuardianVaccinationHistory patientId={patientId} />
                            ) : (
                              <div className="guardian-visit-history">
                                <PatientFileClinical
                                  patientId={patientId}
                                  tab={panelTab}
                                  visitResource={guardianVisits}
                                />
                              </div>
                            )}
                          </ResourceLoadingBoundary>
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <>
                    {doctor && mayReadClinical && tab === "visitIntake" && (
                      <Card className="clinical-intake-card">
                        {visitId ? (
                          <MeasurementComparison
                            patientId={patientId}
                            visit={activeVisit}
                            draftKey={intakeDraftKey}
                            revision={comparisonRevision}
                          >
                            {(comparisonAction) => (
                              <VisitIntake
                                key={patientId + "|" + visitId}
                                visitId={visitId}
                                draftKey={intakeDraftKey}
                                clinical
                                clinicalSection="measurements"
                                preparation={intakePreparation}
                                trailingAction={comparisonAction}
                                onSaved={() =>
                                  setComparisonRevision((value) => value + 1)
                                }
                              />
                            )}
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
                            : "Load Older Records"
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
                    {mayReadClinical &&
                      tab === "records" &&
                      mayReadDocuments && (
                        <ClinicalTimelineExport
                          prefix={prefix}
                          patientId={patientId}
                        />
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
                            preparation={intakePreparation}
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
                    {customTab &&
                      (visitId ? (
                        <CustomTabDocumentation
                          key={patientId + "|" + visitId + "|" + tab}
                          kind={customClinicalTabKind(customTab.id)}
                          title={
                            lang === "ar" ? customTab.nameAr : customTab.nameEn
                          }
                          icon={customTab.icon}
                          fields={customTab.fields}
                          patientId={patientId}
                          visitId={visitId}
                        />
                      ) : (
                        <p className="empty">
                          {lang === "ar"
                            ? "اختر زيارة لتسجيل بيانات هذه التابة"
                            : "Select a visit to document this tab"}
                        </p>
                      ))}
                    {!guardian && mayReadTests && tab === "test" && (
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
                          tabTitle={
                            customTab
                              ? lang === "ar"
                                ? customTab.nameAr
                                : customTab.nameEn
                              : undefined
                          }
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
function GuardianVaccinationHistory({ patientId }: { patientId: string }) {
  const vaccinations = useResource<Row[]>(
    `/guardian/records?patientId=${encodeURIComponent(patientId)}&kind=${clinicVaccinationKinds.join(",")}&limit=25`,
  );
  const clinicVaccinations = (vaccinations.data || []).filter(
    isClinicVaccination,
  );
  return (
    <State resource={vaccinations}>
      {clinicVaccinations.length ? (
        <div className="guardian-timeline-panel">
          <ClinicalHistoryTimeline>
            {clinicVaccinations.map((record) => {
              const body = parse(record.body) || {};
              const administered =
                body.answers?.administeredDate ||
                body.administeredDate ||
                body.answers?.administeredAt ||
                body.administeredAt ||
                "";
              return (
                <ClinicalHistoryTimelineEntry
                  key={record.id}
                  date={administered}
                  visitId={record.visitId}
                >
                  <article className="clinical-history-visit">
                    <VaccinationRecordDetails record={record} guardian />
                  </article>
                </ClinicalHistoryTimelineEntry>
              );
            })}
          </ClinicalHistoryTimeline>
        </div>
      ) : (
        <Empty context="guardianClinicVaccinations" />
      )}
    </State>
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
  const clinic = useResource<Row>("/public/clinic");
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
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
      <State resource={clinic}>
        <RecordComposer
          key={`${current?.id || "new"}:${current?.version || 0}`}
          kind="followup"
          patientId={patientId}
          visitId={visitId}
          source={current}
          onSaved={setSaved}
          followupVisitTypes={list(clinic.data?.visitTypes)}
          actionsTarget={actionsTarget}
        />
        <div className="record-action-row" ref={setActionsTarget} />
      </State>
    </State>
  );
}
function RecordComposer({
  kind,
  patientId,
  visitId,
  source,
  onSaved,
  followupVisitTypes,
  actionsTarget,
}: {
  kind: string;
  patientId: string;
  visitId?: string;
  source?: Row;
  onSaved?: (record: Row) => void;
  followupVisitTypes?: Row[];
  actionsTarget?: HTMLElement | null;
}) {
  const { t, lang, drafts, actor } = useApp();
  const role = useActiveWorkspaceRole();
  const doctorNote = kind === "note" && role === "doctor";
  const clinic = useResource<Row>(
    kind === "followup" && followupVisitTypes === undefined
      ? "/public/clinic"
      : null,
  );
  const visitTypes = (
    followupVisitTypes ?? list(clinic.data?.visitTypes)
  ).filter((type) => type.enabled !== false && type.doctorFollowup === true);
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
  const [reviewedDraftVersion, setReviewedDraftVersion] = useState<
    number | null
  >(null);
  const draftConflict =
    !!source &&
    saved?.baseVersion !== undefined &&
    saved.baseVersion !== Number(source.version) &&
    reviewedDraftVersion !== Number(source.version);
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
  const updateMedicines = (next: Row[]) => {
    setMedicines(next);
    drafts.current[draftKey] = {
      baseVersion:
        drafts.current[draftKey]?.baseVersion ??
        (source ? Number(source.version) : undefined),
      fields:
        drafts.current[draftKey]?.fields ||
        (kind === "followup" ? originalFields : {}),
      medicines: next,
    };
  };
  if (kind === "followup" && (clinic.loading || clinic.error))
    return <State resource={clinic}>{null}</State>;
  return (
    <CommandForm
      actionsTarget={actionsTarget}
      submitAction="save"
      disabled={kind === "followup" && !visitTypes.length}
      submitDisabled={draftConflict}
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
        drafts.current[draftKey] = {
          fields,
          medicines,
          baseVersion:
            drafts.current[draftKey]?.baseVersion ??
            (source ? Number(source.version) : undefined),
        };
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
        if (draftConflict)
          throw new Error(
            lang === "ar"
              ? "راجع اختلاف المسودة مع النسخة الحالية أولًا"
              : "Review the draft against the current version first",
          );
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
            targetDate: v.followupDate || undefined,
            date: undefined,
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
      {draftConflict && (
        <section className="draft-conflict" role="alert">
          <p>
            {lang === "ar"
              ? "تغير السجل منذ إنشاء هذه المسودة. راجع القيم الحالية والمسودة قبل السماح بالحفظ."
              : "The record changed after this draft was created. Review the current values and the draft before saving."}
          </p>
          <details>
            <summary>
              {lang === "ar"
                ? "مقارنة النسخة الحالية والمسودة"
                : "Compare Current Record and Draft"}
            </summary>
            <div
              className="draft-comparison-scroll"
              tabIndex={0}
              role="region"
              aria-label={lang === "ar" ? "فروق المسودة" : "Draft Differences"}
            >
              <table>
                <thead>
                  <tr>
                    <th>{lang === "ar" ? "البند" : "Field"}</th>
                    <th>
                      {lang === "ar" ? "النسخة الحالية" : "Current Record"}
                    </th>
                    <th>{lang === "ar" ? "مسودتك" : "Your Draft"}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    [
                      lang === "ar" ? "التاريخ المرضي" : "Medical History",
                      original.history,
                      saved?.fields.history,
                    ],
                    [
                      lang === "ar" ? "الفحص" : "Examination",
                      original.examination,
                      saved?.fields.examination,
                    ],
                    [
                      lang === "ar" ? "التشخيص" : "Diagnosis",
                      original.diagnosis,
                      saved?.fields.diagnosis,
                    ],
                    [
                      lang === "ar" ? "التعليمات" : "Instructions",
                      original.instructions,
                      saved?.fields.instructions,
                    ],
                    [
                      lang === "ar" ? "تاريخ المتابعة" : "Follow-Up Date",
                      original.targetDate || original.date,
                      saved?.fields.followupDate,
                    ],
                    [
                      lang === "ar" ? "ملاحظات المتابعة" : "Follow-Up Notes",
                      original.notes,
                      saved?.fields.followupNotes,
                    ],
                    [
                      lang === "ar" ? "الأدوية" : "Medicines",
                      (original.medicines || [])
                        .map((m: Row) =>
                          [
                            m.name,
                            m.amount,
                            m.unit,
                            m.schedule,
                            m.duration,
                            m.instructions,
                          ]
                            .filter(Boolean)
                            .join(" "),
                        )
                        .join("\n"),
                      medicines
                        .map((m: Row) =>
                          [
                            m.name,
                            m.amount,
                            m.unit,
                            m.schedule,
                            m.duration,
                            m.instructions,
                          ]
                            .filter(Boolean)
                            .join(" "),
                        )
                        .join("\n"),
                    ],
                  ]
                    .filter(([, current, draft]) => current || draft)
                    .map(([label, current, draft]) => (
                      <tr key={String(label)}>
                        <th scope="row">{label}</th>
                        <td dir="auto">{String(current || "—")}</td>
                        <td dir="auto">{String(draft || "—")}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
          <button
            type="button"
            onClick={() => {
              setReviewedDraftVersion(Number(source?.version));
              if (drafts.current[draftKey])
                drafts.current[draftKey].baseVersion = Number(source?.version);
            }}
          >
            {lang === "ar"
              ? "راجعت الفروق؛ السماح بالحفظ"
              : "I reviewed the differences; allow saving"}
          </button>
        </section>
      )}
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
                            lang === "ar" ? "الجرعة اليدوية" : "Manual Dose",
                          unit: lang === "ar" ? "وحدة الجرعة" : "Dose Unit",
                          schedule:
                            lang === "ar" ? "التكرار والجدول" : "Dose Schedule",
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
                            lang === "ar" ? "الجرعة اليدوية" : "Manual Dose",
                          unit: lang === "ar" ? "وحدة الجرعة" : "Dose Unit",
                          schedule:
                            lang === "ar" ? "التكرار والجدول" : "Dose Schedule",
                          duration: lang === "ar" ? "المدة" : "Duration",
                        } as Row
                      )[k]
                    }
                    placeholder={fieldPlaceholder(
                      (
                        {
                          name: t("name"),
                          amount:
                            lang === "ar" ? "الجرعة اليدوية" : "Manual Dose",
                          unit: lang === "ar" ? "وحدة الجرعة" : "Dose Unit",
                          schedule:
                            lang === "ar" ? "التكرار والجدول" : "Dose Schedule",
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
                      updateMedicines(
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
                  updateMedicines(medicines.filter((_, j) => j !== i))
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              updateMedicines([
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
        {lang === "ar" ? "النتيجة غير متاحة" : "External Result Unavailable"}
      </p>
    );
  return (
    <Card
      title={
        customTabRecordTitle(r, lang === "ar") ||
        t(r.kind === "note" ? "clinicalNote" : r.kind)
      }
      aside={
        guardian ? (
          <div className="guardian-record-meta">
            {r.createdAt && (
              <time dateTime={r.createdAt}>{date(r.createdAt, lang)}</time>
            )}
            {r.version != null && (
              <span>
                {lang === "ar" ? "إصدار السجل" : "Record Revision"} ·{" "}
                <bdi>{r.version}</bdi>
              </span>
            )}
          </div>
        ) : undefined
      }
    >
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
              {lang === "ar" ? "تنزيل نسخة PDF صادرة" : "Download Issued PDF"} ·{" "}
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
        ) : isCustomClinicalTabKind(r.kind) ? (
          <CustomTabDocumentation
            source={r}
            kind={r.kind}
            patientId={field(r, "patientId")}
            visitId={field(r, "visitId")}
          />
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
                lang === "ar" ? "قالب الطباعة المنشور" : "Published Template"
              }
              required
              options={(templates.data || [])
                .filter(
                  (x) =>
                    x.status === "published" &&
                    (r.kind === "treatment_plan" ||
                      !isTreatmentPlanLayout(parse(x.body))),
                )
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
          lang === "ar" ? "تحميل طلبات فحوص أقدم" : "Load Older Test Orders"
        }
      >
        {guardian && !(resource.data || []).length && (
          <div className="guardian-selection-empty" data-empty-state="true">
            <Stethoscope size={30} aria-hidden="true" />
            <h3>
              {lang === "ar" ? "لا توجد فحوصات مسجلة" : "No Tests Recorded"}
            </h3>
            <p>
              {lang === "ar"
                ? "ستظهر هنا الفحوصات ونتائجها عند تسجيلها في العيادة."
                : "Tests and received results will appear here when recorded by the clinic."}
            </p>
          </div>
        )}
        {(resource.data || []).map((test) => {
          const text = resultText(test.result);
          return (
            <Card
              key={test.id}
              title={test.name}
              aside={<Badge>{test.status}</Badge>}
            >
              {test.instructions && <p>{test.instructions}</p>}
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
                  hideWhenEmpty
                />
              )}
              {!!text.trim() &&
                (guardian ? (
                  <GuardianTestResult result={test.result} />
                ) : (
                  <p className="preserve-lines">{text}</p>
                ))}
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
                        lang === "ar" ? "النتيجة المستلمة" : "Received Result"
                      }
                      type="textarea"
                      required
                    />
                  </CommandForm>
                )}
            </Card>
          );
        })}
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
