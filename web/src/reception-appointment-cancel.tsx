import { useEffect, useRef, useState } from "react";
import type { Row } from "./api";
import Modal from "./modal";
import { PatientIdentity } from "./patient-search";
import { receptionCapabilities } from "./reception-model";
import { commandAttempt, type ReceptionDraft } from "./reception-state";
import {
  isReceptionAttemptRunning,
  runReceptionAttempt,
} from "./reception-command";
import { useApp } from "./ui";

export function ReceptionAppointmentCancel({
  appointment,
  onClose,
  onSaved,
}: {
  appointment: Row;
  onClose: () => void;
  onSaved: () => void;
}) {
  const {
    actor,
    lang,
    t,
    online,
    receptionAccessPending,
    receptionDrafts,
    changed,
    notify,
  } = useApp();
  const ar = lang === "ar";
  const key = `appointment-cancel:${appointment.id}`;
  const [draft] = useState<ReceptionDraft>(
    () =>
      receptionDrafts.current[key] ||
      (receptionDrafts.current[key] = {
        key,
        context: {
          patientId: appointment.patientId,
          appointmentId: appointment.id,
        },
        completedStages: [],
        versions: {},
        sections: { appointmentCancel: {} },
        attempts: {},
      }),
  );
  const [reason, setReason] = useState(
    draft.sections.appointmentCancel?.reason || "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const allowed =
    receptionCapabilities(actor).booking &&
    !actor?.mustChangePassword &&
    !receptionAccessPending;
  const live = useRef({ allowed, actorId: actor?.id });
  live.current = { allowed, actorId: actor?.id };
  const owner = useRef(actor?.id).current;
  const uncertain =
    draft.attempts["appointment.cancel"]?.status === "uncertain";
  const retainedAttempt = draft.attempts["appointment.cancel"];
  const pending =
    !!retainedAttempt && isReceptionAttemptRunning(retainedAttempt);
  const unresolved = uncertain || pending;
  if (!allowed) return null;
  return (
    <Modal
      id="reception-cancel-booking-dialog"
      title={ar ? "إلغاء الموعد" : "Cancel appointment"}
      subtitle={
        ar
          ? "مراجعة الحجز وتوثيق سبب الإلغاء"
          : "Review the booking and record the cancellation reason"
      }
      closeLabel={t("close")}
      onClose={onClose}
    >
      <form
        className="reception-cancellation-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            busy ||
            !online ||
            !live.current.allowed ||
            live.current.actorId !== owner
          )
            return;
          const previous = draft.attempts["appointment.cancel"];
          const attempt =
            previous &&
            (previous.status === "uncertain" ||
              isReceptionAttemptRunning(previous))
              ? previous
              : commandAttempt(
                  previous,
                  `/staff/appointments/${appointment.id}/cancel`,
                  "POST",
                  { version: appointment.version, reason: reason.trim() },
                );
          draft.attempts["appointment.cancel"] = attempt;
          setBusy(true);
          setError("");
          try {
            await runReceptionAttempt(attempt);
            if (receptionDrafts.current[key] === draft)
              delete receptionDrafts.current[key];
            changed();
            if (
              mounted.current &&
              live.current.allowed &&
              live.current.actorId === owner
            ) {
              notify(t("success"));
              onSaved();
            }
          } catch (failure) {
            if (mounted.current) setError((failure as Error).message);
          } finally {
            if (mounted.current) setBusy(false);
          }
        }}
      >
        <div className="reception-registration-identity">
          <PatientIdentity
            patient={{
              ...appointment,
              id: appointment.canonicalPatientId || appointment.patientId,
              name: appointment.patientName,
            }}
          />
        </div>
        <label>
          {ar ? "سبب إلغاء الموعد" : "Cancellation reason"}
          <textarea
            required={!unresolved}
            maxLength={10000}
            value={reason}
            disabled={busy || unresolved}
            onChange={(event) => {
              setReason(event.target.value);
              draft.sections.appointmentCancel = { reason: event.target.value };
            }}
          />
        </label>
        {uncertain && (
          <p role="status">
            {ar
              ? "لم تتأكد نتيجة الإلغاء. إعادة المحاولة تستخدم نفس الطلب للتحقق من نتيجته."
              : "The cancellation outcome is unconfirmed. Retry checks the same request."}
          </p>
        )}
        {pending && (
          <p role="status">
            {ar
              ? "طلب الإلغاء جارٍ. المتابعة تنتظر نتيجة نفس الطلب."
              : "Cancellation is in progress. Continue waits for the same request."}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="reception-dialog-footer">
          <button type="button" disabled={busy} onClick={onClose}>
            {ar ? "العودة للحجز" : "Back to booking"}
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || !online || (!unresolved && !reason.trim())}
          >
            {busy
              ? t("loading")
              : pending
                ? ar
                  ? "متابعة الإلغاء"
                  : "Continue cancellation"
                : uncertain
                  ? ar
                    ? "إعادة محاولة الإلغاء"
                    : "Retry cancellation"
                  : ar
                    ? "تأكيد إلغاء الموعد"
                    : "Confirm cancellation"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
