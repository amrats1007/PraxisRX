import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Row } from "./api";
import { date, money, useApp, useResource } from "./ui";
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
import { receptionCapabilities, receptionLabel } from "./reception-model";
import { PatientIdentity } from "./patient-search";
import { VisitPayments } from "./visit-payments";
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
    [notice, setNotice] = useState(""),
    [savedBooking, setSavedBooking] = useState<Row | null>(null);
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
      (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(source.targetDate || "")
        ? source.targetDate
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
  const slotsPath = `/staff/appointments/slots?day=${encodeURIComponent(selectedDate)}&visitType=${encodeURIComponent(visitType)}`;
  const slots = useResource<Row[]>(
    c.tasks && c.booking && !receptionAccessPending && selectedDate && visitType
      ? slotsPath
      : null,
  );
  const selectedStart = fields.startAt || (slots.data || [])[0]?.startAt || "",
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
      !owns() ||
      (!exact && (unresolved || review || active))
    )
      return;
    const body: Row = {
      version: draft.versions.task,
      startAt: selectedStart,
      visitType,
      priority: fields.priority || "normal",
      source: fields.source || "doctor-followup",
      notes: fields.notes || "",
      ...(fields.capacityOverride ? { capacityOverride: true } : {}),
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
      if (!exact) {
        const available = await api<Row[]>(slotsPath);
        if (!allowed()) return;
        if (!available.some((r) => r.startAt === selectedStart)) {
          slots.reload();
          throw new Error(
            ar
              ? "الوقت لم يعد متاحًا؛ اختر موعدًا آخر"
              : "The time is no longer available; choose another appointment",
          );
        }
      }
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
        if (fields.paymentMode && fields.paymentMode !== "later")
          setSavedBooking(context);
        else onSaved(context);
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
        <strong>{snapshot.patientName || snapshot.patientId}</strong>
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
          {date(active.startAt, lang)} · {receptionLabel(active.status, lang)}
        </p>
      )}
      {review && !unresolved && !savedBooking && (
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
        disabled={busy || unresolved || review || !!active || !!savedBooking}
      >
        <div className="form-grid">
          <label className="field">
            <span>{ar ? "تاريخ الموعد" : "Appointment date"}</span>
            <input
              aria-label={ar ? "تاريخ الموعد" : "Appointment date"}
              type="date"
              value={selectedDate}
              onChange={(e) => patch({ date: e.target.value, startAt: "" })}
            />
          </label>
          <label className="field">
            <span>{ar ? "نوع الزيارة" : "Visit type"}</span>
            <select
              aria-label={ar ? "نوع الزيارة" : "Visit type"}
              value={visitType}
              onChange={(e) =>
                patch({ visitType: e.target.value, startAt: "" })
              }
            >
              {types.map((r: Row) => (
                <option key={r.id} value={r.id}>
                  {ar ? r.nameAr || r.nameEn : r.nameEn || r.nameAr}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{ar ? "الوقت المتاح" : "Available time"}</span>
            <select
              aria-label={ar ? "الوقت المتاح" : "Available time"}
              value={selectedStart}
              onChange={(e) => patch({ startAt: e.target.value })}
            >
              {!slots.data?.length && (
                <option value="">
                  {ar
                    ? "اختر تاريخًا ووقتًا متاحًا"
                    : "Choose a date and available time"}
                </option>
              )}
              {(slots.data || []).map((r) => (
                <option key={r.startAt} value={r.startAt}>
                  {date(r.startAt, lang)}
                </option>
              ))}
            </select>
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
      {slots.error && <p role="alert">{slots.error}</p>}
      <div className="registration-price">
        <div>
          <small>{ar ? "رسوم الكشف" : "Visit fee"}</small>
          <strong>
            {money(
              (slots.data || []).find((r) => r.startAt === selectedStart)
                ?.priceMinor ??
                types.find((r: Row) => r.id === visitType)?.priceMinor ??
                0,
              lang,
            )}
          </strong>
        </div>
        <select
          aria-label={ar ? "تسجيل الدفع" : "Payment treatment"}
          disabled={!c.recordPayment || busy || unresolved || !!savedBooking}
          value={fields.paymentMode || "later"}
          onChange={(e) => patch({ paymentMode: e.target.value })}
        >
          <option value="later">
            {ar ? "تسجيل الدفع لاحقًا" : "Record payment later"}
          </option>
          {c.recordPayment && (
            <>
              <option value="cash">
                {ar ? "دفع نقدي الآن" : "Cash payment now"}
              </option>
              <option value="transfer">
                {ar ? "تحويل بانتظار التحقق" : "Transfer awaiting verification"}
              </option>
            </>
          )}
        </select>
      </div>
      <p className="muted">
        {ar
          ? "اختيار الموعد يحجز الزيارة ويكمل مهمة المتابعة معًا؛ لا يُثبت حضور الطفل."
          : "Confirming reserves the appointment and completes the follow-up task together. Arrival is recorded when the child attends."}
      </p>
      {savedBooking && (
        <VisitPayments
          patientId={savedBooking.patientId}
          appointmentId={savedBooking.appointmentId}
          clinic={clinic}
          draftKey={key + ":payment"}
          preferredMethod={fields.paymentMode}
        />
      )}
      <div className="reception-dialog-footer">
        <small>
          {ar
            ? "الحجز لا يُثبت الحضور"
            : "Arrival is recorded when the child attends"}
        </small>
        {savedBooking ? (
          <button className="primary" onClick={() => onSaved(savedBooking)}>
            {ar ? "تم" : "Done"}
          </button>
        ) : unresolved ? (
          <button disabled={busy || !online} onClick={() => execute(true)}>
            {ar ? "إعادة نفس محاولة الحجز" : "Retry same booking"}
          </button>
        ) : (
          <button
            className="primary"
            disabled={
              busy ||
              !online ||
              review ||
              !!active ||
              !selectedStart ||
              slots.fetching ||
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
