import { useOperationFeedback } from "../shared/operation-feedback";
import { ActionButton } from "../shared/action-button";
import { useState, useRef } from "react";
import { ClipboardCheck } from "lucide-react";
import { api, type Row } from "../shared/api";
import { useApp } from "../shared/ui";
import { hasPermission } from "../workspaces/workspace-model";
import Modal from "../shared/modal";
import { useApplicationMutation } from "../access/application-access";

export function FinishConsultation({
  visit,
  hasUnsaved,
}: {
  visit: Row;
  hasUnsaved: () => boolean;
}) {
  const { actor, lang, online, changed, notify } = useApp(),
    ar = lang === "ar";
  const visitsWritable = useApplicationMutation("visits");
  const [open, setOpen] = useState(false),
    [version, setVersion] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback();
  const running = useRef(false),
    allowed = hasPermission(actor, "visits.finish");
  if (!allowed || visit.status !== "in_room" || visit.lifecycle === "closed")
    return null;
  const unsaved = hasUnsaved(),
    stale = open && version !== visit.version;
  async function finish() {
    if (
      running.current ||
      !online ||
      !allowed ||
      visit.lifecycle === "closed" ||
      !visitsWritable ||
      hasUnsaved() ||
      stale
    )
      return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await api(`/staff/visits/${visit.id}/finish`, "POST", {
        version,
      });
      setOpen(false);
      notify(
        ar
          ? "تم إنهاء الكشف وتحويل الزيارة إلى تم الكشف"
          : "Consultation finished and visit marked as consulted",
      );
      changed();
    } catch (e) {
      reportError(e);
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
          (ar ? "إنهاء الكشف: " : "Finish Consultation: ") + visit.patientName
        }
        data-tooltip={ar ? "إنهاء الكشف" : "Finish Consultation"}
        aria-description={ar ? "إنهاء الكشف" : "Finish Consultation"}
        disabled={!online || busy || !visitsWritable}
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
          title={ar ? "إنهاء الكشف" : "Finish Consultation"}
          subtitle={
            ar
              ? "مراجعة الكشف قبل إنهائه وإرساله"
              : "Review the consultation before finishing it"
          }
          onClose={() => !busy && setOpen(false)}
          closeLabel={ar ? "إغلاق" : "Close"}
        >
          <p>
            {ar
              ? "تسجيل خروج المريض من الغرفة وتحويل الزيارة إلى «تم الكشف»."
              : "Record the patient's room exit and mark the visit as consulted."}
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
          {inlineError && (
            <p className="callout" role="alert">
              {inlineError}
            </p>
          )}
          <div className="reception-dialog-footer">
            <ActionButton
              action="cancel"
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </ActionButton>
            <button
              type="button"
              className="primary"
              disabled={busy || !online || unsaved || stale || !visitsWritable}
              onClick={finish}
            >
              {ar ? "إنهاء الكشف" : "Finish Consultation"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
