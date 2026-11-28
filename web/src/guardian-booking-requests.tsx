import { fileDate } from "./patient-file-date";
import { useOperationFeedback, useOperationNotice } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ClipboardList,
  Clock3,
  History,
  Hourglass,
  Info,
  Stethoscope,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { ApiError, children, field, list, type Row } from "./api";
import { clinicWeeklyHours } from "./clinic-presentation";
import {
  Card,
  State,
  Badge,
  Empty,
  SelectPatient,
  day,
  date,
  time,
  useApp,
  useResource,
} from "./ui";
import Modal from "./modal";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import "./guardian-booking-requests.css";
import { commandAttempt, type CommandAttempt } from "./reception-state";
import { runReceptionAttempt } from "./reception-command";
import {
  HolidayDateField,
  useHolidayAvailability,
  requireHolidayAvailability,
} from "./holiday-availability";
import { receptionLabel, type BookingRequest } from "./reception-model";
import {
  AppointmentSchedule,
  LinkedAppointmentSchedule,
  compareAppointmentSchedule,
} from "./appointment-schedule";

const clinicClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const bookingCutoffMessage = (ar: boolean) =>
  ar
    ? "انتهى استقبال طلبات الحجز لهذا اليوم عند فتح العيادة. اختر يومًا لاحقًا."
    : "Today’s booking requests have closed because the clinic has opened. Choose a later day.";
const clockValue = (value: unknown) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? ""));
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : "";
};
const shiftDay = (value: string, offset: number) => {
  const next = new Date(value + "T12:00:00Z");
  next.setUTCDate(next.getUTCDate() + offset);
  return next.toISOString().slice(0, 10);
};
/**
 * Today's requests close at opening time. Future working days remain
 * available, and the server checks the cutoff when a request is submitted.
 */
function requestDayState(
  clinic: Row,
  selected: string,
  now: Date,
): "open" | "closed" | "cutoff" | "past" {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selected)) return "open";
  const today = day(now);
  if (selected < today) return "past";
  const weekly = clinicWeeklyHours(clinic);
  if (!weekly.length) return "open";
  const weekday = new Date(selected + "T12:00:00Z").getUTCDay();
  const hours = weekly.find((entry) => Number(entry.day) === weekday);
  if (!hours) return "closed";
  const opens = clockValue(hours.opens);
  if (selected === today && opens && clinicClock.format(now) >= opens)
    return "cutoff";
  return "open";
}
function nextRequestDay(clinic: Row, selected: string, now: Date) {
  const today = day(now);
  const start = selected < today ? today : shiftDay(selected, 1);
  for (let offset = 0; offset < 14; offset++) {
    const candidate = shiftDay(start, offset);
    if (requestDayState(clinic, candidate, now) === "open") return candidate;
  }
  return undefined;
}

/** A card heading with a small tinted icon chip, as on the guardian home. */
function sectionTitle(icon: ReactNode, text: string) {
  return (
    <span className="guardian-booking-title">
      <span className="guardian-booking-title-icon" aria-hidden="true">
        {icon}
      </span>
      <span>{text}</span>
    </span>
  );
}

