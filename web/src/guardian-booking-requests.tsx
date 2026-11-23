import { useOperationFeedback, useOperationNotice } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import { children, field, list, type Row } from "./api";
import {
  Card,
  State,
  Badge,
  Empty,
  SelectPatient,
  day,
  date,
  time,
  money,
  useApp,
  useResource,
} from "./ui";
import Modal from "./modal";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { GuardianPatientSummary } from "./guardian-patient-context";
import "./guardian-booking-requests.css";
import { useDeviceClass } from "./device-class";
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
} from "./appointment-schedule";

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
  // Touch screens list slots by time alone in a grid; the day is chosen above.
  const touch = useDeviceClass() !== "desktop";
  const [selectedDay, setDay] = useState(day()),
    [patientId, setPatient] = useState(
      initialPatient || workflowContext?.patientId || "",
    ),
    [visitType, setType] = useState(""),
    [priority, setPriority] = useState("normal"),
    [slot, setSlot] = useState(""),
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
  const linked = useResource<Row>("/guardian/children?limit=25"),
    requests = useResource<BookingRequest[]>(
      "/guardian/booking-requests?limit=25",
    ),
    appointments = useResource<Row[]>(
      "/guardian/appointments?day=" + selectedDay + "&limit=25",
    );
  const slots = useResource<Row[]>(
      visitType
        ? `/guardian/appointments/slots?day=${selectedDay}&visitType=${encodeURIComponent(visitType)}&priority=${priority}`
        : null,
    ),
    types = list(clinic.visitTypes);
  const holiday = useHolidayAvailability(
    "guardianRequest",
    selectedDay,
    true,
    true,
  );
  const holidayBlocked =
    holiday.data?.days?.find((entry) => entry.date === selectedDay)?.allowed ===
    false;
  const verified = children(linked.data).filter((child) =>
    field(child, "verified", true),
  );
  const contextPatient = initialPatient ?? workflowContext?.patientId ?? "";
  const previousContext = useRef(contextPatient);
  useEffect(() => {
    if (busy || uncertain || previousContext.current === contextPatient) return;
    previousContext.current = contextPatient;
    setPatient(contextPatient);
    setSlot("");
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
  const selectedSlot = slots.data?.find((row) => row.startAt === slot);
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
          !selectedSlot ||
          !!slots.error ||
          slots.fetching ||
          uncertain))
    )
      return;
    const next = exact
      ? attempt.current
      : commandAttempt(undefined, "/guardian/booking-requests", "POST", {
          patientId,
          startAt: slot,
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
        const selected = slots.data?.find((entry) => entry.startAt === slot);
        await requireHolidayAvailability(
          "guardianRequest",
          selectedDay,
          lang,
          "guardian",
          { startAt: slot, endAt: selected?.endAt, visitType, priority },
        );
        if (!canContinue() || attempt.current !== next) return;
      }
      await runReceptionAttempt<BookingRequest>(next);
      if (!canContinue() || attempt.current !== next) return;
      attempt.current = undefined;
      setUncertain(false);
      setSlot("");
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
        reportError(e);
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
  const requestRows = (rows: BookingRequest[]) => (
    <div className="guardian-booking-request-list">
      {rows.map((row) => (
        <article className="guardian-booking-request-item" key={row.id}>
          <header>
            <strong>{patientIdentity(row)}</strong>
            <span className="badge">
              {receptionLabel(row.effectiveStatus, lang)}
            </span>
          </header>
          <p>
            {ar ? "الوقت المطلوب: " : "Requested Time: "}
            {date(row.startAt, lang)}
          </p>
          {row.appointmentId && (
            <p className="current-booking-state">
              {ar ? "الموعد الحالي: " : "Current Appointment: "}
              {receptionLabel(row.appointmentStatus || "", lang)} ·{" "}
              <LinkedAppointmentSchedule appointment={row} lang={lang} />
            </p>
          )}
          {row.reason && <p>{row.reason}</p>}
          {row.effectiveStatus === "pending" && (
            <ActionButton
              action="cancel"
              onClick={() => setCancel({ row, request: true })}
            >
              {ar ? "إلغاء طلب الحجز" : "Cancel Booking Request"}
            </ActionButton>
          )}
        </article>
      ))}
    </div>
  );
  return (
    <div className="guardian-booking-requests">
      <p className="callout" role="status">
        {ar
          ? "طلب حجز بانتظار مراجعة العيادة؛ الوقت غير مؤكد"
          : "Booking request awaiting clinic review; the time is unconfirmed"}
      </p>
      {inlineError && <p role="alert">{inlineError}</p>}

      {uncertain && (
        <div className="callout">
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
      <div className="two-columns">
        <Card title={ar ? "طلب موعد للمريض" : "Request an Appointment"}>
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
                  onChange={(id) => {
                    setPatient(id);
                    setSlot("");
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
                <GuardianPatientSummary patient={selectedPatient} />
              </State>
              <HolidayDateField
                action="guardianRequest"
                timed
                label={t("date")}
                value={selectedDay}
                onChange={(day) => {
                  setDay(day);
                  setSlot("");
                }}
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
                  onChange={(e) => {
                    setType(e.target.value);
                    setSlot("");
                  }}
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
              <label className="field">
                <span>{t("priority")}</span>
                <select
                  aria-label={t("priority")}
                  value={priority}
                  onChange={(e) => {
                    setPriority(e.target.value);
                    setSlot("");
                  }}
                >
                  <option value="normal">{t("normal")}</option>
                  <option value="urgent">{t("urgent")}</option>
                </select>
              </label>
              <fieldset className="wide booking-slot-field">
                <legend>
                  {ar ? "وقت الحجز" : "Booking Time"}
                  <RequiredMark />
                </legend>
                {!visitType ? (
                  <p className="state" role="status">
                    {ar
                      ? "اختر نوع الزيارة لعرض الأوقات المتاحة"
                      : "Choose a visit type to view available times"}
                  </p>
                ) : holidayBlocked ? (
                  <p className="callout" role="status">
                    {ar
                      ? "العيادة في إجازة في اليوم المختار. اختر يومًا آخر."
                      : "The clinic is on holiday on the selected day. Choose another day."}
                  </p>
                ) : (
                  <State resource={slots}>
                    {!slots.data?.length && (
                      <p className="state" role="status">
                        {ar
                          ? "لا توجد أوقات متاحة لهذا اليوم ونوع الزيارة. اختر يومًا أو نوع زيارة آخر."
                          : "No available times for this day and visit type. Choose another day or visit type."}
                      </p>
                    )}
                    <div className="slots">
                      {(slots.data || []).map((item) => (
                        <button
                          type="button"
                          key={item.startAt}
                          disabled={holidayBlocked}
                          className={slot === item.startAt ? "selected" : ""}
                          aria-pressed={slot === item.startAt}
                          onClick={() => setSlot(item.startAt)}
                          aria-label={
                            touch ? date(item.startAt, lang) : undefined
                          }
                        >
                          {touch
                            ? time(item.startAt, lang)
                            : date(item.startAt, lang)}
                        </button>
                      ))}
                    </div>
                  </State>
                )}
                <small>
                  {ar
                    ? "التوفر والسعر المعروضان إرشاديان حتى مراجعة العيادة"
                    : "Availability and price are indicative until clinic review"}
                </small>
                {selectedSlot && (
                  <p className="guardian-booking-summary" role="status">
                    <strong>
                      {ar ? "الوقت المختار: " : "Selected Time: "}
                      {date(selectedSlot.startAt, lang)}
                    </strong>
                    <span>
                      {ar ? "السعر الإرشادي: " : "Indicative Price: "}
                      {money(selectedSlot.priceMinor || 0, lang)}
                    </span>
                  </p>
                )}
              </fieldset>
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
              <button
                className="primary"
                type="submit"
                disabled={
                  holidayBlocked ||
                  !selectedSlot ||
                  !!slots.error ||
                  slots.fetching ||
                  !verified.some((p) => p.id === patientId)
                }
              >
                {ar ? "إرسال طلب الحجز" : "Send Booking Request"}
              </button>
            </fieldset>
          </form>
        </Card>
        <Card title={ar ? "طلبات المواعيد" : "Appointment Requests"}>
          <State resource={requests}>
            <h3>{ar ? "بانتظار مراجعة العيادة" : "Awaiting Clinic Review"}</h3>
            {requests.data?.some((row) => row.effectiveStatus === "pending") ? (
              requestRows(
                requests.data.filter(
                  (row) => row.effectiveStatus === "pending",
                ),
              )
            ) : (
              <p className="muted">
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
                {ar ? "سجل طلبات المواعيد" : "Appointment Request History"}
              </summary>
              {requests.data?.some(
                (row) => row.effectiveStatus !== "pending",
              ) ? (
                requestRows(
                  requests.data.filter(
                    (row) => row.effectiveStatus !== "pending",
                  ),
                )
              ) : (
                <p className="muted">
                  {ar
                    ? "لا توجد طلبات سابقة ضمن النتائج المحملة."
                    : "No past requests in the loaded results."}
                </p>
              )}
            </details>
          </State>
        </Card>
      </div>
      <section className="guardian-confirmed-bookings">
        <Card
          title={
            ar
              ? "المواعيد المؤكدة في اليوم المختار"
              : "Confirmed Appointments on the Selected Day"
          }
        >
          <p>
            {ar
              ? "طلبات المراجعة لا تظهر في هذا التقويم"
              : "Requests awaiting review do not appear in this calendar"}
          </p>
          <State resource={appointments}>
            {!appointments.data?.length ? (
              <Empty context="guardianSelectedDayAppointments" />
            ) : (
              <div className="guardian-confirmed-list">
                {appointments.data.map((row) => (
                  <article key={row.id}>
                    <div className="guardian-confirmed-heading">
                      <strong>{patientIdentity(row)}</strong>
                      <Badge status={row.status}>
                        {receptionLabel(row.status, lang)}
                      </Badge>
                    </div>
                    <p>
                      <AppointmentSchedule appointment={row} lang={lang} />
                    </p>
                    {row.status === "scheduled" && (
                      <ActionButton
                        action="cancel"
                        onClick={() => setCancel({ row, request: false })}
                      >
                        {ar ? "إلغاء الموعد" : "Cancel Appointment"}
                      </ActionButton>
                    )}
                  </article>
                ))}
              </div>
            )}
          </State>
        </Card>
      </section>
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
