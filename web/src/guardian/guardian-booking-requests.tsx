import { fileDate } from "../patients/patient-file-date";
import { useFingerInput } from "../shared/device-class";
import { useOperationFeedback, useOperationNotice } from "../shared/operation-feedback";
import { ActionButton } from "../shared/action-button";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { PageModuleLoading } from "../shared/page-module-boundary";
import { useEffect, useRef, useState } from "react";
import {
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Clock3,
  History,
  Hourglass,
  Stethoscope,
  TriangleAlert,
} from "lucide-react";
import { ApiError, children, field, list, type Row } from "../shared/api";
import { clinicDayPeriods, clinicWeeklyHours } from "../clinic-settings/clinic-presentation";
import {
  Card,
  State,
  Empty,
  SelectPatient,
  day,
  date,
  useApp,
  useResource,
} from "../shared/ui";
import Modal from "../shared/modal";
import { PatientName } from "../patients/patient-name";
import { NumericDateInput } from "../shared/numeric-date-input";
import "./guardian-booking-requests.css";
import "./guardian-booking-tags.css";
import { commandAttempt, type CommandAttempt } from "../reception/reception-state";
import { runReceptionAttempt } from "../reception/reception-command";
import {
  HolidayDateField,
  useHolidayAvailability,
  requireHolidayAvailability,
} from "../scheduling/holiday-availability";
import {
  receptionLabel,
  requestBookingDay,
  type BookingRequest,
  type BookingTestResult,
} from "../reception/reception-model";
import { ReceptionPagination } from "../reception/reception-pagination";
import {
  BookingTestResultsEditor,
  BookingTestResultsList,
  bookingTestResultsFutureDate,
  bookingTestResultsIncomplete,
  bookingTestResultsPayload,
  type BookingTestResultDraft,
} from "../investigations/booking-test-results";
import {
  AppointmentSchedule,
  compareAppointmentSchedule,
} from "../scheduling/appointment-schedule";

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
 * Today's requests close when the first period opens. Future working days remain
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
  const hours = clinicDayPeriods(weekly, weekday)[0];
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
      className="guardian-booking-cancellation"
      title={
        request
          ? ar
            ? "إلغاء طلب الحجز"
            : "Cancel Booking Request"
          : ar
            ? "إلغاء الحجز"
            : "Cancel Booking"
      }
      subtitle={
        ar
          ? "تأكيد الإلغاء لا يمكن التراجع عنه"
          : "Cancellation cannot be undone"
      }
      onClose={onClose}
      closeLabel={t("close")}
      footer={
        <div className="guardian-booking-cancellation-actions">
          <button type="button" className="system-action" onClick={onClose}>
            {t("back")}
          </button>
          <ActionButton
            action="cancel"
            type="button"
            className="guardian-booking-cancellation-confirm"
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
        </div>
      }
    >
      <div className="guardian-booking-cancellation-summary">
        <strong>
          <PatientName>{row.patientName}</PatientName>
        </strong>
        <p className="guardian-booking-cancellation-date">
          <CalendarDays size={16} aria-hidden="true" />
          {request ? (
            <bdi>
              {row.dayOnly
                ? fileDate(row.startAt, lang)
                : date(row.startAt, lang)}
            </bdi>
          ) : (
            <AppointmentSchedule appointment={row} lang={lang} />
          )}
        </p>
      </div>
      <label className="field">
        <span>
          {t("reason")}
          <RequiredMark />
        </span>
        <textarea
          placeholder={fieldPlaceholder(t("reason"), "textarea")}
          aria-label={t("reason")}
          aria-required="true"
          rows={4}
          value={reason}
          disabled={busy || uncertain}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {inlineError && (
        <p className="guardian-booking-cancellation-error" role="alert">
          {inlineError}
        </p>
      )}
      {uncertain && (
        <p className="callout" role="status">
          {ar
            ? "نتيجة الإلغاء غير مؤكدة؛ أعد نفس الطلب"
            : "Cancellation outcome is uncertain; retry the same request"}
        </p>
      )}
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
    touchBookingView = useFingerInput(),
    owner = useRef(actor?.id).current;
  const [now, setNow] = useState(() => new Date());
  const [selectedDay, setDay] = useState(() => day()),
    [confirmedDay, setConfirmedDay] = useState(() => day()),
    [patientId, setPatient] = useState(
      initialPatient || workflowContext?.patientId || "",
    ),
    [visitType, setType] = useState(""),
    [priority, setPriority] = useState("normal"),
    [complaint, setComplaint] = useState(""),
    [notes, setNotes] = useState(""),
    [testResults, setTestResults] = useState<BookingTestResultDraft[]>([]),
    [editing, setEditing] = useState<BookingRequest | null>(null),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    setNotice = useOperationNotice(),
    [cancel, setCancel] = useState<{ row: Row; request: boolean } | null>(null);
  const attempt = useRef<CommandAttempt | undefined>(undefined),
    mounted = useRef(false),
    live = useRef(actor),
    form = useRef<HTMLFormElement>(null),
    bookingLayout = useRef<HTMLDivElement>(null),
    bookingLists = useRef<HTMLDivElement>(null),
    // Each attached file is uploaded once, even when sending is retried.
    stagedFiles = useRef(
      new Map<File, { patientId: string; key: string; id?: string }>(),
    );
  const newRequestDraft = useRef<{
    patientId: string;
    selectedDay: string;
    visitType: string;
    priority: string;
    complaint: string;
    notes: string;
    testResults: BookingTestResultDraft[];
    stagedFiles: typeof stagedFiles.current;
  } | null>(null);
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
      "/guardian/booking-requests?status=pending&limit=25",
    ),
    history = useResource<{ requests: BookingRequest[]; total: number }>(
      "/guardian/booking-requests?status=history&limit=5",
      "page",
    ),
    appointments = useResource<Row[]>(
      "/guardian/appointments?day=" +
        confirmedDay +
        "&bookingsOnly=true&limit=25&includeTestResults=true",
    );
  const types = list(clinic.visitTypes);
  const bookingRules = useResource<Row>("/guardian/booking-rules");
  const [layoutShown, setLayoutShown] = useState(false);
  // Request history is closed on entry, so it can finish loading independently.
  const initialLoading =
    !layoutShown &&
    [linked, requests, appointments, bookingRules].some(
      (resource) => resource.loading,
    );
  useEffect(() => {
    if (initialLoading) return;
    setLayoutShown(true);
    const layout = bookingLayout.current;
    const lists = bookingLists.current;
    if (!layout || !lists) return;

    const update = () => {
      const listsHeight = lists.offsetHeight;
      lists.toggleAttribute(
        "data-follow-scroll",
        layout.offsetHeight - listsHeight >= 160,
      );
      lists.style.setProperty("--booking-lists-height", `${listsHeight}px`);
    };
    const observer = new ResizeObserver(update);
    observer.observe(layout);
    observer.observe(lists);
    return () => observer.disconnect();
  }, [initialLoading]);
  const formResource =
    bookingRules.loading || bookingRules.error ? bookingRules : linked;
  const formWaiting = formResource.loading || !!formResource.error;
  const rulesRead = bookingRules.data;
  const rules =
    rulesRead && typeof rulesRead.requestsDisabled === "boolean"
      ? rulesRead
      : undefined;
  const requestsDisabled = !editing && !!rules?.requestsDisabled;
  const originalDay = editing ? requestBookingDay(editing.startAt) : "";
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
  const dayBlocked = !selectedDay || holidayBlocked || dayState === "past";
  const nextOpenDay =
    dayState === "past"
      ? nextRequestDay(clinic, selectedDay, now)
      : undefined;
  const today = day(now);
  const minDays = Math.max(0, Number(rules?.minAdvanceDays) || 0);
  const minDay = shiftDay(today, minDays);
  const earliestDay =
    rules?.sameDayDisabled && minDay === today ? shiftDay(today, 1) : minDay;
  const maxDays = Number(rules?.maxAdvanceDays) || 0;
  const latestDay = maxDays > 0 ? shiftDay(today, maxDays) : "";
  const tooLate = !!rules && !!latestDay && selectedDay > latestDay;
  const tooEarly =
    !!rules &&
    !!selectedDay &&
    dayState !== "past" &&
    selectedDay < earliestDay;
  const windowMessage = tooLate
    ? ar
      ? `لا تستقبل العيادة طلبات لأكثر من ${maxDays} يومًا مقدمًا.`
      : `The clinic does not take requests more than ${maxDays} days ahead.`
    : !tooEarly
      ? ""
      : rules?.sameDayDisabled && selectedDay === today && minDays === 0
        ? ar
          ? "لا تستقبل العيادة طلبات حجز لليوم نفسه."
          : "The clinic does not take booking requests for the same day."
        : ar
          ? `تستقبل العيادة الطلبات قبل ${minDays} يومًا على الأقل.`
          : `The clinic takes requests at least ${minDays} days ahead.`;
  const urgentDisabled = !!rules?.urgentDisabled;
  const complaintRequired = !!rules?.complaintRequired;
  // One pending request per patient per day unless the clinic allows more.
  const duplicateRequest =
    !!rules &&
    !rules.multipleSameDayAllowed &&
    !!patientId &&
    (requests.data || []).some(
      (row) =>
        row.effectiveStatus === "pending" &&
        row.id !== editing?.id &&
        row.patientId === patientId &&
        day(new Date(row.startAt)) === selectedDay,
    );
  const rulesBlocked =
    requestsDisabled ||
    !!windowMessage ||
    duplicateRequest ||
    (urgentDisabled && priority === "urgent") ||
    (complaintRequired && !complaint.trim());
  // Reported results need a test name and an outcome, dated no later than today.
  const testResultsBlocked =
    bookingTestResultsIncomplete(testResults) ||
    bookingTestResultsFutureDate(testResults, today);
  const verified = children(linked.data).filter((child) =>
    field(child, "verified", true),
  );
  const contextPatient = initialPatient ?? workflowContext?.patientId ?? "";
  const previousContext = useRef(contextPatient);
  useEffect(() => {
    if (
      busy ||
      uncertain ||
      editing ||
      previousContext.current === contextPatient
    )
      return;
    previousContext.current = contextPatient;
    setPatient(contextPatient);
  }, [contextPatient, busy, uncertain, editing]);
  useEffect(() => {
    if (!editing || formWaiting) return;
    form.current?.focus();
  }, [editing, formWaiting]);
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
  const openEdit = (row: BookingRequest) => {
    if (busy || uncertain || editing) return;
    newRequestDraft.current = {
      patientId,
      selectedDay,
      visitType,
      priority,
      complaint,
      notes,
      testResults,
      stagedFiles: stagedFiles.current,
    };
    stagedFiles.current = new Map();
    setEditing(row);
    setPatient(row.patientId);
    setDay(requestBookingDay(row.startAt));
    setType(
      types.some((type) => type.id === row.visitType && type.enabled !== false)
        ? row.visitType
        : "",
    );
    setPriority(row.priority);
    setComplaint(row.chiefComplaint);
    setNotes(row.notes);
    setTestResults(
      (row.testResults || []).map((entry) => ({
        ...entry,
        key: crypto.randomUUID(),
        files: [],
      })),
    );
    setError("");
  };
  const resetForm = () => {
    const draft = newRequestDraft.current;
    newRequestDraft.current = null;
    setEditing(null);
    setPatient(draft?.patientId ?? "");
    setDay(draft?.selectedDay ?? "");
    setType(draft?.visitType ?? "");
    setPriority(draft?.priority ?? "normal");
    setComplaint(draft?.complaint ?? "");
    setNotes(draft?.notes ?? "");
    setTestResults(draft?.testResults ?? []);
    stagedFiles.current = draft?.stagedFiles ?? new Map();
  };
  // Booking lists show the patient name only; the national ID stays on the
  // Patients page.
  const patientIdentity = (row: Row) => (
    <PatientName>{row.patientName}</PatientName>
  );
  const canContinue = () =>
    mounted.current &&
    !!live.current &&
    live.current.id === owner &&
    live.current.portal === "guardian" &&
    !live.current.mustChangePassword;
  const reportUnavailableDay = (message: string, current: Date) => {
    const nextDay = nextRequestDay(clinic, selectedDay, current);
    const nextDayLabel = ar ? "أقرب يوم عمل" : "Next open day";
    reportError(
      message +
        (nextDay ? ` ${nextDayLabel}: ${fileDate(nextDay, lang)}` : ""),
    );
  };
  const submit = async (exact = false) => {
    if (
      busy ||
      !online ||
      !canContinue() ||
      (!exact &&
        (formWaiting ||
          !selectedPatient ||
          !visitType ||
          dayBlocked ||
          uncertain ||
          rulesBlocked ||
          testResultsBlocked))
    )
      return;
    if (!exact) {
      const current = new Date();
      const currentDayState = requestDayState(clinic, selectedDay, current);
      if (currentDayState === "closed")
        reportUnavailableDay(
          ar
            ? "العيادة لا تعمل في هذا اليوم. اختر يومًا آخر لطلب الموعد."
            : "The clinic is closed on this day. Choose another day to request an appointment.",
          current,
        );
      if (currentDayState === "cutoff" && selectedDay !== originalDay)
        reportUnavailableDay(bookingCutoffMessage(ar), current);
      if (
        currentDayState !== "open" &&
        !(currentDayState === "cutoff" && selectedDay === originalDay)
      )
        return;
    }
    // Attached report files are uploaded first; the request then links them.
    let reported: Awaited<ReturnType<typeof bookingTestResultsPayload>> = [];
    if (!exact) {
      setBusy(true);
      setError("");
      setNotice("");
      try {
        reported = await bookingTestResultsPayload(
          patientId,
          testResults,
          stagedFiles.current,
        );
      } catch (e) {
        if (canContinue()) reportError(e);
        if (mounted.current) setBusy(false);
        return;
      }
      if (!canContinue()) return;
    }
    const next = exact
      ? attempt.current
      : commandAttempt(
          undefined,
          editing
            ? `/guardian/booking-requests/${encodeURIComponent(editing.id)}`
            : "/guardian/booking-requests",
          editing ? "PATCH" : "POST",
          {
            ...(editing ? { version: editing.version } : { patientId }),
            // A day only: the clinic team chooses the time when it books.
            day: selectedDay,
            visitType,
            priority,
            chiefComplaint: complaint,
            notes,
            testResults: reported,
          },
        );
    if (!next) {
      setBusy(false);
      return;
    }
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
      resetForm();
      setNotice(
        editing
          ? ar
            ? "تم حفظ تعديلات الطلب"
            : "Request changes saved"
          : ar
            ? "أُرسل الطلب للمراجعة؛ الموعد لم يتأكد بعد"
            : "Request sent for review; the appointment is not confirmed yet",
      );
      changed();
      requests.reload();
    } catch (e) {
      if (canContinue() && attempt.current === next) {
        if (
          editing &&
          e instanceof ApiError &&
          (e.code === "conflict" || e.code === "booking_request_not_pending")
        ) {
          reportError(
            ar
              ? "تغيّر الطلب أثناء التعديل. افتح الطلب من القائمة مجددًا إذا كان لا يزال بانتظار المراجعة."
              : "The request changed while you were editing it. Open it from the list again if it is still pending.",
          );
          resetForm();
          requests.reload();
          history.reload();
        } else if (
          e instanceof ApiError &&
          e.code === "guardian_booking_cutoff"
        )
          reportUnavailableDay(bookingCutoffMessage(ar), new Date());
        else if (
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
  const priorityTag = (priority: unknown) => {
    if (priority !== "normal" && priority !== "urgent") return null;
    const Icon = priority === "urgent" ? TriangleAlert : CircleCheck;
    return (
      <span className="guardian-booking-tag" data-tone={priority}>
        <Icon size={14} aria-hidden="true" />
        {t(priority)}
      </span>
    );
  };
  const pending = (requests.data || []).filter(
    (row) => row.effectiveStatus === "pending",
  );
  const past = history.data?.requests ?? [];
  const historyTotal = history.data?.total ?? 0;
  const requestRows = (rows: BookingRequest[]) => (
    <div className="guardian-booking-request-list">
      {rows.map((row) => {
        const type = visitTypeName(row.visitType);
        const priorityBadge = priorityTag(row.priority);
        const cancelled = row.effectiveStatus === "cancelled";
        const cancellationReason = cancelled ? row.reason?.trim() : undefined;
        return (
          <article
            className="guardian-booking-request-item"
            data-status={row.effectiveStatus}
            key={row.id}
          >
            <header>
              <strong>{patientIdentity(row)}</strong>
              {row.effectiveStatus !== "pending" && (
                <span
                  className={`badge badge-${row.effectiveStatus}`}
                  data-tooltip={
                    cancellationReason
                      ? `${ar ? "سبب الألغاء" : "Cancellation Reason"}: ${cancellationReason}`
                      : undefined
                  }
                  tabIndex={cancellationReason ? 0 : undefined}
                >
                  {receptionLabel(
                    ar && row.effectiveStatus === "approved"
                      ? "confirmed"
                      : row.effectiveStatus,
                    lang,
                  )}
                </span>
              )}
            </header>
            <div className="guardian-booking-request-meta">
              <p className="guardian-booking-request-day">
                <CalendarDays size={16} aria-hidden="true" />
                {row.dayOnly ? (
                  <bdi>{fileDate(row.startAt, lang)}</bdi>
                ) : (
                  <span>
                    {ar ? "الوقت المطلوب: " : "Requested Time: "}
                    {date(row.startAt, lang)}
                  </span>
                )}
              </p>
              {(type || priorityBadge) && (
                <p className="guardian-booking-tags">
                  {type && (
                    <span className="guardian-booking-tag">
                      <Stethoscope size={14} aria-hidden="true" />
                      {type}
                    </span>
                  )}
                  {priorityBadge}
                </p>
              )}
            </div>
            {row.chiefComplaint && (
              <p className="guardian-booking-request-note">
                <strong>{ar ? "الشكوى الرئيسية:" : "Chief Complaint:"}</strong>{" "}
                <bdi>{row.chiefComplaint}</bdi>
              </p>
            )}
            {row.notes && (
              <p className="guardian-booking-request-note">
                <strong>{ar ? "ملاحظات:" : "Notes:"}</strong>{" "}
                <bdi>{row.notes}</bdi>
              </p>
            )}
            <BookingTestResultsList
              results={row.testResults}
              lang={lang}
              portal="guardian"
              className="guardian-booking-test-results"
            />
            {((!cancelled && row.reason) || (touchBookingView && cancellationReason)) && (
              <p className="guardian-booking-request-reason">
                {cancelled ? (
                  <>
                    <strong>{ar ? "سبب الإلغاء:" : "Cancellation Reason:"}</strong>{" "}
                    <bdi>{cancellationReason}</bdi>
                  </>
                ) : (
                  row.reason
                )}
              </p>
            )}
            {row.effectiveStatus === "pending" && (
              <div className="guardian-booking-request-actions">
                <ActionButton
                  action="edit"
                  disabled={busy || uncertain || !!editing}
                  onClick={() => openEdit(row)}
                >
                  {ar ? "تعديل الطلب" : "Edit Request"}
                </ActionButton>
                <ActionButton
                  action="cancel"
                  className="guardian-booking-cancel"
                  disabled={editing?.id === row.id}
                  onClick={() => setCancel({ row, request: true })}
                >
                  {ar ? "إلغاء الطلب" : "Cancel Request"}
                </ActionButton>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
  if (initialLoading) return <PageModuleLoading />;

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
      <div className="guardian-booking-layout" ref={bookingLayout}>
        <Card
          className="guardian-booking-form-card"
          icon={<CalendarPlus size={22} />}
          title={
            editing
              ? ar
                ? "تعديل الطلب"
                : "Edit Request"
              : ar
                ? "طلب حجز زيارة"
                : "Request a Visit"
          }
          subtitle={
            editing
              ? ar
                ? "عدّل اليوم أو نوع الزيارة أو التفاصيل، وسيراجع فريق العيادة الطلب المعدّل."
                : "Update the day, visit type or details; the clinic team reviews the updated request."
              : ar
                ? "اختر المريض واليوم ونوع الزيارة، وسيؤكد فريق العيادة الموعد."
                : "Choose the patient, day and visit type; the clinic team confirms the appointment."
          }
        >
          {formWaiting && <State resource={formResource}>{null}</State>}
          <form
            className="form-grid"
            style={formWaiting ? { display: "none" } : undefined}
            key={editing?.id ?? "new"}
            ref={form}
            tabIndex={-1}
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {requestsDisabled && (
              <p
                className="callout warning wide guardian-booking-hint"
                role="status"
              >
                <TriangleAlert size={18} aria-hidden="true" />
                <span>
                  {ar
                    ? "العيادة لا تستقبل طلبات حجز حاليًا. تواصل مع العيادة للحجز."
                    : "The clinic is not taking booking requests right now. Contact the clinic to book."}
                </span>
              </p>
            )}
            <fieldset
              disabled={busy || uncertain || !online || requestsDisabled}
            >
              <State
                resource={{
                  ...linked,
                  hasMore:
                    linked.hasMore && linked.data?.patientsHasMore !== false,
                }}
                moreLabel={ar ? "تحميل مرضى إضافيين" : "Load More Patients"}
              >
                {editing ? (
                  // Same full-width wrapper as SelectPatient so the edit form
                  // keeps the new-request layout (patient row, then date/type).
                  <div className="patient-picker">
                    <label className="field">
                      <span>{t("patient")}</span>
                      <input
                        aria-label={t("patient")}
                        value={editing.patientName}
                        readOnly
                      />
                    </label>
                  </div>
                ) : (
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
                )}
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
                allowExistingDay={originalDay}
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
                        disabled={value === "urgent" && urgentDisabled}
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
                {urgentDisabled && (
                  <small className="guardian-booking-rule" role="status">
                    {ar
                      ? "العيادة لا تستقبل طلبات الزيارات المستعجلة حاليًا."
                      : "The clinic is not taking urgent requests right now."}
                  </small>
                )}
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
              ) : dayState === "past" ? (
                <div
                  className="callout warning wide guardian-booking-hint guardian-booking-day-closed"
                  role="status"
                >
                  <TriangleAlert size={18} aria-hidden="true" />
                  <div>
                    <p>
                      {ar
                        ? "انقضى اليوم المختار. اختر يومًا متاحًا لطلب الموعد."
                        : "The selected day has passed. Choose an available day to request an appointment."}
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
              ) : windowMessage ? (
                <div
                  className="callout warning wide guardian-booking-hint guardian-booking-day-closed"
                  role="status"
                >
                  <TriangleAlert size={18} aria-hidden="true" />
                  <div>
                    <p>{windowMessage}</p>
                    {tooEarly && (
                      <button type="button" onClick={() => setDay(earliestDay)}>
                        <CalendarCheck size={16} aria-hidden="true" />
                        {ar ? "أقرب يوم مسموح: " : "Earliest Allowed Day: "}
                        <bdi>{fileDate(earliestDay, lang)}</bdi>
                      </button>
                    )}
                  </div>
                </div>
              ) : duplicateRequest ? (
                <p
                  className="callout warning wide guardian-booking-hint"
                  role="status"
                >
                  <TriangleAlert size={18} aria-hidden="true" />
                  <span>
                    {ar
                      ? "لديك طلب حجز لهذا المريض في اليوم نفسه بانتظار مراجعة العيادة."
                      : "You already have a request for this patient on this day awaiting clinic review."}
                  </span>
                </p>
              ) : null}
              <label className="field wide">
                <span>
                  {ar ? "الشكوى الرئيسية" : "Chief Complaint"}
                  {complaintRequired && <RequiredMark />}
                </span>
                <textarea
                  placeholder={fieldPlaceholder(
                    ar ? "الشكوى الرئيسية" : "Chief complaint",
                    "textarea",
                  )}
                  aria-label={ar ? "الشكوى الرئيسية" : "Chief Complaint"}
                  required={complaintRequired}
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
              <BookingTestResultsEditor
                value={testResults}
                categories={rulesRead?.investigationCategories}
                onChange={setTestResults}
                lang={lang}
                today={today}
              />
              <div className="guardian-booking-form-actions wide">
                <ActionButton
                  action={editing ? "save" : "send"}
                  primary
                  className="guardian-booking-submit"
                  type="submit"
                  busy={busy}
                  disabled={
                    dayBlocked ||
                    rulesBlocked ||
                    testResultsBlocked ||
                    !visitType ||
                    !verified.some((p) => p.id === patientId)
                  }
                >
                  {editing
                    ? ar
                      ? "حفظ التعديلات"
                      : "Save Changes"
                    : ar
                      ? "إرسال طلب الحجز"
                      : "Send Booking Request"}
                </ActionButton>
                {editing && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setError("");
                    }}
                  >
                    {ar ? "إلغاء التعديل" : "Discard Changes"}
                  </button>
                )}
              </div>
            </fieldset>
          </form>
        </Card>
        <div className="guardian-booking-side" ref={bookingLists}>
          <section className="guardian-confirmed-bookings">
            <Card
              icon={<CalendarCheck size={22} />}
              title={ar ? "الحجوزات المؤكدة" : "Confirmed Bookings"}
              subtitle={
                ar
                  ? "تظهر هنا الزيارات المؤكدة للتاريخ المختار."
                  : "Shows confirmed visits for the selected date."
              }
              aside={
                <span className="guardian-confirmed-date">
                  <NumericDateInput
                    aria-label={
                      ar ? "تاريخ الحجوزات المؤكدة" : "Confirmed Bookings Date"
                    }
                    value={confirmedDay}
                    onValue={(value) => {
                      if (value) setConfirmedDay(value);
                    }}
                  />
                </span>
              }
            >
              <State resource={appointments}>
                {!appointments.data?.length ? (
                  <Empty context="guardianSelectedDayAppointments" />
                ) : (
                  <ol className="guardian-confirmed-list">
                    {[...appointments.data]
                      .sort(compareAppointmentSchedule)
                      .map((row) => {
                        const type = visitTypeName(field(row, "visitType"));
                        const priorityBadge = priorityTag(row.priority);
                        const rowComplaint = String(
                          field(row, "chiefComplaint"),
                        );
                        const rowNotes = String(
                          row.guardianRequestNotes ?? field(row, "notes"),
                        );
                        return (
                          <li key={row.id}>
                            <article
                              className="guardian-booking-request-item guardian-confirmed-item"
                              data-status={row.status}
                            >
                              <header>
                                <strong>{patientIdentity(row)}</strong>
                              </header>
                              <div className="guardian-booking-request-meta">
                                <p className="guardian-booking-request-day">
                                  {row.bookingDay ? (
                                    <>
                                      <CalendarDays
                                        size={16}
                                        aria-hidden="true"
                                      />
                                      <bdi>
                                        {fileDate(row.bookingDay, lang)}
                                      </bdi>
                                    </>
                                  ) : (
                                    <>
                                      <Clock3 size={16} aria-hidden="true" />
                                      <bdi>
                                        {date(row.startAt || row.slotAt, lang)}
                                      </bdi>
                                    </>
                                  )}
                                </p>
                                {(type || priorityBadge) && (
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
                                    {priorityBadge}
                                  </p>
                                )}
                              </div>
                              {rowComplaint && (
                                <p className="guardian-booking-request-note">
                                  <strong>
                                    {ar
                                      ? "الشكوى الرئيسية:"
                                      : "Chief Complaint:"}
                                  </strong>{" "}
                                  <bdi>{rowComplaint}</bdi>
                                </p>
                              )}
                              {rowNotes && (
                                <p className="guardian-booking-request-note">
                                  <strong>{ar ? "ملاحظات:" : "Notes:"}</strong>{" "}
                                  <bdi>{rowNotes}</bdi>
                                </p>
                              )}
                              <BookingTestResultsList
                                results={
                                  row.testResults as
                                    BookingTestResult[] | undefined
                                }
                                lang={lang}
                                portal="guardian"
                                className="guardian-booking-test-results"
                              />
                              {row.status === "scheduled" ? (
                                <div className="guardian-booking-request-actions">
                                  <ActionButton
                                    action="cancel"
                                    className="guardian-booking-cancel"
                                    onClick={() =>
                                      setCancel({ row, request: false })
                                    }
                                  >
                                    {ar ? "إلغاء الحجز" : "Cancel Booking"}
                                  </ActionButton>
                                </div>
                              ) : null}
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
            icon={<ClipboardList size={22} />}
            title={ar ? "طلبات حجز زيارة" : "Visit Booking Requests"}
            subtitle={
              ar
                ? "تابع الطلبات التي أرسلتها ولم تراجعها العيادة بعد."
                : "Track the requests you’ve sent that are still awaiting clinic review."
            }
          >
            <details className="guardian-booking-disclosure" open>
              <summary>
                <Hourglass size={16} aria-hidden="true" />
                <span>
                  {ar ? "بانتظار مراجعة العيادة" : "Awaiting Clinic Review"}
                </span>
                {pending.length > 0 && (
                  <span className="guardian-booking-count" data-tone="pending">
                    <bdi>{pending.length}</bdi>
                  </span>
                )}
                <ChevronDown
                  className="guardian-booking-disclosure-chevron"
                  size={18}
                  aria-hidden="true"
                />
              </summary>
              <State resource={requests}>
                {pending.length ? (
                  requestRows(pending)
                ) : (
                  <p className="guardian-booking-empty">
                    {ar
                      ? "لا توجد طلبات بانتظار المراجعة."
                      : "No requests awaiting review."}
                  </p>
                )}
              </State>
            </details>
            <details className="guardian-booking-disclosure guardian-booking-history">
              <summary>
                <History size={16} aria-hidden="true" />
                <span>
                  {ar ? "سجل طلبات الحجز" : "Booking Request History"}
                </span>
                {historyTotal > 0 && (
                  <span className="guardian-booking-count">
                    <bdi>{historyTotal}</bdi>
                  </span>
                )}
                <ChevronDown
                  className="guardian-booking-disclosure-chevron"
                  size={18}
                  aria-hidden="true"
                />
              </summary>
              <State resource={{ ...history, loadMore: undefined }}>
                {past.length ? (
                  requestRows(past)
                ) : (
                  <p className="guardian-booking-empty">
                    {ar ? "لا توجد طلبات سابقة." : "No past requests."}
                  </p>
                )}
                {(history.hasPrevious || history.hasMore) && (
                  <ReceptionPagination
                    page={history.page}
                    hasPrevious={history.hasPrevious}
                    hasMore={history.hasMore}
                    loading={history.fetching || history.loadingMore}
                    onPrevious={history.previousPage}
                    onNext={history.loadMore}
                  />
                )}
              </State>
            </details>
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
            history.reload();
          }}
        />
      )}
    </div>
  );
}
