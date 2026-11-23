import { ActionButton } from "./action-button";
import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CalendarDays,
  FileText,
  FolderSearch,
  HeartPulse,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { ApplicationScope } from "./application-access";
import { type Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { PatientSearch, PatientSearchResult } from "./patient-search";
import { PatientFileVisits } from "./patient-file-visits";
import { PatientFileTabs } from "./patient-file-tabs";
import { PatientDetails, PatientAppointments } from "./patient-file-sections";
import { patientClinicalTabs } from "./patient-file-clinical";
import { PatientFileMedical } from "./patient-file-medical";
import { PatientFileMedicalData } from "./patient-file-medical-data";
import { ResourceLoadingBoundary } from "./resource-loading-boundary";
import {
  ResourceTransitionBoundary,
  useResourceTransition,
} from "./resource-transition";
import { hasPermission } from "./workspace-model";
import {
  receptionCapabilities,
  receptionPatientReference,
  type PatientFileContext,
} from "./reception-model";
import "./patient-file.css";
import "./reception-apps.css";
import "./patient-file-design.css";
import "./patient-file-tabs-design.css";
import "./patient-file-visits.css";
export function PatientFile({ clinic }: { clinic: Row }) {
  return (
    <ResourceTransitionBoundary prepareInitial={false}>
      <PatientFileWorkspace clinic={clinic} />
    </ResourceTransitionBoundary>
  );
}
function PatientFileWorkspace({ clinic }: { clinic: Row }) {
  const identityTransition = useResourceTransition();
  const {
      actor,
      lang,
      t,
      workflowContext,
      updateWorkflowContext,
      navigate,
      receptionAccessPending,
      accessRevision,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    can = (p: string) => hasPermission(actor, p);
  const [selection, setSelection] = useState<(PatientFileContext & Row) | null>(
      workflowContext?.patientId
        ? {
            patientId: workflowContext.patientId,
            patientNumber: workflowContext.patientNumber,
            canonicalPatientId:
              workflowContext.canonicalPatientId || workflowContext.patientId,
            canonicalPatientNumber: workflowContext.canonicalPatientNumber,
            patientName: workflowContext.patientName,
            visitId: workflowContext.visitId,
            appointmentId: workflowContext.visitId
              ? undefined
              : workflowContext.appointmentId,
          }
        : null,
    ),
    [selectedTab, setTab] = useState("details"),
    [selectedMedicalTab, setMedicalTab] = useState("visitIntake"),
    [knownId, setKnownId] = useState("");
  const medicalTabs = patientClinicalTabs(ar, t).filter(
      (tab) =>
        c.clinicalRead ||
        (tab.id === "test" && (c.resultsRead || c.uploadAttachments)),
    ),
    tabs = [
      {
        id: "details",
        label: ar ? "البيانات الأساسية" : "Basic Information",
        icon: UserRound,
        allowed: c.registryRead,
      },
      {
        id: "medicalData",
        label: ar ? "البيانات الطبية" : "Medical Data",
        icon: HeartPulse,
        allowed: c.clinicalRead || c.resultsRead,
      },
      {
        id: "appointments",
        label: ar ? "الزيارات" : "Visits",
        icon: CalendarDays,
        allowed: c.booking || c.clinicalRead || can("visits.read"),
      },
      {
        id: "visits",
        label: ar ? "تفاصيل الزيارات" : "Visit Details",
        icon: FileText,
        allowed: c.clinicalRead,
      },
      {
        id: "medical",
        label: ar ? "السجلات الطبية" : "Medical Records",
        icon: Stethoscope,
        allowed: medicalTabs.length > 0,
      },
    ].filter((tab) => tab.allowed),
    // The summary tab reads several clinical sources; open it only on request.
    activeTab = tabs.some((tab) => tab.id === selectedTab)
      ? selectedTab
      : (tabs.find((tab) => tab.id !== "medicalData") || tabs[0])?.id,
    activeMedical = medicalTabs.some((tab) => tab.id === selectedMedicalTab)
      ? selectedMedicalTab
      : medicalTabs[0]?.id,
    active = activeTab === "medical" ? activeMedical : activeTab;
  const patient = useResource<Row>(
    c.registryRead && selection && !receptionAccessPending
      ? `/staff/patients/${encodeURIComponent(selection.patientId)}`
      : null,
  );
  const patientReady = !c.registryRead || (!patient.loading && !!patient.data);
  const panelIdentity = JSON.stringify([selection?.patientId, accessRevision]);
  const [preparation, setPreparation] = useState<{
    tab: "appointments" | "visits" | "medical";
    accessRevision: number;
  } | null>(null);
  const preparingTab =
    preparation &&
    preparation.accessRevision === accessRevision &&
    tabs.some((tab) => tab.id === preparation.tab)
      ? preparation.tab
      : null;
  const panelContent = useRef<HTMLDivElement>(null);
  const [panelFloor, setPanelFloor] = useState({ identity: "", height: 0 });
  const stabilizePanel = () => {
    if (panelContent.current)
      setPanelFloor({
        identity: panelIdentity,
        height: Math.max(
          0,
          window.innerHeight - panelContent.current.getBoundingClientRect().top,
        ),
      });
  };
  const selectTab = (id: string) => {
    if (id === activeTab && !preparingTab) return;
    stabilizePanel();
    if (id === "appointments" || id === "visits" || id === "medical")
      setPreparation({ tab: id, accessRevision });
    else {
      setPreparation(null);
      setTab(id);
    }
  };
  const choose = (row: Row) => {
    const value = {
      patientId: row.id,
      patientNumber: row.patientNumber,
      canonicalPatientId: row.canonicalId || row.canonicalPatientId || row.id,
      canonicalPatientNumber: row.canonicalPatientNumber,
      patientName: row.name || row.patientName,
      visitId: "",
      appointmentId: "",
    };
    identityTransition.run(() => {
      setSelection(value);
      setPreparation(null);
      setTab("details");
      setMedicalTab("visitIntake");
      updateWorkflowContext?.(value);
    });
  };
  const openVisit = (visit: Row) => {
    if (!selection) return;
    const value = {
      patientId: visit.patientId || selection.patientId,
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
      visitId: visit.kind === "appointment" ? "" : visit.id,
      appointmentId: visit.kind === "appointment" ? visit.id : "",
    };
    setSelection(value);
    updateWorkflowContext?.(value);
    return value;
  };
  const patientNumber = receptionPatientReference(patient.data || selection);
  if (!tabs.length || actor?.mustChangePassword)
    return (
      <>
        <p className="callout" role="status">
          {ar
            ? "لا توجد أقسام ملف مخوّلة لهذا الحساب"
            : "No patient file sections are authorized for this account"}
        </p>
      </>
    );
  return (
    <ApplicationScope
      id={
        (
          {
            visits: "clinical",
            medicalData: c.clinicalRead ? "clinical" : "results",
            appointments: "appointments",
            results: "results",
          } as Record<string, string>
        )[active] ||
        (patientClinicalTabs(ar, t).some((tab) => tab.id === active)
          ? active === "test"
            ? "results"
            : "clinical"
          : "patients")
      }
    >
      <section
        className="patient-file reception-app-panel"
        data-design="visits"
      >
        <header className="file-page-header">
          <div className="patient-file-search">
            {c.registryRead ? (
              <div className="file-search-field">
                <PatientSearch
                  value={patient.data?.name || selection?.patientName || ""}
                  onSelect={choose}
                  onNew={() => navigate?.("reception")}
                  label={ar ? "ابحث عن المريض أولًا" : "Find the Patient First"}
                  maxResults={10}
                  resultPresentation="reception"
                  fieldPresentation="reception"
                  showNew={false}
                  placeholder={
                    ar
                      ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
                      : "Patient name, file number, phone or address"
                  }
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
                    {ar ? "معرّف المريض المعروف" : "Known Patient Identifier"}
                  </span>
                  <input
                    placeholder={fieldPlaceholder(
                      ar ? "معرّف المريض المعروف" : "Known patient identifier",
                      "text",
                    )}
                    aria-label={
                      ar ? "معرّف المريض المعروف" : "Known Patient Identifier"
                    }
                    value={knownId}
                    onChange={(e) => setKnownId(e.target.value)}
                  />
                </label>
                <ActionButton action="open" type="submit">
                  {ar ? "فتح الأقسام المخوّلة" : "Open Authorized Sections"}
                </ActionButton>
              </form>
            )}
          </div>
        </header>
        {!selection && (
          <div className="file-search-empty">
            <span className="file-search-empty-icon" aria-hidden="true">
              <FolderSearch size={32} />
            </span>
            <h2>
              {c.registryRead
                ? ar
                  ? "ابحث عن ملف مريض"
                  : "Find a Patient File"
                : ar
                  ? "افتح ملف المريض"
                  : "Open a Patient File"}
            </h2>
            <p>
              {c.registryRead
                ? ar
                  ? "اكتب اسم المريض أو رقمه أو هاتفه أو عنوانه في البحث بالأعلى، ثم اختره لعرض ملفه."
                  : "Enter the patient's name, file number, phone or address in the search above, then select a result to open their file."
                : ar
                  ? "أدخل معرّف المريض المعروف بالأعلى، ثم افتح أقسام الملف المتاحة لحسابك."
                  : "Enter the known patient identifier above, then open the file sections available to your account."}
            </p>
          </div>
        )}
        {selection && !patientReady && <State resource={patient}>{null}</State>}
        {selection && patientReady && (
          <div
            className="file-patient-context"
            aria-busy={identityTransition.pending || undefined}
            inert={identityTransition.pending || undefined}
          >
            <PatientSearchResult
              patient={{
                ...selection,
                ...patient.data,
                name:
                  patient.data?.name ||
                  selection.patientName ||
                  (ar ? "ملف المريض" : "Patient File"),
                patientNumber,
              }}
            />
            <span className="file-readonly-label">
              {ar ? "السجل الكامل للمريض" : "Complete Patient History"}
            </span>
          </div>
        )}
        {selection && patientReady && (
          <div
            className="file-tabs-layout"
            aria-busy={identityTransition.pending || undefined}
            inert={identityTransition.pending || undefined}
          >
            <PatientFileTabs
              tabs={tabs}
              active={activeTab}
              onSelect={selectTab}
            />
            <div
              className="file-tab-content"
              ref={panelContent}
              style={
                panelFloor.identity === panelIdentity
                  ? { minHeight: panelFloor.height }
                  : undefined
              }
            >
              {activeTab !== "appointments" &&
                activeTab !== "visits" &&
                activeTab !== "medical" && (
                  <section
                    role="tabpanel"
                    id={`patient-file-${activeTab}`}
                    aria-labelledby={`patient-tab-${activeTab}`}
                    key={activeTab}
                  >
                    {active === "details" && (
                      <State resource={patient}>
                        {patient.data && (
                          <PatientDetails patient={patient.data} />
                        )}
                      </State>
                    )}
                    {active === "medicalData" && (
                      <PatientFileMedicalData
                        patientId={selection.patientId}
                        patient={patient.data || undefined}
                        onOpenTests={
                          medicalTabs.some((tab) => tab.id === "test")
                            ? () => {
                                setMedicalTab("test");
                                selectTab("medical");
                              }
                            : undefined
                        }
                      />
                    )}
                  </section>
                )}
              {tabs.some((tab) => tab.id === "visits") && (
                <PreparedFilePanel
                  key={`visits:${panelIdentity}`}
                  id="visits"
                  active={activeTab === "visits"}
                  preparing={preparingTab === "visits"}
                  onReady={() => {
                    if (preparingTab === "visits") {
                      setPreparation(null);
                      setTab("visits");
                    }
                  }}
                >
                  <PatientFileVisits
                    patientId={selection.patientId}
                    selectedVisitId={selection.visitId}
                    selectedAppointmentId={selection.appointmentId}
                    clinic={clinic}
                    onVisit={openVisit}
                  />
                </PreparedFilePanel>
              )}
              {tabs.some((tab) => tab.id === "medical") && (
                <PreparedFilePanel
                  key={`medical:${panelIdentity}`}
                  id="medical"
                  applicationId={
                    activeMedical === "test" ? "results" : "clinical"
                  }
                  active={activeTab === "medical"}
                  preparing={preparingTab === "medical"}
                  onReady={() => {
                    if (preparingTab === "medical") {
                      setPreparation(null);
                      setTab("medical");
                    }
                  }}
                >
                  <PatientFileMedical
                    patientId={selection.patientId}
                    patient={patient.data || undefined}
                    tabs={medicalTabs}
                    active={activeMedical}
                    onSelect={(id) => {
                      setPreparation(null);
                      setMedicalTab(id);
                    }}
                  />
                </PreparedFilePanel>
              )}
              {tabs.some((tab) => tab.id === "appointments") && (
                <PreparedFilePanel
                  key={`appointments:${panelIdentity}`}
                  id="appointments"
                  applicationId="appointments"
                  active={activeTab === "appointments"}
                  preparing={preparingTab === "appointments"}
                  retain
                  onReady={() => {
                    if (preparingTab === "appointments") {
                      setPreparation(null);
                      setTab("appointments");
                    }
                  }}
                >
                  <PatientAppointments
                    patientId={selection.patientId}
                    clinic={clinic}
                    onFilterChange={stabilizePanel}
                    onVisit={
                      c.clinicalRead
                        ? (visit) => {
                            openVisit(visit);
                            selectTab("visits");
                          }
                        : undefined
                    }
                  />
                </PreparedFilePanel>
              )}
            </div>
          </div>
        )}
      </section>
    </ApplicationScope>
  );
}
function PreparedFilePanel({
  id,
  applicationId = "clinical",
  active,
  preparing,
  retain = false,
  onReady,
  children,
}: {
  id: "appointments" | "visits" | "medical";
  applicationId?: string;
  active: boolean;
  preparing: boolean;
  retain?: boolean;
  onReady: () => void;
  children: ReactNode;
}) {
  const [visited, setVisited] = useState(retain && active);
  useEffect(() => {
    if (retain && active) setVisited(true);
  }, [retain, active]);
  if (!active && !preparing && !(retain && visited)) return null;
  return (
    <section
      role="tabpanel"
      id={`patient-file-${id}`}
      aria-labelledby={`patient-tab-${id}`}
      hidden={!active}
      inert={!active || undefined}
    >
      <ResourceLoadingBoundary
        transitionKey={id}
        onReady={onReady}
        showLoadingText={active}
      >
        <ApplicationScope id={applicationId}>{children}</ApplicationScope>
      </ResourceLoadingBoundary>
    </section>
  );
}
