import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { ApplicationScope } from "./application-access";
import { parse, type Row } from "./api";
import { Card, State, More, useApp, useResource } from "./ui";
import { PatientSearch } from "./patient-search";
import { PatientFileVisits } from "./patient-file-visits";
import {
  PatientDetails,
  PatientAppointments,
  PatientResultHistory,
  PatientAccount,
} from "./patient-file-sections";
import { PatientRecordCard } from "./patient-record-card";
import Modal from "./modal";
import { ProfileSummary } from "./clinical-history";
import {
  hasPermission,
  workspaceNavigation,
  workspacePageTitle,
} from "./workspace-model";
import {
  receptionCapabilities,
  receptionFinanceAccess,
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
      initial.tab || (c.clinicalRead ? "visits" : "details"),
    ),
    [knownId, setKnownId] = useState("");
  const tabs = [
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
        id: "account",
        label: ar ? "الحساب" : "Patient account",
        allowed: receptionFinanceAccess(actor),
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
        tab: active,
        cleared: !selection,
      };
  }, [selection, active]);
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
  const patientNumber = receptionPatientReference(patient.data || selection);
  if (!tabs.length || actor?.mustChangePassword)
    return (
      <>
        <h1>{workspacePageTitle("patient-file", lang, t)}</h1>
        <p role="status">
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
            account: "payments",
          } as Record<string, string>
        )[active] || "patients"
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
          </div>
        </header>
        {selection ? (
          <>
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
              key={`${selection.patientId}|${active}`}
            >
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
              {active === "account" && (
                <PatientAccount patientId={selection.patientId} />
              )}
            </section>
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