function GuardianBookingCancellation({
  row,
  request,
  onClose,
  onSaved,
}: {
  row: Row;
  request: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { actor, lang, t, online, changed } = useApp(),
    ar = lang === "ar",
    owner = useRef(actor?.id).current;
  const [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    [uncertain, setUncertain] = useState(false);
  const attempt = useRef<CommandAttempt | undefined>(undefined),
    mounted = useRef(false),
    live = useRef(actor);
  live.current = actor;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const save = async () => {
    if (
      busy ||
      !online ||
      !reason.trim() ||
      !live.current ||
      live.current.id !== owner ||
      live.current.portal !== "guardian"
    )
      return;
    setBusy(true);
    setError("");
    const next = uncertain
      ? attempt.current
      : commandAttempt(
          attempt.current,
          `/guardian/${request ? "booking-requests" : "appointments"}/${row.id}/cancel`,
          "POST",
          { version: row.version, reason },
        );
    if (!next) return;
    attempt.current = next;
    try {
      const result = await runReceptionAttempt<Row>(next);
      if (
        !mounted.current ||
        !live.current ||
        live.current.id !== owner ||
        live.current.portal !== "guardian"
      )
        return;
      changed();
      if (result.outcome === "expired")
        reportError(
          ar
            ? "انتهى الطلب؛ لم ينشأ موعد"
            : "The request expired; no appointment was created",
        );
      onSaved();
    } catch (e) {
      if (mounted.current && live.current?.id === owner) {
        reportError(e);
        setUncertain(next.status === "uncertain");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  if (actor?.id !== owner || actor?.portal !== "guardian") return null;
  return (
    <Modal
      title={
        request
          ? ar
            ? "إلغاء طلب الحجز"
            : "Cancel Booking Request"
          : ar
            ? "إلغاء الموعد"
            : "Cancel Appointment"
      }
      onClose={onClose}
      closeLabel={t("close")}
    >
      <p>
        <PatientName>{row.patientName}</PatientName> ·{" "}
        {request ? (
          date(row.startAt, lang)
        ) : (
          <AppointmentSchedule appointment={row} lang={lang} />
        )}
      </p>
      {inlineError && <p role="alert">{inlineError}</p>}
      <label className="field">
        <span>
          {t("reason")}
          <RequiredMark />
        </span>
        <textarea
          placeholder={fieldPlaceholder(t("reason"), "textarea")}
          aria-label={t("reason")}
          aria-required="true"
          value={reason}
          disabled={busy || uncertain}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {uncertain && (
        <p className="callout" role="status">
          {ar
            ? "نتيجة الإلغاء غير مؤكدة؛ أعد نفس الطلب"
            : "Cancellation outcome is uncertain; retry the same request"}
        </p>
      )}
      <ActionButton
        action="cancel"
        busy={busy}
        disabled={busy || !online || !reason.trim()}
        onClick={() => void save()}
      >
        {uncertain
          ? ar
            ? "إعادة نفس الطلب"
            : "Retry Same Request"
          : ar
            ? "تأكيد الإلغاء"
            : "Confirm Cancellation"}
      </ActionButton>
    </Modal>
  );
}
export function GuardianBookingRequests({
  clinic,
  patientId: initialPatient,
}: {
  clinic: Row;
  patientId?: string;
}) {
  const {
      actor,
      lang,
      t,
      online,
      changed,
      workflowContext,
      updateWorkflowContext,
      notify,
    } = useApp(),
    ar = lang === "ar",
    owner = useRef(actor?.id).current;
  const [now, setNow] = useState(() => new Date());
  const [selectedDay, setDay] = useState(() => day()),
    [patientId, setPatient] = useState(
      initialPatient || workflowContext?.patientId || "",
    ),
    [visitType, setType] = useState(""),
    [priority, setPriority] = useState("normal"),
    [complaint, setComplaint] = useState(""),
    [notes, setNotes] = useState(""),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    setNotice = useOperationNotice(),
    [cancel, setCancel] = useState<{ row: Row; request: boolean } | null>(null);
  const attempt = useRef<CommandAttempt | undefined>(undefined),
    mounted = useRef(false),
    live = useRef(actor);
  live.current = actor;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(update, 60_000 - (current.getTime() % 60_000));
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const linked = useResource<Row>("/guardian/children?limit=25"),
    requests = useResource<BookingRequest[]>(
      "/guardian/booking-requests?limit=25",
    ),
    appointments = useResource<Row[]>(
      "/guardian/appointments?day=" + selectedDay + "&limit=25",
    );
  const types = list(clinic.visitTypes);
  const holiday = useHolidayAvailability(
    "guardianRequest",
    selectedDay,
    true,
    true,
  );
  const holidayBlocked =
    holiday.data?.days?.find((entry) => entry.date === selectedDay)?.allowed ===
    false;
  const dayState = requestDayState(clinic, selectedDay, now);
  const dayBlocked = holidayBlocked || dayState !== "open";
  const nextOpenDay =
    dayState === "open" ? undefined : nextRequestDay(clinic, selectedDay, now);
  const verified = children(linked.data).filter((child) =>
    field(child, "verified", true),
  );
  const contextPatient = initialPatient ?? workflowContext?.patientId ?? "";
  const previousContext = useRef(contextPatient);
  useEffect(() => {
    if (busy || uncertain || previousContext.current === contextPatient) return;
    previousContext.current = contextPatient;
    setPatient(contextPatient);
  }, [contextPatient, busy, uncertain]);
  // Context may identify a patient beyond the first loaded page. Resolve that
  // identity without silently choosing a different linked patient.
  useEffect(() => {
    if (
      patientId &&
      !verified.some((row) => row.id === patientId) &&
      linked.hasMore &&
      !linked.fetching &&
      !linked.error &&
      linked.data?.patientsHasMore !== false
    )
      linked.loadMore();
  }, [patientId, linked.data, linked.hasMore, linked.fetching, linked.error]);
  const selectedPatient = verified.find((row) => row.id === patientId);
  const patientIdentity = (row: Row) => (
    <span className="patient-name-with-badges">
      <PatientName>{row.patientName}</PatientName>
      <PatientNationalIdBadge
        patient={verified.find((child) => child.id === row.patientId)}
      />
    </span>
  );
  const canContinue = () =>
    mounted.current &&
    !!live.current &&
    live.current.id === owner &&
    live.current.portal === "guardian" &&
    !live.current.mustChangePassword;
  const submit = async (exact = false) => {
    if (
      busy ||
      !online ||
      !canContinue() ||
      (!exact &&
        (!selectedPatient ||
          !visitType ||
          holidayBlocked ||
          requestDayState(clinic, selectedDay, new Date()) !== "open" ||
          uncertain))
    )
      return;
    const next = exact
      ? attempt.current
      : commandAttempt(undefined, "/guardian/booking-requests", "POST", {
          patientId,
          // A day only: the clinic team chooses the time when it books.
          day: selectedDay,
          visitType,
          priority,
          chiefComplaint: complaint,
          notes,
        });
    if (!next) return;
    attempt.current = next;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!exact && next.status !== "confirmed") {
        await requireHolidayAvailability(
          "guardianRequest",
          selectedDay,
          lang,
          "guardian",
        );
        if (!canContinue() || attempt.current !== next) return;
      }
      await runReceptionAttempt<BookingRequest>(next);
      if (!canContinue() || attempt.current !== next) return;
      attempt.current = undefined;
      setUncertain(false);
      setComplaint("");
      setNotes("");
      setNotice(
        ar
          ? "أُرسل الطلب للمراجعة؛ الموعد لم يتأكد بعد"
          : "Request sent for review; the appointment is not confirmed yet",
      );
      changed();
      requests.reload();
    } catch (e) {
      if (canContinue() && attempt.current === next) {
        if (
          e instanceof ApiError &&
          (e.code === "clinic_closed" || e.code === "past_appointment")
        )
          reportError(
            ar
              ? "العيادة لا تستقبل طلبات لليوم المختار. اختر يومًا آخر."
              : "The clinic is not taking requests for the selected day. Choose another day.",
          );
        else reportError(e);
        setUncertain(next.status === "uncertain");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  if (
    actor?.id !== owner ||
    actor?.portal !== "guardian" ||
    actor.mustChangePassword
  )
    return null;
  const visitTypeName = (id: string) => {
    const type = types.find((entry) => entry.id === id);
    return type
      ? String(type[ar ? "nameAr" : "nameEn"] || type.nameAr || "")
      : "";
  };
  // Guardians read "Arrived" about their own child, not the staff "they came".
  const statusLabel = (status: string) =>
    status === "arrived"
      ? ar
        ? "تم الحضور"
        : "Arrived"
      : receptionLabel(status, lang);
  const urgentTag = (
    <span className="guardian-booking-tag" data-tone="urgent">
      <TriangleAlert size={14} aria-hidden="true" />
      {t("urgent")}
    </span>
  );
  const pending = (requests.data || []).filter(
    (row) => row.effectiveStatus === "pending",
  );
  const past = (requests.data || []).filter(
    (row) => row.effectiveStatus !== "pending",
  );
  const requestRows = (rows: BookingRequest[]) => (
    <div className="guardian-booking-request-list">
      {rows.map((row) => {
        const type = visitTypeName(row.visitType);
        return (
          <article
            className="guardian-booking-request-item"
            data-status={row.effectiveStatus}
            key={row.id}
          >
            <header>
              <strong>{patientIdentity(row)}</strong>
              <span className={`badge badge-${row.effectiveStatus}`}>
                {receptionLabel(row.effectiveStatus, lang)}
              </span>
            </header>
            <div className="guardian-booking-request-meta">
              <p className="guardian-booking-request-day">
                <CalendarDays size={16} aria-hidden="true" />
                {row.dayOnly ? (
                  <span>
                    {ar ? "اليوم المطلوب: " : "Requested Day: "}
                    <bdi>{fileDate(row.startAt, lang)}</bdi>
                  </span>
                ) : (
                  <span>
                    {ar ? "الوقت المطلوب: " : "Requested Time: "}
                    {date(row.startAt, lang)}
                  </span>
                )}
              </p>
              {(type || row.priority === "urgent") && (
                <p className="guardian-booking-tags">
                  {type && (
                    <span className="guardian-booking-tag">
                      <Stethoscope size={14} aria-hidden="true" />
                      {type}
                    </span>
                  )}
                  {row.priority === "urgent" && urgentTag}
                </p>
              )}
            </div>
            {row.chiefComplaint && (
              <p className="guardian-booking-request-note">
                {row.chiefComplaint}
              </p>
            )}
            {row.appointmentId && (
              <p className="current-booking-state">
                <CalendarClock size={16} aria-hidden="true" />
                <span>
                  {ar ? "الموعد الحالي: " : "Current Appointment: "}
                  {statusLabel(row.appointmentStatus || "")} ·{" "}
                  <LinkedAppointmentSchedule appointment={row} lang={lang} />
                </span>
              </p>
            )}
            {row.reason && (
              <p className="guardian-booking-request-reason">{row.reason}</p>
            )}
            {row.effectiveStatus === "pending" && (
              <ActionButton
                action="cancel"
                className="guardian-booking-cancel"
                onClick={() => setCancel({ row, request: true })}
              >
                {ar ? "إلغاء طلب الحجز" : "Cancel Booking Request"}
              </ActionButton>
            )}
          </article>
        );
      })}
    </div>
  );
  const appointmentWhen = (row: Row) => {
    const order = Number(row.bookingOrder);
    if (row.bookingDay && Number.isInteger(order) && order > 0)
      return (
        <div className="guardian-confirmed-when" data-kind="position">
          <span>{ar ? "دور الحجز" : "Position"}</span>
          <strong>
            <bdi dir="ltr">{order}</bdi>
          </strong>
        </div>
      );
    if (row.bookingDay)
      return (
        <div className="guardian-confirmed-when" data-kind="day">
          <CalendarDays size={18} aria-hidden="true" />
          <strong>
            <bdi>{fileDate(row.bookingDay, lang)}</bdi>
          </strong>
        </div>
      );
    return (
      <div className="guardian-confirmed-when" data-kind="time">
        <Clock3 size={18} aria-hidden="true" />
        <strong>
          <bdi>{time(row.startAt || row.slotAt, lang)}</bdi>
        </strong>
      </div>
    );
  };
  return (
    <div className="guardian-booking-requests">
      {inlineError && <p role="alert">{inlineError}</p>}

      {uncertain && (
        <div className="callout warning guardian-booking-uncertain">
          <p>
            {ar
              ? "نتيجة إرسال الطلب غير مؤكدة؛ أعد نفس الطلب قبل أي تعديل"
              : "The request submission outcome is uncertain; retry the same request before editing"}
          </p>
          <button disabled={busy || !online} onClick={() => void submit(true)}>
            {ar ? "إعادة نفس الطلب" : "Retry Same Request"}
          </button>
        </div>
      )}
      <div className="guardian-booking-layout">
        <Card
          className="guardian-booking-form-card"
          title={sectionTitle(
            <CalendarPlus size={18} />,
            ar ? "طلب حجز زيارة" : "Request a Visit",
          )}
          subtitle={
            ar
              ? "اختر المريض واليوم ونوع الزيارة، وسيؤكد فريق العيادة الموعد."
              : "Choose the patient, day and visit type; the clinic team confirms the appointment."
          }
        >
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <fieldset disabled={busy || uncertain || !online}>
              <State
                resource={{
                  ...linked,
                  hasMore:
                    linked.hasMore && linked.data?.patientsHasMore !== false,
                }}
                moreLabel={ar ? "تحميل مرضى إضافيين" : "Load More Patients"}
              >
                <SelectPatient
                  patients={verified}
                  value={patientId}
                  nameIcon={false}
                  onChange={(id) => {
                    setPatient(id);
                    updateWorkflowContext?.({
                      patientId: id,
                      patientName: verified.find((p) => p.id === id)?.name,
                      visitId: "",
                    });
                  }}
                />
                {!verified.length && (
                  <p className="callout">
                    {ar
                      ? "يتطلب طلب الموعد ارتباطًا موثّقًا بالمريض من العيادة."
                      : "Requesting an appointment requires a clinic-verified patient link."}
                  </p>
                )}
                {patientId && !selectedPatient && !linked.hasMore && (
                  <p className="callout" role="status">
                    {ar
                      ? "المريض المحدد غير موجود ضمن الروابط الحالية. اختر مريضًا مرتبطًا."
                      : "The selected patient is not in your current links. Choose a linked patient."}
                  </p>
                )}
              </State>
              <HolidayDateField
                action="guardianRequest"
                timed
                label={t("date")}
                value={selectedDay}
                onChange={(day) => setDay(day)}
                required
              />
              <label className="field">
                <span>
                  {t("visitType")}
                  <RequiredMark />
                </span>
                <select
                  aria-label={t("visitType")}
                  required
                  value={visitType}
                  onChange={(e) => setType(e.target.value)}
                >
                  <option value="" data-field-placeholder="true">
                    {fieldPlaceholder(t("visitType"), "select")}
                  </option>
                  {types
                    .filter((v) => v.enabled !== false)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v[ar ? "nameAr" : "nameEn"]}
                      </option>
                    ))}
                </select>
              </label>
              <fieldset className="guardian-priority-choice wide">
                <legend>{t("priority")}</legend>
                <div role="radiogroup" aria-label={t("priority")}>
                  {(["normal", "urgent"] as const).map((value) => (
                    <label key={value} data-value={value}>
                      <input
                        type="radio"
                        name="guardian-booking-priority"
                        value={value}
                        checked={priority === value}
                        onChange={() => setPriority(value)}
                      />
                      <span>
                        {value === "urgent" ? (
                          <TriangleAlert size={16} aria-hidden="true" />
                        ) : (
                          <CalendarCheck size={16} aria-hidden="true" />
                        )}
                        {t(value)}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {holidayBlocked ? (
                <p
                  className="callout warning wide guardian-booking-hint"
                  role="status"
                >
                  <TriangleAlert size={18} aria-hidden="true" />
                  <span>
                    {ar
                      ? "العيادة في إجازة في اليوم المختار. اختر يومًا آخر."
                      : "The clinic is on holiday on the selected day. Choose another day."}
                  </span>
                </p>
              ) : dayState !== "open" ? (
                <div
                  className="callout warning wide guardian-booking-hint guardian-booking-day-closed"
                  role="status"
                >
                  <TriangleAlert size={18} aria-hidden="true" />
                  <div>
                    <p>
                      {dayState === "cutoff"
                        ? bookingCutoffMessage(ar)
                        : dayState === "past"
                          ? ar
                            ? "انقضى اليوم المختار. اختر يومًا متاحًا لطلب الموعد."
                            : "The selected day has passed. Choose an available day to request an appointment."
                          : ar
                            ? "العيادة لا تعمل في هذا اليوم. اختر يومًا آخر لطلب الموعد."
                            : "The clinic is closed on this day. Choose another day to request an appointment."}
                    </p>
                    {nextOpenDay && (
                      <button type="button" onClick={() => setDay(nextOpenDay)}>
                        <CalendarCheck size={16} aria-hidden="true" />
                        {ar ? "أقرب يوم عمل: " : "Next Open Day: "}
                        <bdi>{fileDate(nextOpenDay, lang)}</bdi>
                      </button>
                    )}
                  </div>
                </div>
              ) : null}
              <label className="field wide">
                <span>{ar ? "الشكوى الرئيسية" : "Chief Complaint"}</span>
                <textarea
                  placeholder={fieldPlaceholder(
                    ar ? "الشكوى الرئيسية" : "Chief complaint",
                    "textarea",
                  )}
                  aria-label={ar ? "الشكوى الرئيسية" : "Chief Complaint"}
                  value={complaint}
                  onChange={(e) => setComplaint(e.target.value)}
                />
              </label>
              <label className="field wide">
                <span>{t("notes")}</span>
                <textarea
                  placeholder={fieldPlaceholder(t("notes"), "textarea")}
                  aria-label={t("notes")}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
              <ActionButton
                action="send"
                primary
                className="guardian-booking-submit"
                type="submit"
                busy={busy}
                disabled={
                  dayBlocked ||
                  !visitType ||
                  !verified.some((p) => p.id === patientId)
                }
              >
                {ar ? "إرسال طلب الحجز" : "Send Booking Request"}
              </ActionButton>
            </fieldset>
          </form>
        </Card>
        <div className="guardian-booking-side">
          <section className="guardian-confirmed-bookings">
            <Card
              title={sectionTitle(
                <CalendarCheck size={18} />,
                ar ? "الحجوزات المؤكدة" : "Confirmed Bookings",
              )}
              subtitle={
                ar
                  ? "تظهر هنا الزيارات المؤكدة للتاريخ المختار."
                  : "Shows confirmed visits for the selected date."
              }
              aside={
                <span className="guardian-booking-day-chip">
                  <CalendarDays size={15} aria-hidden="true" />
                  <bdi>{fileDate(selectedDay, lang)}</bdi>
                </span>
              }
            >
              <p className="guardian-booking-caption">
                <Info size={15} aria-hidden="true" />
                <span>
                  {ar
                    ? "طلبات المراجعة لا تظهر في هذا التقويم"
                    : "Requests awaiting review do not appear in this calendar"}
                </span>
              </p>
              <State resource={appointments}>
                {!appointments.data?.length ? (
                  <Empty context="guardianSelectedDayAppointments" />
                ) : (
                  <ol className="guardian-confirmed-list">
                    {[...appointments.data]
                      .sort(compareAppointmentSchedule)
                      .map((row) => {
                        const type = visitTypeName(field(row, "visitType"));
                        return (
                          <li key={row.id}>
                            <article
                              className="guardian-confirmed-item"
                              data-status={row.status}
                            >
                              {appointmentWhen(row)}
                              <div className="guardian-confirmed-body">
                                <div className="guardian-confirmed-heading">
                                  <strong>{patientIdentity(row)}</strong>
                                  <Badge status={row.status}>
                                    {statusLabel(row.status)}
                                  </Badge>
                                </div>
                                {(type || row.priority === "urgent") && (
                                  <p className="guardian-booking-tags">
                                    {type && (
                                      <span className="guardian-booking-tag">
                                        <Stethoscope
                                          size={14}
                                          aria-hidden="true"
                                        />
                                        {type}
                                      </span>
                                    )}
                                    {row.priority === "urgent" && urgentTag}
                                  </p>
                                )}
                                {row.status === "scheduled" && (
                                  <ActionButton
                                    action="cancel"
                                    className="guardian-booking-cancel"
                                    onClick={() =>
                                      setCancel({ row, request: false })
                                    }
                                  >
                                    {ar ? "إلغاء الموعد" : "Cancel Appointment"}
                                  </ActionButton>
                                )}
                              </div>
                            </article>
                          </li>
                        );
                      })}
                  </ol>
                )}
              </State>
            </Card>
          </section>
          <Card
            className="guardian-booking-requests-card"
            title={sectionTitle(
              <ClipboardList size={18} />,
              ar ? "طلبات حجز الزيارة" : "Visit Booking Requests",
            )}
            subtitle={
              ar
                ? "تابع الطلبات التي أرسلتها ولم تراجعها العيادة بعد."
                : "Track the requests you’ve sent that are still awaiting clinic review."
            }
            aside={
              pending.length ? (
                <span className="guardian-booking-count" data-tone="pending">
                  <bdi>{pending.length}</bdi>
                </span>
              ) : undefined
            }
          >
            <State resource={requests}>
              <h3 className="guardian-booking-subheading">
                <Hourglass size={16} aria-hidden="true" />
                {ar ? "بانتظار مراجعة العيادة" : "Awaiting Clinic Review"}
              </h3>
              {pending.length ? (
                requestRows(pending)
              ) : (
                <p className="guardian-booking-empty">
                  {requests.hasMore
                    ? ar
                      ? "لا توجد طلبات معلقة ضمن النتائج المعروضة. حمّل المزيد من الطلبات لمتابعة المراجعة."
                      : "No pending requests in the loaded results. Load more requests to continue reviewing."
                    : ar
                      ? "لا توجد طلبات بانتظار المراجعة."
                      : "No requests awaiting review."}
                </p>
              )}
              <details className="guardian-booking-history">
                <summary>
                  <History size={16} aria-hidden="true" />
                  <span>
                    {ar
                      ? "سجل طلبات حجز الزيارة"
                      : "Visit Booking Request History"}
                  </span>
                  {past.length > 0 && (
                    <span className="guardian-booking-count">
                      <bdi>{past.length}</bdi>
                    </span>
                  )}
                  <ChevronDown
                    className="guardian-booking-history-chevron"
                    size={18}
                    aria-hidden="true"
                  />
                </summary>
                {past.length ? (
                  requestRows(past)
                ) : (
                  <p className="guardian-booking-empty">
                    {ar
                      ? "لا توجد طلبات سابقة ضمن النتائج المحملة."
                      : "No past requests in the loaded results."}
                  </p>
                )}
              </details>
            </State>
          </Card>
        </div>
      </div>
      {cancel && (
        <GuardianBookingCancellation
          row={cancel.row}
          request={cancel.request}
          onClose={() => setCancel(null)}
          onSaved={() => {
            setCancel(null);
            appointments.reload();
            requests.reload();
          }}
        />
      )}
    </div>
  );
}
