import { useEffect, useRef, useState } from "react";
import { Download, FileText, LoaderCircle } from "lucide-react";
import { children, download, type Row } from "../shared/api";
import { ClinicalTimelineExport } from "../clinical/clinical-timeline-export";
import {
  GuardianPatientSummary,
  GuardianSelectionEmpty,
} from "./guardian-patient-context";
import { Card, SelectPatient, State, date, useApp, useResource } from "../shared/ui";
import "./guardian-documents.css";

function IssuedDocument({ document }: { document: Row }) {
  const { lang, notify, online } = useApp();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function save() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await download(
        `/guardian/print-artifacts/${encodeURIComponent(document.id)}`,
        `PraxisRX-record-${document.id}.pdf`,
      );
    } catch (error) {
      if (active.current) notify((error as Error).message, true);
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }
  return (
    <li className="guardian-document">
      <FileText
        className="guardian-document-icon"
        size={24}
        aria-hidden="true"
      />
      <div className="guardian-document-details">
        <h3>{lang === "ar" ? "نسخة PDF صادرة" : "Issued PDF"}</h3>
        <p>{date(document.createdAt, lang)}</p>
        <span className="muted">
          {lang === "ar" ? "إصدار السجل" : "Record Revision"} ·{" "}
          <bdi>{document.recordVersion ?? "—"}</bdi>
        </span>
      </div>
      <button
        type="button"
        disabled={busy || !online}
        aria-busy={busy || undefined}
        onClick={() => void save()}
        aria-label={`${lang === "ar" ? "تنزيل نسخة PDF صادرة" : "Download Issued PDF"} · ${date(document.createdAt, lang)} · ${document.recordVersion}`}
      >
        {busy ? (
          <LoaderCircle size={18} className="spin" aria-hidden="true" />
        ) : (
          <Download size={18} aria-hidden="true" />
        )}
        {busy
          ? lang === "ar"
            ? "جارٍ التنزيل…"
            : "Downloading…"
          : lang === "ar"
            ? "تنزيل نسخة PDF صادرة"
            : "Download Issued PDF"}
      </button>
    </li>
  );
}

export function GuardianDocuments() {
  const { lang, workflowContext, updateWorkflowContext } = useApp();
  const patientId = workflowContext?.patientId || "";
  const patients = useResource<Row>("/guardian/children?limit=25");
  const patientOptions = children(patients.data);
  const patient = patientOptions.find((item) => item.id === patientId);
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
  const issued = useResource<Row[]>(
    patient && !patients.error
      ? `/guardian/print-artifacts?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  const options =
    patientId && !patient
      ? [
          ...patientOptions,
          {
            id: patientId,
            name:
              workflowContext?.patientName ||
              (lang === "ar" ? "المريض المختار" : "Selected Patient"),
          },
        ]
      : patientOptions;
  return (
    <div className="guardian-documents">
      <State
        resource={patients}
        moreLabel={lang === "ar" ? "تحميل مرضى إضافيين" : "Load More Patients"}
      >
        <div className="toolbar guardian-service-selector">
          <SelectPatient
            patients={options}
            value={patientId}
            onChange={(id) =>
              updateWorkflowContext?.({
                patientId: id,
                patientName: patientOptions.find((item) => item.id === id)
                  ?.name,
                visitId: "",
              })
            }
            searchable
          />
        </div>
        {!patientId ? (
          <GuardianSelectionEmpty />
        ) : patient ? (
          <>
            <GuardianPatientSummary patient={patient} />
            <Card
              title={lang === "ar" ? "المستندات الصادرة" : "Issued Documents"}
            >
              <State
                resource={issued}
                moreLabel={
                  lang === "ar" ? "تحميل مستندات أقدم" : "Load Older Documents"
                }
              >
                {!issued.data?.length && (
                  <div className="empty" data-empty-state="true">
                    {lang === "ar"
                      ? "لا توجد مستندات صادرة متاحة."
                      : "No issued documents are available."}
                  </div>
                )}
                <ul className="guardian-document-list" key={patientId}>
                  {(issued.data || []).map((item) => (
                    <IssuedDocument key={item.id} document={item} />
                  ))}
                </ul>
              </State>
            </Card>
            <ClinicalTimelineExport
              key={patientId}
              prefix="/guardian"
              patientId={patientId}
            />
          </>
        ) : (
          <p className="callout" role="status">
            {patients.hasMore || patients.fetching
              ? lang === "ar"
                ? "جارٍ التحقق من ارتباط المريض…"
                : "Checking the patient's current link…"
              : lang === "ar"
                ? "المريض المختار غير متاح ضمن الروابط الحالية. اختر مريضًا مرتبطًا أو أعد تحميل القائمة."
                : "The selected patient is unavailable in your current links. Choose a linked patient or reload the list."}
            {!patients.hasMore && !patients.fetching && (
              <button type="button" onClick={patients.reload}>
                {lang === "ar" ? "إعادة تحميل المرضى" : "Reload Patients"}
              </button>
            )}
          </p>
        )}
      </State>
    </div>
  );
}
