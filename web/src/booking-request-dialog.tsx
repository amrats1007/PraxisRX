import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Row } from "./api";
import { date, money, State, useApp, useResource } from "./ui";
import Modal from "./modal";
import { PatientIdentity } from "./patient-search";
import {
  receptionCapabilities,
  receptionLabel,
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
    c = receptionCapabilities(actor);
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
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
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
    c.review && !receptionAccessPending
      ? `/staff/booking-requests/${encodeURIComponent(request.id)}`
      : null,
  );
  const patient = useResource<Row>(
    c.review && c.registryRead && !receptionAccessPending
      ? `/staff/patients/${encodeURIComponent(request.patientId)}`
      : null,
  );
  const fields = draft.sections.requestApproval || {},
    disposition = draft.sections.requestDisposition || {};
  const selectedDay = fields.day || requestBookingDay(snapshot.startAt),
    selectedStart = fields.startAt || snapshot.startAt;
  const slotsPath = `/staff/appointments/slots?day=${selectedDay}&visitType=${encodeURIComponent(snapshot.visitType)}&priority=${encodeURIComponent(snapshot.priority)}`;
  const slots = useResource<Row[]>(
    c.review &&
      c.booking &&
      !receptionAccessPending &&
      snapshot.effectiveStatus === "pending"
      ? slotsPath
      : null,
  );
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
  const pending = snapshot.effectiveStatus === "pending",
    alternative = selectedStart !== snapshot.startAt;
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
      !owns(stage) ||
      (!exact && (uncertain || reviewRequired))
    )
      return;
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
      ...(action === "approve" && alternative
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
      // Exact uncertain replay may refer to a slot already reserved by this command.
      // New approval previews current slots, while the server rechecks atomically.
      if (!exact && action === "approve") {
        const available = await api<Row[]>(slotsPath);
        if (!allowed()) return;
        if (!available.some((slot) => slot.startAt === selectedStart)) {
          slots.reload();
          throw new Error(
            ar
              ? "الوقت لم يعد متاحًا؛ اختر بديلًا بموافقة ولي الأمر"
              : "The time is no longer available; agree an alternative with the guardian",
          );
        }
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
          onSaved({
            patientId: fresh.patientId,
            patientName: fresh.patientName,
            appointmentId: fresh.appointmentId,
            status: fresh.appointmentStatus,
          });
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
      setError((e as Error).message);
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
    !c.review ||
    receptionAccessPending ||
    receptionDrafts.current[key] !== draft
  )
    return null;
  const type = (clinic.visitTypes || []).find(
    (item: Row) => item.id === snapshot.visitType,
  );
  return (
    <Modal
      title={ar ? "مراجعة طلب الحجز" : "Review booking request"}
      onClose={onClose}
      closeLabel={t("close")}
    >
      <div className="booking-request-identity">
        {patient.data ? (
          <PatientIdentity patient={patient.data} />
        ) : (
          <div>
            <strong>{snapshot.patientName}</strong>
            <p>
              {ar
                ? "هوية الطفل الأصلية في الطلب: "
                : "Original child identity in the request: "}
              {snapshot.patientId}
            </p>
            <small>
              {ar
                ? "تفاصيل ملف الطفل تتطلب صلاحية قراءة المرضى"
                : "Patient-file details require patient-read access"}
            </small>
          </div>
        )}
        <p>
          {ar ? "ولي الأمر: " : "Guardian: "}
          {snapshot.guardianName}
        </p>
        <p>{ar ? "مصدر الطلب: بوابة ولي الأمر" : "Source: Guardian portal"}</p>
      </div>
      <dl className="booking-request-summary">
        <div>
          <dt>{ar ? "الوقت المطلوب" : "Requested time"}</dt>
          <dd>{date(snapshot.startAt, lang)}</dd>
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
        <p role="status">
          {ar ? "حالة الموعد الحالي: " : "Current appointment state: "}
          {receptionLabel(snapshot.appointmentStatus || "", lang)} ·{" "}
          {date(snapshot.appointmentStartAt || snapshot.startAt, lang)}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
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
                    if (!current.data || !owns("booking_request.reject"))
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
                    : "Use reviewed current version"}
                </button>
              </>
            )}
          </State>
        </section>
      )}
      {uncertain && (
        <div className="callout" role="status">
          <p>
            {ar
              ? "نتيجة الحفظ غير مؤكدة؛ أعد نفس الطلب بالمفتاح نفسه قبل أي تعديل"
              : "The save outcome is uncertain; replay the same request with the same key before editing"}
          </p>
          <button
            disabled={
              busy || !online || !owns(uncertain[0] as ReceptionCommandStage)
            }
            onClick={() =>
              void execute(
                uncertain[0].split(".")[1] as "approve" | "reject" | "cancel",
                true,
              )
            }
          >
            {ar ? "إعادة نفس الطلب" : "Replay same request"}
          </button>
        </div>
      )}
      {pending && (
        <fieldset
          className="booking-request-controls"
          disabled={busy || !!uncertain || !online || receptionAccessPending}
        >
          {c.booking && (
            <>
              <label className="field">
                <span>{t("date")}</span>
                <input
                  type="date"
                  aria-label={t("date")}
                  value={selectedDay}
                  onChange={(e) =>
                    patch("requestApproval", {
                      day: e.target.value,
                      startAt: "",
                      agreed: false,
                    })
                  }
                />
              </label>
              <State resource={slots}>
                <div className="slots booking-request-alternatives">
                  {(slots.data || []).map((slot) => (
                    <button
                      type="button"
                      key={slot.startAt}
                      className={
                        selectedStart === slot.startAt ? "selected" : ""
                      }
                      onClick={() =>
                        patch("requestApproval", {
                          startAt: slot.startAt,
                          agreed: false,
                        })
                      }
                    >
                      {date(slot.startAt, lang)}
                    </button>
                  ))}
                </div>
              </State>
              {!slots.fetching &&
                !slots.data?.some((slot) => slot.startAt === selectedStart) && (
                  <p className="callout">
                    {ar
                      ? "الوقت المطلوب غير متاح؛ لا يتغير دون اختيار بديل وموافقة ولي الأمر"
                      : "The requested time is unavailable; choose an alternative with the guardian's agreement"}
                  </p>
                )}
              {slots.data?.find((slot) => slot.startAt === selectedStart) && (
                <p>
                  {ar
                    ? "سعر الزيارة عند التأكيد: "
                    : "Visit price at confirmation: "}
                  {money(
                    slots.data.find((slot) => slot.startAt === selectedStart)
                      ?.priceMinor || 0,
                    lang,
                  )}
                </p>
              )}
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
                    : "Guardian agreed to this alternative"}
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
              aria-label={
                ar
                  ? "سبب القرار / الاتفاق مع ولي الأمر"
                  : "Reason / agreement with the guardian"
              }
              value={disposition.reason || ""}
              onChange={(e) =>
                patch("requestDisposition", { reason: e.target.value })
              }
            />
          </label>
          <div className="row-actions">
            {c.booking && (
              <button
                className="primary"
                disabled={
                  reviewRequired ||
                  current.fetching ||
                  slots.fetching ||
                  !slots.data?.some((slot) => slot.startAt === selectedStart) ||
                  (alternative &&
                    (!fields.agreed ||
                      !String(disposition.reason || "").trim()))
                }
                onClick={() => void execute("approve")}
              >
                {ar ? "تأكيد الموعد" : "Confirm appointment"}
              </button>
            )}
            <button
              disabled={
                reviewRequired || !String(disposition.reason || "").trim()
              }
              onClick={() => void execute("reject")}
            >
              {ar ? "رفض الطلب" : "Reject request"}
            </button>
            <button
              disabled={
                reviewRequired || !String(disposition.reason || "").trim()
              }
              onClick={() => void execute("cancel")}
            >
              {ar ? "إلغاء الطلب" : "Cancel request"}
            </button>
          </div>
        </fieldset>
      )}
    </Modal>
  );
}
