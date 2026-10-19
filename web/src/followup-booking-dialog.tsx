import { useEffect, useRef, useState } from "react";
import { useApplicationGate } from "./application-access";
import { PatientName } from "./patient-name";
import { api, ApiError, type Row } from "./api";
import { money, timestamp, useApp, useResource } from "./ui";
import Modal from "./modal";
import {
  commandAttempt,
  receptionCommandPermissions,
  type ReceptionDraft,
} from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";
import {
  receptionCapabilities,
  receptionLabel,
  receptionPatientReference,
  requestBookingDay,
} from "./reception-model";
import { PatientIdentity } from "./patient-search";
import { VisitPaymentChoice } from "./visit-payment-choice";
import { AppointmentSchedule } from "./appointment-schedule";
export function FollowupBookingDialog({
  clinic,
  task,
  onClose,
  onSaved,
}: {
  clinic: Row;
  task: Row;
  onClose: () => void;
  onSaved: (context: Row) => void;
}) {
  const applicationWritable = useApplicationGate();
  const {
      actor,
      lang,
      t,
      receptionDrafts,
      receptionAccessPending,
      changed,
      online,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    owner = useRef(actor?.id).current,
    key = `task-booking:${task.id}`;
  const [draft] = useState<ReceptionDraft>(
    () =>
      receptionDrafts.current[key] ||
      (receptionDrafts.current[key] = {
        key,
        context: {
          patientId: task.patientId,
          patientName: task.patientName,
          visitId: task.visitId,
          taskId: task.id,
        },
        completedStages: [],
        versions: { task: task.version },
        sections: { taskReview: { task }, taskBooking: {} },
        attempts: {},
      }),
  );
  const [, render] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const mounted = useRef(true),
    live = useRef({ actor, c, receptionAccessPending });
  live.current = { actor, c, receptionAccessPending };
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const snapshot = draft.sections.taskReview?.task || task,
    source = snapshot.source || {},
    fields = draft.sections.taskBooking || {},
    types = (clinic.visitTypes || []).filter((r: Row) => r.enabled !== false),
    visitType =
      fields.visitType ||
      types.find((r: Row) => r.id === source.type)?.id ||
      types[0]?.id ||
      "",
    selectedDate =
      fields.date ??
      (fields.startAt
        ? requestBookingDay(fields.startAt)
        : /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(source.targetDate || "")
          ? source.targetDate
          : ""),
    selectedTime =
      fields.time ??
      (fields.startAt
        ? new Intl.DateTimeFormat("en-GB", {
            timeZone: "Africa/Cairo",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }).format(new Date(fields.startAt))
        : "");
  const owns = () =>
    mounted.current &&
    live.current.actor?.id === owner &&
    !live.current.actor?.mustChangePassword &&
    !live.current.receptionAccessPending &&
    !!live.current.actor &&
    receptionCommandPermissions(live.current.actor)["task.book"] &&
    receptionDrafts.current[key] === draft;
  const current = useResource<Row>(
    c.tasks && !receptionAccessPending ? `/staff/tasks/${task.id}` : null,
  );
  const patient = useResource<Row>(
    c.registryRead && c.tasks && !receptionAccessPending
      ? "/staff/patients/" + encodeURIComponent(task.patientId)
      : null,
  );
  const selectedStart = fields.startAt || "",
    attempt = draft.attempts["task.book"],
    unresolved =
      !!attempt &&
      (attempt.status === "uncertain" || isReceptionAttemptRunning(attempt)),
    review =
      !!draft.versions["reviewRequired:task.book"] ||
      (!!current.data &&
        (current.data.version !== draft.versions.task ||
          current.data.bookingEligible === false)),
    active = current.data
      ? current.data.activeAppointment
      : snapshot.activeAppointment;
  const adoptCurrent = async () => {
    if (busy || unresolved || !owns()) return;
    setBusy(true);
    setError("");
    try {
      const fresh = await api<Row>(`/staff/tasks/${task.id}`);
      if (!owns()) return;
      if (
        fresh.kind !== "followup" ||
        fresh.status !== "pending" ||
        fresh.bookingEligible !== true ||
        fresh.activeAppointment
      ) {
        current.reload();
        throw new Error(
          ar
            ? "المهمة الحالية تحتاج مراجعة قبل الحجز"
            : "The current task requires review before booking",
        );
      }
      draft.sections.taskReview = { task: fresh };
      draft.versions.task = fresh.version;
      delete draft.versions["reviewRequired:task.book"];
      delete draft.attempts["task.book"];
      setNotice(
        ar
          ? "تمت مراجعة المهمة الحالية؛ اختر الموعد قبل تأكيد الحجز"
          : "Current task reviewed; choose the appointment before confirming",
      );
      current.reload();
    } catch (e) {
      if (owns()) setError((e as Error).message);
    } finally {
      if (mounted.current) {
        setBusy(false);
        render((v) => v + 1);
      }
    }
  };
  const patch = (value: Row) => {
    draft.sections.taskBooking = { ...fields, ...value };
    render((v) => v + 1);
  };
  const execute = async (exact = false) => {
    if (
      busy ||
      !online ||
      !applicationWritable("appointments") ||
      !applicationWritable("tasks") ||
      !owns() ||
      (!exact && (unresolved || review || active))
    )
      return;
    if (
      !exact &&
      (!selectedStart ||
        !Number.isFinite(Date.parse(selectedStart)) ||
        !visitType)
    ) {
      setError(
        ar ? "أدخل تاريخ ووقت الموعد" : "Enter the appointment date and time",
      );
      return;
    }
    const body: Row = {
      version: draft.versions.task,
      startAt: selectedStart,
      visitType,
      priority: fields.priority || "normal",
      source: fields.source || "doctor-followup",
      notes: fields.notes || "",
      paymentMode: fields.paymentMode || "later",
      ...(fields.paymentMode === "transfer"
        ? {
            transferType:
              fields.transferType === "wallet" ? "wallet" : "instapay",
          }
        : {}),
    };
    const action = exact
      ? draft.attempts["task.book"]
      : commandAttempt(
          draft.attempts["task.book"],
          `/staff/tasks/${task.id}/book`,
          "POST",
          body,
        );
    if (!action) return;
    draft.attempts["task.book"] = action;
    setBusy(true);
    setError("");
    setNotice("");
    const allowed = () => owns() && draft.attempts["task.book"] === action;
    try {
      const result = await runReceptionAttempt<Row>(action);
      if (!allowed()) return;
      const fresh = await api<Row>(`/staff/tasks/${task.id}`);
      if (!allowed()) return;
      changed();
      current.reload();
      if (
        fresh.status === "completed" &&
        fresh.activeAppointment?.status === "scheduled" &&
        fresh.activeAppointment.id === result.appointment?.id
      ) {
        draft.sections.taskReview = { task: fresh };
        draft.versions.task = fresh.version;
        draft.completedStages.push("task.book");
        const context = {
          patientId: result.appointment.patientId,
          appointmentId: result.appointment.id,
          taskId: task.id,
        };
        onSaved(context);
        return;
      }
      draft.versions["reviewRequired:task.book"] = 1;
      setNotice(
        ar
          ? "راجع سجل المهمة والموعد الحالي قبل أي إجراء آخر"
          : "Review the task history and current appointment before another action",
      );
    } catch (e) {
      if (!allowed()) return;
      setError((e as Error).message);
      if (
        e instanceof ApiError &&
        [
          "conflict",
          "idempotency_conflict",
          "task_booking_review_required",
          "followup_source_required",
          "forbidden",
          "not_found",
          "policy_acknowledgement_required",
        ].includes(e.code)
      )
        draft.versions["reviewRequired:task.book"] = 1;
      current.reload();
    } finally {
      if (mounted.current) {
        setBusy(false);
        render((v) => v + 1);
      }
    }
  };
  if (
    actor?.id !== owner ||
    actor?.mustChangePassword ||
    !c.tasks ||
    !c.booking ||
    receptionAccessPending ||
    receptionDrafts.current[key] !== draft
  )
    return null;
  return (
    <Modal
      id="reception-followup-dialog"
      title={ar ? "حجز الإعادة بأمر الطبيب" : "Book doctor follow-up"}
      subtitle={
        ar
          ? "الموعد المقترح وتعليمات الطبيب في نافذة واحدة"
          : "Review the requested appointment and doctor's instructions together"
      }
      onClose={onClose}
      closeLabel={ar ? "إغلاق" : "Close"}
    >
      <div className="task-source">
        {patient.data && <PatientIdentity patient={patient.data} />}
        <strong>
          <PatientName>
            {snapshot.patientName || receptionPatientReference(snapshot)}
          </PatientName>
        </strong>
        <span>
          {ar ? "الطبيب: " : "Doctor: "}
          {source.doctorName || "—"}
        </span>
        <span>
          {ar ? "الزيارة الأصلية: " : "Source visit: "}
          {snapshot.visitId}
        </span>
        <span>
          {source.targetDate
            ? `${ar ? "التاريخ المطلوب" : "Target date"}: ${source.targetDate}`
            : `${ar ? "الوصف الزمني" : "Timeframe"}: ${source.timeframe || "—"}`}
        </span>
        <p>{source.instructions}</p>
      </div>
      {(error || notice) && (
        <p role={error ? "alert" : "status"}>{error || notice}</p>
      )}
      {active && (
        <p className="callout">
          {ar ? "الموعد المرتبط الحالي: " : "Current linked appointment: "}
          <AppointmentSchedule appointment={active} lang={lang} /> ·{" "}
          {receptionLabel(active.status, lang)}
        </p>
      )}
      {review && !unresolved && (
        <p className="callout">
          {ar
            ? "تغيّرت المهمة أو يتطلب مصدرها مراجعة. أغلق النافذة وراجع سجل المهمة؛ لا يُنشأ حجز بديل تلقائيًا."
            : "The task or its source needs review. Close this dialog and review task history; no replacement is booked automatically."}
        </p>
      )}
      {review &&
        !unresolved &&
        current.data?.kind === "followup" &&
        current.data?.status === "pending" &&
        current.data?.bookingEligible === true &&
        !active && (
          <button
            disabled={busy || !online || current.fetching}
            onClick={adoptCurrent}
          >
            {ar
              ? "استخدام المهمة الحالية بعد مراجعتها"
              : "Use reviewed current task"}
          </button>
        )}
      <div className="registration-mode-choice">
        <button type="button" disabled aria-pressed="false">
          {ar ? "زيارة اليوم" : "Today visit"}
        </button>
        <button type="button" aria-pressed="true" disabled>
          {ar ? "حجز موعد" : "Book appointment"}
        </button>
      </div>
      <fieldset
        disabled={
          busy ||
          unresolved ||
          review ||
          !!active ||
          !applicationWritable("appointments") ||
          !applicationWritable("tasks")
        }
      >
        <div className="form-grid">
          <label className="field">
            <span>{ar ? "تاريخ الموعد" : "Appointment date"}</span>
            <input
              aria-label={ar ? "تاريخ الموعد" : "Appointment date"}
              type="date"
              lang="en"
              value={selectedDate}
              onChange={(e) =>
                patch({
                  date: e.target.value,
                  startAt:
                    e.target.value && selectedTime
                      ? timestamp(`${e.target.value}T${selectedTime}`)
                      : "",
                })
              }
            />
          </label>
          <label className="field">
            <span>{ar ? "نوع الزيارة" : "Visit type"}</span>
            <select
              aria-label={ar ? "نوع الزيارة" : "Visit type"}
              value={visitType}
              onChange={(e) => patch({ visitType: e.target.value })}
            >
              {types.map((r: Row) => (
                <option key={r.id} value={r.id}>
                  {ar ? r.nameAr || r.nameEn : r.nameEn || r.nameAr}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{ar ? "وقت الموعد" : "Appointment time"}</span>
            <input
              type="time"
              lang="en"
              aria-label={ar ? "وقت الموعد" : "Appointment time"}
              value={selectedTime}
              onChange={(e) =>
                patch({
                  time: e.target.value,
                  startAt:
                    selectedDate && e.target.value
                      ? timestamp(`${selectedDate}T${e.target.value}`)
                      : "",
                })
              }
            />
          </label>
          <label className="field">
            <span>{ar ? "الأولوية" : "Priority"}</span>
            <select
              aria-label={ar ? "الأولوية" : "Priority"}
              value={fields.priority || "normal"}
              onChange={(e) => patch({ priority: e.target.value })}
            >
              {["normal", "urgent"].map((value) => (
                <option key={value} value={value}>
                  {receptionLabel(value, lang)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{ar ? "مصدر الحجز" : "Booking source"}</span>
            <select
              aria-label={ar ? "مصدر الحجز" : "Booking source"}
              value={fields.source || "doctor-followup"}
              onChange={(e) => patch({ source: e.target.value })}
            >
              <option value="doctor-followup">
                {ar ? "إعادة الطبيب" : "Doctor follow-up"}
              </option>
              <option value="phone">{receptionLabel("phone", lang)}</option>
              <option value="staff">{receptionLabel("staff", lang)}</option>
            </select>
          </label>
          <label className="field wide">
            <span>{ar ? "ملاحظات الحجز" : "Booking notes"}</span>
            <textarea
              aria-label={ar ? "ملاحظات الحجز" : "Booking notes"}
              value={fields.notes || ""}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>
        </div>
      </fieldset>
      <div className="registration-price">
        <div>
          <small>{ar ? "رسوم الكشف" : "Visit fee"}</small>
          <strong>
            {money(
              (fields.priority === "urgent"
                ? (types.find((r: Row) => r.id === visitType)
                    ?.urgentPriceMinor ??
                  types.find((r: Row) => r.id === visitType)?.priceMinor)
                : types.find((r: Row) => r.id === visitType)?.priceMinor) ?? 0,
              lang,
            )}
          </strong>
        </div>
        <VisitPaymentChoice
          disabled={busy || !!unresolved}
          mode={fields.paymentMode || "later"}
          transferType={
            fields.transferType === "wallet" ? "wallet" : "instapay"
          }
          onModeChange={(paymentMode) => patch({ paymentMode })}
          onTransferTypeChange={(transferType) => patch({ transferType })}
        />
      </div>
      <p className="muted">
        {ar
          ? "اختيار الموعد يحجز الزيارة ويكمل مهمة المتابعة معًا؛ لا يُثبت حضور الطفل."
          : "Confirming reserves the appointment and completes the follow-up task together. Arrival is recorded when the child attends."}
      </p>
      <div className="reception-dialog-footer">
        <small>
          {ar
            ? "الحجز لا يُثبت الحضور"
            : "Arrival is recorded when the child attends"}
        </small>
        {unresolved && !busy ? (
          <button
            disabled={
              busy ||
              !online ||
              !applicationWritable("appointments") ||
              !applicationWritable("tasks")
            }
            onClick={() => execute(true)}
          >
            {ar ? "إعادة نفس محاولة الحجز" : "Retry same booking"}
          </button>
        ) : (
          <button
            className="primary"
            disabled={
              busy ||
              !online ||
              !applicationWritable("appointments") ||
              !applicationWritable("tasks") ||
              review ||
              !!active ||
              !selectedStart ||
              !visitType ||
              current.fetching
            }
            onClick={() => execute()}
          >
            {ar ? "تأكيد حجز المتابعة" : "Confirm follow-up booking"}
          </button>
        )}
      </div>
    </Modal>
  );
}
