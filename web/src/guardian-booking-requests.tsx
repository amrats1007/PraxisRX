import { useOperationFeedback, useOperationNotice } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { RequiredMark } from "./required-mark";
import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import { children, field, list, type Row } from "./api";
import {
  Card,
  State,
  Rows,
  More,
  SelectPatient,
  day,
  date,
  money,
  useApp,
  useResource,
} from "./ui";
import Modal from "./modal";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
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
            : "Cancel booking request"
          : ar
            ? "إلغاء الموعد"
            : "Cancel appointment"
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
            : "Cancellation outcome is uncertain; replay the same request"}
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
            : "Replay same request"
          : ar
            ? "تأكيد الإلغاء"
            : "Confirm cancellation"}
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
        (!verified.some((p) => p.id === patientId) ||
          !slot ||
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
              : "The request submission outcome is uncertain; replay the same request before editing"}
          </p>
          <button disabled={busy || !online} onClick={() => void submit(true)}>
            {ar ? "إعادة نفس الطلب" : "Replay same request"}
          </button>
        </div>
      )}
      <div className="two-columns">
        <Card title={ar ? "طلب موعد للمريض" : "Request an appointment"}>
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <fieldset disabled={busy || uncertain || !online}>
              <State resource={linked}>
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
                <More
                  resource={linked}
                  label={ar ? "تحميل مرضى إضافيين" : "Load more patients"}
                />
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
                  {ar ? "وقت الحجز" : "Booking time"}
                  <RequiredMark />
                </legend>
                <State resource={slots}>
                  <div className="slots">
                    {(slots.data || []).map((item) => (
                      <button
                        type="button"
                        key={item.startAt}
                        disabled={holidayBlocked}
                        className={slot === item.startAt ? "selected" : ""}
                        onClick={() => setSlot(item.startAt)}
                      >
                        {date(item.startAt, lang)}
                      </button>
                    ))}
                  </div>
                </State>
                <small>
                  {ar
                    ? "التوفر والسعر المعروضان إرشاديان حتى مراجعة العيادة"
                    : "Availability and price are indicative until clinic review"}
                </small>
                {slot && (
                  <p>
                    {money(
                      slots.data?.find((s) => s.startAt === slot)?.priceMinor ||
                        0,
                      lang,
                    )}
                  </p>
                )}
              </fieldset>
              <label className="field wide">
                <span>{ar ? "الشكوى الرئيسية" : "Chief complaint"}</span>
                <textarea
                  placeholder={fieldPlaceholder(
                    ar ? "الشكوى الرئيسية" : "Chief complaint",
                    "textarea",
                  )}
                  aria-label={ar ? "الشكوى الرئيسية" : "Chief complaint"}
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
                  !slot ||
                  slots.fetching ||
                  !verified.some((p) => p.id === patientId)
                }
              >
                {ar ? "إرسال طلب الحجز" : "Send booking request"}
              </button>
            </fieldset>
          </form>
        </Card>
        <Card title={ar ? "سجل طلبات المواعيد" : "Appointment request history"}>
          <State resource={requests}>
            <Rows
              emptyContext="guardianBookingRequestHistory"
              rows={requests.data || []}
              columns={[
                {
                  key: "patientName",
                  title: ar ? "المريض" : "Patient",
                  render: patientIdentity,
                },
                {
                  key: "startAt",
                  title: ar ? "الوقت المطلوب" : "Requested time",
                  render: (r) => date(r.startAt, lang),
                },
                {
                  key: "effectiveStatus",
                  title: t("status"),
                  render: (r) => (
                    <>
                      {receptionLabel(r.effectiveStatus, lang)}
                      {r.appointmentId && (
                        <small className="current-booking-state">
                          {ar ? "الموعد الحالي: " : "Current appointment: "}
                          {receptionLabel(
                            r.appointmentStatus || "",
                            lang,
                          )} ·{" "}
                          <LinkedAppointmentSchedule
                            appointment={r}
                            lang={lang}
                          />
                        </small>
                      )}
                      {r.reason && <small>{r.reason}</small>}
                    </>
                  ),
                },
                {
                  key: "actions",
                  title: t("actions"),
                  render: (r) =>
                    r.effectiveStatus === "pending" ? (
                      <ActionButton
                        action="cancel"
                        onClick={() => setCancel({ row: r, request: true })}
                      >
                        {ar ? "إلغاء طلب الحجز" : "Cancel booking request"}
                      </ActionButton>
                    ) : null,
                },
              ]}
            />
          </State>
        </Card>
      </div>
      <section className="guardian-confirmed-bookings">
        <Card
          title={
            ar
              ? "المواعيد المؤكدة في اليوم المختار"
              : "Confirmed appointments on the selected day"
          }
        >
          <p>
            {ar
              ? "طلبات المراجعة لا تظهر في هذا التقويم"
              : "Requests awaiting review do not appear in this calendar"}
          </p>
          <State resource={appointments}>
            <Rows
              emptyContext="guardianSelectedDayAppointments"
              rows={appointments.data || []}
              columns={[
                {
                  key: "patientName",
                  title: ar ? "المريض" : "Patient",
                  render: patientIdentity,
                },
                {
                  key: "startAt",
                  title: ar ? "الحجز" : "Booking",
                  render: (r) => (
                    <AppointmentSchedule appointment={r} lang={lang} />
                  ),
                },
                {
                  key: "status",
                  title: t("status"),
                  render: (r) => receptionLabel(r.status, lang),
                },
                {
                  key: "actions",
                  title: t("actions"),
                  render: (r) =>
                    r.status === "scheduled" ? (
                      <ActionButton
                        action="cancel"
                        onClick={() => setCancel({ row: r, request: false })}
                      >
                        {ar ? "إلغاء الموعد" : "Cancel appointment"}
                      </ActionButton>
                    ) : null,
                },
              ]}
            />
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
