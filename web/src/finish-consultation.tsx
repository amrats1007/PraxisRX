import { useState, useRef } from "react";
import { ClipboardCheck } from "lucide-react";
import { api, type Row } from "./api";
import { useApp } from "./ui";
import { hasPermission } from "./workspace-model";
import { PatientName } from "./patient-name";
import Modal from "./modal";
import {
  useApplicationMutation,
  useApplicationOpen,
} from "./application-access";

export function FinishConsultation({
  visit,
  hasUnsaved,
}: {
  visit: Row;
  hasUnsaved: () => boolean;
}) {
  const { actor, lang, online, changed, notify } = useApp(),
    ar = lang === "ar";
  const clinicalWritable = useApplicationMutation("clinical");
  const visitsOpen = useApplicationOpen("visits");
  const [open, setOpen] = useState(false),
    [version, setVersion] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const running = useRef(false),
    allowed = hasPermission(actor, "clinical.sign");
  if (!allowed || visit.status !== "in_room") return null;
  const unsaved = hasUnsaved(),
    stale = open && version !== visit.version;
  async function finish() {
    if (
      running.current ||
      !online ||
      !allowed ||
      !clinicalWritable ||
      !visitsOpen ||
      hasUnsaved() ||
      stale
    )
      return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await api(`/staff/visits/${visit.id}/finalize`, "POST", {
        version,
        exitRoom: true,
      });
      setOpen(false);
      notify(
        ar
          ? "تم إنهاء الكشف وتحويل الزيارة إلى تم الكشف"
          : "Consultation finished and visit marked consulted",
      );
      changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="clinical-finish-action"
        type="button"
        aria-label={
          (ar ? "إنهاء الكشف: " : "Finish consultation: ") + visit.patientName
        }
        title={ar ? "إنهاء الكشف" : "Finish consultation"}
        disabled={!online || busy || !clinicalWritable || !visitsOpen}
        onClick={(e) => {
          e.stopPropagation();
          setVersion(visit.version);
          setError("");
          setOpen(true);
        }}
      >
        <ClipboardCheck size={18} aria-hidden="true" />
      </button>
      {open && (
        <Modal
          title={ar ? "إنهاء الكشف" : "Finish consultation"}
          subtitle={<PatientName>{visit.patientName}</PatientName>}
          onClose={() => !busy && setOpen(false)}
          closeLabel={ar ? "إغلاق" : "Close"}
        >
          <p>
            {ar
              ? "سيتم توقيع المسودات المحفوظة لهذه الزيارة، وتسجيل خروج المريض من الغرفة وتحويل الزيارة إلى «تم الكشف»."
              : "The saved drafts for this visit will be signed, and the patient will leave the room with the visit marked consulted."}
          </p>
          {unsaved && (
            <p className="callout" role="alert">
              {ar
                ? "يوجد عمل غير محفوظ لهذه الزيارة. احفظه أولًا قبل إنهاء الكشف."
                : "This visit has unsaved work. Save it before finishing the consultation."}
            </p>
          )}
          {stale && (
            <p className="callout" role="alert">
              {ar
                ? "تغيّرت بيانات الزيارة. أغلق النافذة وراجع الزيارة قبل إعادة المحاولة."
                : "This visit changed. Close this dialog and review the current visit before trying again."}
            </p>
          )}
          {error && (
            <p className="callout" role="alert">
              {error}
            </p>
          )}
          <div className="reception-dialog-footer">
            <button
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="button"
              className="primary"
              disabled={
                busy ||
                !online ||
                unsaved ||
                stale ||
                !clinicalWritable ||
                !visitsOpen
              }
              onClick={finish}
            >
              {ar ? "إنهاء الكشف" : "Finish consultation"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
