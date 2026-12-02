import { useOperationFeedback } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import { CalendarX2, RotateCcw } from "lucide-react";
import type { Row } from "./api";
import Modal from "./modal";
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
  const [error, setError, reportError, inlineError] = useOperationFeedback();
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const allowed =
    receptionCapabilities(actor).bookingDelete &&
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
      title={ar ? "إلغاء الزيارة" : "Cancel Visit"}
      subtitle={
        ar
          ? "سبب الإلغاء وتأكيد إلغاء الزيارة"
          : "Cancellation reason and confirmation"
      }
      closeLabel={t("close")}
      onClose={onClose}
    >
      <div className="visit-preparation">
        <form
          id="reception-cancel-booking-form"
          className="reception-cancellation-form form-grid"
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
                notify(ar ? "تم إلغاء الزيارة" : "Visit cancelled");
                onSaved();
              }
            } catch (failure) {
              if (mounted.current) reportError(failure);
            } finally {
              if (mounted.current) setBusy(false);
            }
          }}
        >
          <label className="field wide">
            <span>
              {ar ? "سبب إلغاء الزيارة" : "Cancellation Reason"}
              <b className="required" aria-hidden="true">
                {" "}
                *
              </b>
            </span>
            <input
              placeholder={fieldPlaceholder(
                ar ? "سبب إلغاء الزيارة" : "Cancellation reason",
                "text",
              )}
              name="reason"
              type="text"
              aria-label={ar ? "سبب إلغاء الزيارة" : "Cancellation Reason"}
              required={!unresolved}
              maxLength={10000}
              value={reason}
              disabled={busy || unresolved}
              onChange={(event) => {
                setReason(event.target.value);
                draft.sections.appointmentCancel = {
                  reason: event.target.value,
                };
              }}
            />
          </label>
        </form>
        {uncertain && (
          <p className="callout" role="status">
            {ar
              ? "لم تتأكد نتيجة الإلغاء. إعادة المحاولة تستخدم نفس الطلب للتحقق من نتيجته."
              : "The cancellation outcome is unconfirmed. Retry checks the same request."}
          </p>
        )}
        {pending && (
          <p className="callout" role="status">
            {ar
              ? "طلب الإلغاء جارٍ. المتابعة تنتظر نتيجة نفس الطلب."
              : "Cancellation is in progress. Continue waits for the same request."}
          </p>
        )}
        {inlineError && <p role="alert">{inlineError}</p>}
        <div className="reception-dialog-footer reception-preparation-footer">
          <ActionButton
            action="close"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            {ar ? "رجوع" : "Back"}
          </ActionButton>
          <div className="reception-preparation-save-action">
            <ActionButton
              busy={busy}
              action="cancel"
              icon={
                uncertain ? (
                  <RotateCcw size={17} aria-hidden="true" />
                ) : (
                  <CalendarX2 size={17} aria-hidden="true" />
                )
              }
              type="submit"
              form="reception-cancel-booking-form"
              className="primary"
              disabled={busy || !online || (!unresolved && !reason.trim())}
            >
              {busy
                ? ar
                  ? "جارٍ الإلغاء…"
                  : "Cancelling…"
                : pending
                  ? ar
                    ? "متابعة الإلغاء"
                    : "Continue Cancellation"
                  : uncertain
                    ? ar
                      ? "إعادة محاولة الإلغاء"
                      : "Retry Cancellation"
                    : ar
                      ? "تأكيد الإلغاء"
                      : "Confirm Cancellation"}
            </ActionButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
