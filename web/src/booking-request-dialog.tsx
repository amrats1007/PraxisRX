import { fileDate } from "./patient-file-date";
import { useOperationFeedback, useOperationNotice } from "./operation-feedback";
import { ActionButton } from "./action-button";
import { fieldPlaceholder } from "./field-placeholder";
import { useEffect, useRef, useState } from "react";
import { useApplicationGate } from "./application-access";
import { api, ApiError, type Row } from "./api";
import { date, money, State, timestamp, useApp, useResource } from "./ui";
import Modal from "./modal";
import { PatientIdentity } from "./patient-search";
import { PatientName } from "./patient-name";
import { VisitPaymentChoice } from "./visit-payment-choice";
import { LinkedAppointmentSchedule } from "./appointment-schedule";
import {
  HolidayDateField,
  requireHolidayAvailability,
} from "./holiday-availability";
import {
  receptionCapabilities,
  receptionLabel,
  receptionPatientReference,
  requestBookingDay,
  type BookingRequest,
} from "./reception-model";
import {
  commandAttempt,
  receptionCommandPermissions,
  type ReceptionDraft,
  type ReceptionCommandStage,
} from "./reception-state";
import {
  isReceptionAttemptRunning,
  runReceptionAttempt,
} from "./reception-command";

export function BookingRequestDialog({
  clinic,
  request,
  onClose,
  onSaved,
}: {
  clinic: Row;
  request: BookingRequest;
  onClose: () => void;
  onSaved: (context: Row) => void;
}) {
  const applicationWritable = useApplicationGate();
  const {
      actor,
      lang,
      t,
      online,
      receptionDrafts,
      receptionAccessPending,
      changed,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor),
    canReadRequests = c.review || c.bookingDelete;
  const owner = useRef(actor?.id).current,
    key = `booking-request:${request.id}`;
  const [draft] = useState<ReceptionDraft>(() => {
    const stored = receptionDrafts.current[key] || {
      key,
      context: {
        patientId: request.patientId,
        patientName: request.patientName,
        requestId: request.id,
      },
      completedStages: [],
      versions: { request: request.version },
      sections: {
        requestReview: { request: structuredClone(request) },
        requestApproval: {},
        requestDisposition: {},
      },
      attempts: {},
    };
    receptionDrafts.current[key] = stored;
    return stored;
  });
  const [busy, setBusy] = useState(false),
    [error, setError, reportError, inlineError] = useOperationFeedback(),
    setNotice = useOperationNotice(),
    [, render] = useState(0);
  const mounted = useRef(false),
    live = useRef({ actor, receptionAccessPending });
  live.current = { actor, receptionAccessPending };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const owns = (stage: ReceptionCommandStage) =>
    mounted.current &&
    !!live.current.actor &&
    live.current.actor.id === owner &&
    !live.current.actor.mustChangePassword &&
    !live.current.receptionAccessPending &&
    receptionDrafts.current[key] === draft &&
    receptionCommandPermissions(live.current.actor)[stage];
  const snapshot = (draft.sections.requestReview?.request ||
    request) as BookingRequest;
  const current = useResource<BookingRequest>(
    canReadRequests && !receptionAccessPending
      ? `/staff/booking-requests/${encodeURIComponent(request.id)}`
      : null,
  );
  const patient = useResource<Row>(
    canReadRequests && c.registryRead && !receptionAccessPending
      ? `/staff/patients/${encodeURIComponent(request.patientId)}`
      : null,
  );
  const fields = draft.sections.requestApproval || {},
    disposition = draft.sections.requestDisposition || {};
  // A day request names a clinic day only: staff choose the time, so it
  // starts empty instead of copying the stored end of that day.
  const dayOnly = !!snapshot.dayOnly,
    requestedDay = requestBookingDay(snapshot.startAt);
  const selectedStart = fields.startAt ?? (dayOnly ? "" : snapshot.startAt),
    selectedDay =
      fields.day ?? requestBookingDay(selectedStart || snapshot.startAt),
    selectedTime =
      fields.time ??
      (dayOnly
        ? ""
        : new Intl.DateTimeFormat("en-GB", {
            timeZone: "Africa/Cairo",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }).format(new Date(selectedStart || snapshot.startAt)));
  const altered =
    !!current.data &&
    (current.data.version !== draft.versions.request ||
      current.data.status !== snapshot.status ||
      current.data.effectiveStatus !== snapshot.effectiveStatus);
  const uncertain = Object.entries(draft.attempts).find(
    ([, a]) => a.status === "uncertain" || isReceptionAttemptRunning(a),
  );
  const reviewRequired =
    altered ||
    !!draft.versions["reviewRequired:booking_request.approve"] ||
    !!draft.versions["reviewRequired:booking_request.reject"] ||
    !!draft.versions["reviewRequired:booking_request.cancel"];
  // Any time on the requested day is the request; only another day (or, for
  // an older timed request, another time) is an alternative.
  const pending = snapshot.status === "pending",
    alternative =
      !!selectedStart &&
      (dayOnly
        ? requestBookingDay(selectedStart) !== requestedDay
        : new Date(selectedStart).getTime() !==
          new Date(snapshot.startAt).getTime());
  const patch = (section: string, value: Row) => {
    draft.sections[section] = { ...draft.sections[section], ...value };
    render((v) => v + 1);
  };
  const execute = async (
    action: "approve" | "reject" | "cancel",
    exact = false,
  ) => {
    const stage = `booking_request.${action}` as ReceptionCommandStage;
    if (
      busy ||
      !online ||
      !applicationWritable("appointments") ||
      !owns(stage) ||
      (!exact && (uncertain || reviewRequired))
    )
      return;
    if (
      !exact &&
      action === "approve" &&
      (!selectedStart || !Number.isFinite(Date.parse(selectedStart)))
    ) {
      setError(
        ar ? "أدخل تاريخ ووقت الموعد" : "Enter the appointment date and time",
      );
      return;
    }
    if (
      !exact &&
      action !== "approve" &&
      !String(disposition.reason || "").trim()
    ) {
      setError(ar ? "اكتب سبب القرار" : "Enter a decision reason");
      return;
    }
    if (
      !exact &&
      action === "approve" &&
      alternative &&
      (!fields.agreed || !String(disposition.reason || "").trim())
    ) {
      setError(
        ar
          ? "وثّق موافقة ولي الأمر على الوقت البديل"
          : "Record the guardian's agreement to the alternative time",
      );
      return;
    }
    const body: Row = {
      version: draft.versions.request,
      reason: disposition.reason || "",
      ...(action === "approve"
        ? {
            paymentMode: fields.paymentMode || "later",
            ...(fields.transferType
              ? { transferType: fields.transferType }
              : {}),
            ...(fields.doctorNote !== undefined
              ? { doctorNote: fields.doctorNote }
              : {}),
          }
        : {}),
      ...(action === "approve" && (alternative || dayOnly)
        ? { startAt: selectedStart }
        : {}),
    };
    const attempt = exact
      ? draft.attempts[stage]
      : commandAttempt(
          draft.attempts[stage],
          `/staff/booking-requests/${request.id}/${action}`,
          "POST",
          body,
        );
    if (!attempt) return;
    draft.attempts[stage] = attempt;
    setBusy(true);
    setError("");
    setNotice("");
    const allowed = () => owns(stage) && draft.attempts[stage] === attempt;
    try {
      if (!exact && action === "approve" && attempt.status !== "confirmed") {
        await requireHolidayAvailability(
          "bookingApproval",
          selectedDay,
          lang,
          "staff",
          {
            startAt: selectedStart,
            visitType: snapshot.visitType,
            priority: snapshot.priority,
          },
        );
        if (!allowed()) return;
      }
      const result = await runReceptionAttempt<Row>(attempt);
      if (!allowed()) return;
      const fresh = await api<BookingRequest>(
        `/staff/booking-requests/${request.id}`,
      );
      if (!allowed()) return;
      draft.sections.requestReview = { request: fresh };
      draft.versions.request = fresh.version;
      if (!draft.completedStages.includes(stage))
        draft.completedStages.push(stage);
      changed();
      current.reload();
      if (result.outcome === "expired") {
        setNotice(
          ar
            ? "انتهى وقت الطلب؛ لم يُنشأ موعد"
            : "The request expired; no appointment was created",
        );
        return;
      }
      if (action === "approve" && result.outcome === "approved") {
        // Cached approval is historical. Only current linked scheduled state is a
        // current confirmation; cancellation/arrival is shown in current history.
        if (
          fresh.status === "approved" &&
          fresh.appointmentStatus === "scheduled" &&
          fresh.appointmentId === result.appointment?.id
        ) {
          const context = {
            patientId: fresh.patientId,
            patientName: fresh.patientName,
            appointmentId: fresh.appointmentId,
            status: fresh.appointmentStatus,
          };
          onSaved(context);
          return;
        }
        setNotice(
          ar
            ? "الموافقة مسجلة سابقًا؛ راجع حالة الموعد الحالية"
            : "The earlier approval is recorded; review the appointment's current state",
        );
        return;
      }
      setNotice(ar ? "تم تسجيل قرار المراجعة" : "Review decision recorded");
    } catch (e) {
      if (!allowed()) return;
      reportError(e);
      if (
        e instanceof ApiError &&
        [
          "conflict",
          "idempotency_conflict",
          "policy_acknowledgement_required",
          "not_found",
          "forbidden",
        ].includes(e.code)
      )
        draft.versions["reviewRequired:" + stage] = 1;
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
    !canReadRequests ||
    receptionAccessPending ||
    receptionDrafts.current[key] !== draft
  )
    return null;
  const type = (clinic.visitTypes || []).find(
    (item: Row) => item.id === snapshot.visitType,
  );
  return (
    <Modal
      id="reception-booking-request-dialog"
      loading={current.loading || patient.loading}
      title={ar ? "مراجعة طلب ولي الأمر" : "Review Booking Request"}
      subtitle={
        ar
          ? "مراجعة المريض والموعد المطلوب واعتماد الحجز"
          : "Review the patient and requested appointment before approval"
      }
      onClose={onClose}
      closeLabel={t("close")}
    >
      <div className="booking-request-identity">
        {patient.data ? (
          <PatientIdentity patient={patient.data} />
        ) : (
          <div>
            <strong>
              <PatientName>{snapshot.patientName}</PatientName>
            </strong>
            <p>
              {ar
                ? "هوية المريض الأصلية في الطلب: "
                : "Original patient identity in the request: "}
              <bdi dir="ltr">{receptionPatientReference(snapshot)}</bdi>
            </p>
            <small>
              {ar
                ? "تفاصيل ملف المريض تتطلب صلاحية قراءة المرضى"
                : "Patient-file details require patient-read access"}
            </small>
          </div>
        )}
        <p>
          {ar ? "ولي الأمر: " : "Guardian: "}
          {snapshot.guardianName}
        </p>
        <p>{ar ? "مصدر الطلب: بوابة ولي الأمر" : "Source: Guardian Portal"}</p>
      </div>
      <div className="registration-mode-choice">
        <button type="button" disabled aria-pressed="false">
          {ar ? "زيارة اليوم" : "Today's Visit"}
        </button>
        <button type="button" disabled aria-pressed="true">
          {ar ? "حجز موعد" : "Book Appointment"}
        </button>
      </div>
      <dl className="booking-request-summary">
        <div>
          <dt>
            {dayOnly
              ? ar
                ? "اليوم المطلوب"
                : "Requested Day"
              : ar
                ? "الوقت المطلوب"
                : "Requested Time"}
          </dt>
          <dd>
            {dayOnly ? (
              <bdi>{fileDate(snapshot.startAt, lang)}</bdi>
            ) : (
              date(snapshot.startAt, lang)
            )}
          </dd>
        </div>
        <div>
          <dt>{t("visitType")}</dt>
          <dd>{type?.[ar ? "nameAr" : "nameEn"] || snapshot.visitType}</dd>
        </div>
        <div>
          <dt>{t("priority")}</dt>
          <dd>{receptionLabel(snapshot.priority, lang)}</dd>
        </div>
        <div>
          <dt>{t("status")}</dt>
          <dd>{receptionLabel(snapshot.effectiveStatus, lang)}</dd>
        </div>
      </dl>
      <p>
        {snapshot.chiefComplaint ||
          (ar
            ? "لم يكتب ولي الأمر شكوى رئيسية"
            : "The guardian has not entered a chief complaint")}
      </p>
      <p>{snapshot.notes}</p>
      {snapshot.appointmentId && (
        <p className="callout" role="status">
          {ar ? "حالة الموعد الحالي: " : "Current Appointment State: "}
          {receptionLabel(snapshot.appointmentStatus || "", lang)} ·{" "}
          <LinkedAppointmentSchedule appointment={snapshot} lang={lang} />
        </p>
      )}
      {inlineError && <p role="alert">{inlineError}</p>}

      {reviewRequired && (
        <section className="callout">
          <p>
            {ar
              ? "تغيّرت بيانات الطلب أو سلطة الإجراء. راجع الحالة الحالية؛ مدخلاتك محفوظة."
              : "The request or action authority changed. Review current state; your entered fields are preserved."}
          </p>
          <State resource={current}>
            {current.data && (
              <>
                <p>{current.data.notes}</p>
                <p>{receptionLabel(current.data.effectiveStatus, lang)}</p>
                <button
                  disabled={busy || !!uncertain || current.fetching}
                  onClick={() => {
                    if (
                      !current.data ||
                      !(
                        owns("booking_request.reject") ||
                        owns("booking_request.cancel")
                      )
                    )
                      return;
                    draft.sections.requestReview = {
                      request: structuredClone(current.data),
                    };
                    draft.versions.request = current.data.version;
                    for (const action of ["approve", "reject", "cancel"]) {
                      delete draft.versions[
                        "reviewRequired:booking_request." + action
                      ];
                      delete draft.attempts["booking_request." + action];
                    }
                    setError("");
                    render((v) => v + 1);
                  }}
                >
                  {ar
                    ? "اعتماد النسخة الحالية بعد مراجعتها"
                    : "Use Reviewed Current Version"}
                </button>
              </>
            )}
          </State>
        </section>
      )}
      {uncertain && !busy && (
        <div className="callout" role="status">
          <p>
            {ar
              ? "نتيجة الحفظ غير مؤكدة؛ أعد نفس الطلب بالمفتاح نفسه قبل أي تعديل"
              : "The save outcome is uncertain; retry the same request before editing"}
          </p>
          <button
            disabled={
              busy ||
              !online ||
              !applicationWritable("appointments") ||
              !owns(uncertain[0] as ReceptionCommandStage)
            }
            onClick={() =>
              void execute(
                uncertain[0].split(".")[1] as "approve" | "reject" | "cancel",
                true,
              )
            }
          >
            {ar ? "إعادة نفس الطلب" : "Retry Same Request"}
          </button>
        </div>
      )}
      {pending && (
        <fieldset
          className="booking-request-controls"
          disabled={
            busy ||
            !!uncertain ||
            !online ||
            receptionAccessPending ||
            !applicationWritable("appointments")
          }
        >
          {c.review && c.bookingCreate && (
            <>
              <HolidayDateField
                action="bookingApproval"
                timed
                label={t("date")}
                value={selectedDay}
                onChange={(day) =>
                  patch("requestApproval", {
                    day,
                    startAt:
                      day && selectedTime
                        ? timestamp(`${day}T${selectedTime}`)
                        : "",
                    agreed: false,
                  })
                }
              />
              <label className="field">
                <span>{ar ? "وقت الموعد" : "Appointment Time"}</span>
                <input
                  type="time"
                  lang="en"
                  aria-label={ar ? "وقت الموعد" : "Appointment Time"}
                  value={selectedTime}
                  onChange={(e) =>
                    patch("requestApproval", {
                      time: e.target.value,
                      startAt:
                        selectedDay && e.target.value
                          ? timestamp(`${selectedDay}T${e.target.value}`)
                          : "",
                      agreed: false,
                    })
                  }
                />
              </label>
              {alternative && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!fields.agreed}
                    onChange={(e) =>
                      patch("requestApproval", { agreed: e.target.checked })
                    }
                  />
                  {ar
                    ? "وافق ولي الأمر على هذا البديل"
                    : "Guardian Agreed to This Alternative"}
                </label>
              )}
            </>
          )}
          <label className="field">
            <span>
              {ar
                ? "سبب القرار / الاتفاق مع ولي الأمر"
                : "Reason / agreement with the guardian"}
            </span>
            <textarea
              placeholder={fieldPlaceholder(
                ar
                  ? "سبب القرار / الاتفاق مع ولي الأمر"
                  : "Reason / agreement with the guardian",
                "textarea",
              )}
              aria-label={
                ar
                  ? "سبب القرار / الاتفاق مع ولي الأمر"
                  : "Reason / Agreement with the Guardian"
              }
              value={disposition.reason || ""}
              onChange={(e) =>
                patch("requestDisposition", { reason: e.target.value })
              }
            />
          </label>
          {c.review && c.bookingCreate && (
            <label className="field wide">
              <span>{ar ? "ملاحظة للطبيب" : "Note to Doctor"}</span>
              <textarea
                placeholder={fieldPlaceholder(
                  ar ? "ملاحظة للطبيب" : "Note to doctor",
                  "textarea",
                )}
                aria-label={ar ? "ملاحظة للطبيب" : "Note to Doctor"}
                rows={2}
                value={fields.doctorNote || ""}
                onChange={(e) =>
                  patch("requestApproval", { doctorNote: e.target.value })
                }
              />
            </label>
          )}
          {c.review && c.bookingCreate && (
            <div className="registration-price">
              <div>
                <small>{ar ? "رسوم الكشف" : "Visit Fee"}</small>
                <strong>
                  {money(
                    (snapshot.priority === "urgent"
                      ? (type?.urgentPriceMinor ?? type?.priceMinor)
                      : type?.priceMinor) ?? 0,
                    lang,
                  )}
                </strong>
              </div>
              <VisitPaymentChoice
                disabled={busy}
                mode={fields.paymentMode || "later"}
                transferType={fields.transferType}
                onModeChange={(paymentMode, transferType) =>
                  patch("requestApproval", {
                    paymentMode,
                    transferType: transferType || "",
                  })
                }
              />
            </div>
          )}
          <div className="row-actions reception-dialog-footer">
            {c.review && c.bookingCreate && (
              <button
                className="primary"
                disabled={
                  reviewRequired ||
                  current.fetching ||
                  !selectedStart ||
                  (alternative &&
                    (!fields.agreed ||
                      !String(disposition.reason || "").trim()))
                }
                onClick={() => void execute("approve")}
              >
                {ar ? "اعتماد الحجز" : "Confirm Appointment"}
              </button>
            )}
            <button
              disabled={
                !c.review ||
                reviewRequired ||
                !String(disposition.reason || "").trim()
              }
              onClick={() => void execute("reject")}
            >
              {ar ? "رفض الطلب" : "Reject Request"}
            </button>
            <ActionButton
              action="cancel"
              disabled={
                !c.bookingDelete ||
                reviewRequired ||
                !String(disposition.reason || "").trim()
              }
              onClick={() => void execute("cancel")}
            >
              {ar ? "إلغاء الطلب" : "Cancel Request"}
            </ActionButton>
          </div>
        </fieldset>
      )}
    </Modal>
  );
}
