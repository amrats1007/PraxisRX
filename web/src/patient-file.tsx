import { ActionButton } from "./action-button";
import { fieldPlaceholder } from "./field-placeholder";
import { emptyDataText } from "./i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, FileText, Stethoscope, UserRound } from "lucide-react";
import { ApplicationScope } from "./application-access";
import { type Row } from "./api";
import { State, More, useApp, useResource } from "./ui";
import { PatientSearch, PatientSearchResult } from "./patient-search";
import { PatientFileVisits } from "./patient-file-visits";
import { PatientFileTabs } from "./patient-file-tabs";
import { PatientDetails, PatientAppointments } from "./patient-file-sections";
import { PatientRecordCard } from "./patient-record-card";
import Modal from "./modal";
import {
  PatientFileClinical,
  patientClinicalTabs,
} from "./patient-file-clinical";
import { Attachments } from "./communication";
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
        label: ar ? "بيانات المريض" : "Patient details",
        icon: UserRound,
        allowed: c.registryRead,
      },
      {
        id: "appointments",
        label: ar ? "الزيارات" : "Visits",
        icon: CalendarDays,
        allowed: c.booking || c.clinicalRead || can("visits.read"),
      },
      {
        id: "visits",
        label: ar ? "تفاصيل الزيارات" : "Visit details",
        icon: FileText,
        allowed: c.clinicalRead,
      },
      {
        id: "medical",
        label: ar ? "البيانات الطبية" : "Medical data",
        icon: Stethoscope,
        allowed: medicalTabs.length > 0,
      },
    ].filter((tab) => tab.allowed),
    activeTab = tabs.some((tab) => tab.id === selectedTab)
      ? selectedTab
      : tabs[0]?.id,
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
    if (id === activeTab) return;
    stabilizePanel();
    setTab(id);
  };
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
    setTab("details");
    setMedicalTab("visitIntake");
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
                  label={ar ? "ابحث عن المريض أولًا" : "Find the patient first"}
                  maxResults={10}
                  resultPresentation="reception"
                  fieldPresentation="reception"
                  showNew={false}
                  placeholder={
                    ar
                      ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
                      : "Patient name, patient number, phone or address"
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
                    {ar ? "معرّف المريض المعروف" : "Known patient identifier"}
                  </span>
                  <input
                    placeholder={fieldPlaceholder(
                      ar ? "معرّف المريض المعروف" : "Known patient identifier",
                      "text",
                    )}
                    aria-label={
                      ar ? "معرّف المريض المعروف" : "Known patient identifier"
                    }
                    value={knownId}
                    onChange={(e) => setKnownId(e.target.value)}
                  />
                </label>
                <ActionButton action="open" type="submit">
                  {ar ? "فتح الأقسام المخوّلة" : "Open authorized sections"}
                </ActionButton>
              </form>
            )}
          </div>
        </header>
        {selection && !patientReady && <State resource={patient}>{null}</State>}
        {selection && patientReady && (
          <div className="file-patient-context">
            <PatientSearchResult
              patient={{
                ...selection,
                ...patient.data,
                name:
                  patient.data?.name ||
                  selection.patientName ||
                  (ar ? "ملف المريض" : "Patient file"),
                patientNumber,
              }}
            />
            <span className="file-readonly-label">
              {ar ? "السجل الكامل للمريض" : "Complete patient history"}
            </span>
          </div>
        )}
        {selection && patientReady && (
          <div className="file-tabs-layout">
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
              {activeTab !== "appointments" && (
                <section
                  role="tabpanel"
                  id={`patient-file-${activeTab}`}
                  aria-labelledby={`patient-tab-${activeTab}`}
                  key={`${selection.patientId}|${activeTab}`}
                >
                  {active === "details" && (
                    <State resource={patient}>
                      {patient.data && (
                        <PatientDetails patient={patient.data} />
                      )}
                    </State>
                  )}
                  {active === "visits" && (
                    <PatientFileVisits
                      patientId={selection.patientId}
                      selectedVisitId={selection.visitId}
                      patientNumber={patientNumber}
                      clinic={clinic}
                      onVisit={openVisit}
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
                  {activeTab === "medical" && (
                    <div className="file-workspace-layout">
                      <PatientFileTabs
                        medical
                        tabs={medicalTabs}
                        active={activeMedical}
                        onSelect={setMedicalTab}
                      />
                      <section
                        className="file-medical-panel"
                        role="tabpanel"
                        id={`patient-medical-file-${activeMedical}`}
                        aria-labelledby={`patient-medical-tab-${activeMedical}`}
                        key={`${selection.patientId}|${activeMedical}`}
                      >
                        <PatientFileClinical
                          patientId={selection.patientId}
                          patient={patient.data || undefined}
                          tab={activeMedical}
                        />
                      </section>
                    </div>
                  )}
                </section>
              )}
              {tabs.some((tab) => tab.id === "appointments") && (
                <RetainedVisitsPanel
                  key={panelIdentity}
                  active={activeTab === "appointments"}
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
                </RetainedVisitsPanel>
              )}
            </div>
          </div>
        )}
      </section>
    </ApplicationScope>
  );
}
function RetainedVisitsPanel({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const [visited, setVisited] = useState(active);
  useEffect(() => {
    if (active) setVisited(true);
  }, [active]);
  if (!active && !visited) return null;
  return (
    <section
      role="tabpanel"
      id="patient-file-appointments"
      aria-labelledby="patient-tab-appointments"
      hidden={!active}
      inert={!active || undefined}
    >
      {children}
    </section>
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
    detail = useResource<Row>(
      allowed && detailId ? `/staff/records/${detailId}` : null,
    );
  return (
    <>
      <State resource={{ ...records, hasMore: false }}>
        {records.data?.length === 0 && (
          <p data-empty-state="true" className="file-muted">
            {emptyDataText(ar, "patientVisitClinicalRecords")}
          </p>
        )}
        {(records.data || []).map((record) => (
          <div className="file-record-with-attachments" key={record.id}>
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
            <Attachments
              patientId={record.patientId || patientId}
              recordId={record.id}
              readOnly
            />
          </div>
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
