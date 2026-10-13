import { useEffect, useRef, useState } from "react";
import { api, ApiError, list, type Row } from "./api";
import { useApp, useResource, day, date, money, timestamp } from "./ui";
import Modal from "./modal";
import { PatientSearch, PatientIdentity } from "./patient-search";
import { PatientDemographics } from "./patient-demographics";
import {
  commandAttempt,
  receptionCommandPermissions,
  type ReceptionDraft,
  type ReceptionCommandStage,
} from "./reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "./reception-command";
import {
  receptionCapabilities,
  receptionLabel,
  type ReceptionRow,
} from "./reception-model";
export function RegistrationDialog({
  clinic,
  patient,
  appointment,
  visit,
  initialMode,
  onClose,
  onSaved,
}: {
  clinic: Row;
  patient?: Row;
  appointment?: Row;
  visit?: ReceptionRow;
  initialMode: "arrival" | "booking";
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
    c = receptionCapabilities(actor);
  const key = useRef(
    appointment
      ? `registration:appointment:${appointment.id}`
      : patient
        ? `registration:patient:${patient.id}`
        : "registration:new",
  ).current;
  const owner = useRef(actor?.id).current;
  const [draft] = useState<ReceptionDraft>(() => {
    const stored = receptionDrafts.current[key] || {
      key,
      context: {
        ...(patient
          ? { patientId: patient.id, patientName: patient.name }
          : {}),
        ...(appointment
          ? {
              patientId: appointment.patientId,
              patientName: appointment.patientName,
              appointmentId: appointment.id,
            }
          : {}),
        ...(visit
          ? {
              patientId: visit.patientId,
              patientName: visit.patientName,
              visitId: visit.visitId,
            }
          : {}),
      },
      completedStages: [],
      versions: {},
      sections: {},
      attempts: {},
    };
    receptionDrafts.current[key] = stored;
    return stored;
  });
  const [mode, setMode] = useState(initialMode),
    [selected, setSelected] = useState<Row | null>(patient || null),
    [creating, setCreating] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [review, setReview] = useState<Row | null>(null),
    [recoveryStage, setRecoveryStage] = useState<ReceptionCommandStage | null>(
      null,
    ),
    [recoveryRows, setRecoveryRows] = useState<Row[] | null>(null),
    [recoveryHasMore, setRecoveryHasMore] = useState(false);
  const recoveryCursor = useRef({ offset: 0, limit: 200 });
  const reviewAuthority = useRef("");
  reviewAuthority.current = JSON.stringify([
    actor?.id,
    actor?.permissions,
    receptionAccessPending,
  ]);
  useEffect(() => {
    setRecoveryStage(null);
    setRecoveryRows(null);
    setRecoveryHasMore(false);
  }, [actor?.id, actor?.permissions, receptionAccessPending]);
  const selectedAppointment =
    draft.sections.arrival?.appointment || appointment;
  const section = mode === "booking" ? "booking" : "arrival";
  const fields = draft.sections[section] || {};
  const pinned = selectedAppointment;
  const edited = (patch: Row) => {
    draft.sections[section] = { ...fields, ...patch };
    setRevision((r) => r + 1);
  };
  useEffect(() => {
    if (appointment && c.queueManage && !draft.sections.arrival?.appointment) {
      draft.sections.arrival = {
        ...draft.sections.arrival,
        appointment: structuredClone(appointment),
        visitType: appointment.visitType,
        priority: appointment.priority,
        slotAt: appointment.startAt || appointment.slotAt,
      };
      draft.versions.appointment = appointment.version;
      setRevision((r) => r + 1);
    }
  }, []);
  const patientRecord = useResource<Row>(
    !selected &&
      draft.context.patientId &&
      c.registryRead &&
      !receptionAccessPending
      ? "/staff/patients/" + encodeURIComponent(draft.context.patientId)
      : null,
  );
  const identity = selected || patientRecord.data;
  const config = useResource<Row>(
    c.registryRead && !receptionAccessPending
      ? "/staff/workflow-settings"
      : null,
  );
  const types = list(config.data?.schedule?.visitTypes || clinic.visitTypes);
  const visitType = fields.visitType || "",
    priority = fields.priority || "normal",
    bookingDay = fields.day || day();
  const slots = useResource<Row[]>(
    mode === "booking" && c.booking && visitType && !receptionAccessPending
      ? `/staff/appointments/slots?day=${bookingDay}&visitType=${encodeURIComponent(visitType)}&priority=${priority}`
      : null,
  );
  const uncertain = Object.entries(draft.attempts).find(
    ([, a]) => a.status === "uncertain" || isReceptionAttemptRunning(a),
  );
  const allowed = mode === "booking" ? c.booking : c.queueManage;
  const choose = (row: Row) => {
    if (uncertain) return;
    setSelected(row);
    setCreating(false);
    draft.context = { patientId: row.id, patientName: row.name };
    if (recoveryStage === "patient.create") {
      delete draft.versions["reviewRequired:patient.create"];
      setRecoveryStage(null);
      setRecoveryRows(null);
    }
    setError("");
  };
  const recoveryNeeded = (
    [
      "patient.create",
      "appointment.book",
      "visit.arrive",
    ] as ReceptionCommandStage[]
  ).find(
    (stage) =>
      !draft.attempts[stage] &&
      (draft.versions["reviewRequired:" + stage] ||
        (draft.completedStages.includes(stage) &&
          (stage !== "patient.create" || !draft.context.patientId))),
  );
  const reviewRecords = async (more = false) => {
    if (!recoveryNeeded || busy || receptionAccessPending) return;
    setBusy(true);
    setError("");
    const expectedAuthority = reviewAuthority.current;
    try {
      const offset = more
        ? recoveryCursor.current.offset + recoveryCursor.current.limit
        : 0;
      let hasMore = false,
        limit = 200;
      const read = async <T,>(path: string) =>
        api<T>(
          path + "&offset=" + offset,
          "GET",
          undefined,
          undefined,
          (response) => {
            hasMore = response.headers.get("X-Has-More") === "true";
            const value = Number(response.headers.get("X-Page-Limit") || 200);
            limit =
              Number.isFinite(value) && value > 0 && value <= 1000
                ? value
                : 200;
          },
        );
      const stage = recoveryNeeded;
      let rows: Row[];
      if (stage === "patient.create") {
        if (!c.registryRead)
          throw new Error(
            ar
              ? "يلزم موظف مخول بقراءة سجل المرضى لمراجعة الهوية"
              : "An authorized patient registry reader must review identity records",
          );
        rows = await read<Row[]>(
          "/staff/patients?search=" +
            encodeURIComponent(draft.context.patientName || ""),
        );
      } else if (stage === "appointment.book")
        rows = await read<Row[]>(
          "/staff/appointments?patientId=" +
            encodeURIComponent(draft.context.patientId),
        );
      else if (c.registryRead)
        rows = await read<Row[]>(
          "/staff/visits?patientId=" +
            encodeURIComponent(draft.context.patientId) +
            (draft.context.visitId
              ? "&id=" + encodeURIComponent(draft.context.visitId)
              : ""),
        );
      else {
        const current = await read<Row>(
          "/staff/reception/day?search=" +
            encodeURIComponent(draft.context.patientName || ""),
        );
        rows = (current.rows || [])
          .filter(
            (row: Row) =>
              row.kind === "visit" && row.patientId === draft.context.patientId,
          )
          .map((row: Row) => ({ ...row, id: row.visitId }));
      }
      if (
        receptionDrafts.current[key] !== draft ||
        reviewAuthority.current !== expectedAuthority
      )
        return;
      recoveryCursor.current = { offset, limit };
      setRecoveryHasMore(hasMore);
      setRecoveryStage(stage);
      const projected = rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(([key]) =>
            [
              "id",
              "patientId",
              "patientName",
              "name",
              "dob",
              "phone",
              "address",
              "status",
              "startAt",
              "slotAt",
              "version",
              "visitType",
            ].includes(key),
          ),
        ),
      );
      setRecoveryRows((previous) =>
        more ? [...(previous || []), ...projected] : projected,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const adoptRecord = (row: Row) => {
    if (!recoveryStage) return;
    delete draft.versions["reviewRequired:" + recoveryStage];
    if (recoveryStage === "patient.create") {
      choose(row);
      setRecoveryStage(null);
      setRecoveryRows(null);
    } else finish(recoveryStage, row);
  };
  const finish = (stage: ReceptionCommandStage, result: Row) => {
    if (!draft.completedStages.includes(stage))
      draft.completedStages.push(stage);
    if (stage === "patient.create") {
      draft.context = {
        ...draft.context,
        patientId: result.id,
        patientName: result.name,
      };
      setSelected(result);
      setCreating(false);
      return;
    }
    const context = {
      ...draft.context,
      ...(stage === "visit.arrive"
        ? { visitId: result.id }
        : { appointmentId: result.id }),
    };
    draft.context = context;
    changed();
    onSaved(context);
  };
  const execute = async (
    stage: ReceptionCommandStage,
    path: string,
    body: Row,
    exact = false,
  ) => {
    if (
      busy ||
      !actor ||
      receptionAccessPending ||
      !receptionCommandPermissions(actor)[stage]
    )
      return;
    if (uncertain && !exact) {
      setError(
        ar
          ? "أعد المحاولة السابقة لتأكيد نتيجتها"
          : "Retry the existing request to confirm its outcome",
      );
      return;
    }
    if (
      !exact &&
      !draft.attempts[stage] &&
      (draft.completedStages.includes(stage) ||
        draft.versions["reviewRequired:" + stage])
    ) {
      setError(
        ar
          ? "راجع السجل الحالي قبل طلب جديد؛ قد تكون الخطوة اكتملت بالفعل"
          : "Review the current record before a new request; this stage may be already completed",
      );
      return;
    }
    setBusy(true);
    setError("");
    let attempt = exact
      ? draft.attempts[stage]
      : commandAttempt(draft.attempts[stage], path, "POST", body);
    draft.attempts[stage] = attempt;
    try {
      let result: Row;
      try {
        result = await runReceptionAttempt<Row>(attempt);
      } catch (e) {
        if (
          e instanceof ApiError &&
          e.code === "daily_visit_limit" &&
          stage !== "patient.create" &&
          window.confirm(
            ar
              ? "تم بلوغ الحد الأقصى. هل تؤكد الحجز مع تجاوز العدد المحدد؟ سيُسجّل التجاوز باسمك."
              : "The daily or visit-type booking limit has been reached. Confirm booking above the configured count? The override will be recorded under your account.",
          )
        ) {
          attempt = commandAttempt(undefined, path, "POST", {
            ...attempt.body,
            capacityOverride: true,
          });
          draft.attempts[stage] = attempt;
          result = await runReceptionAttempt<Row>(attempt);
        } else throw e;
      }
      // A permission refresh can sanitize the attempt while its response is in flight.
      if (
        receptionDrafts.current[key] !== draft ||
        draft.attempts[stage] !== attempt
      )
        return;
      finish(stage, result);
    } catch (e) {
      if (draft.attempts[stage] === attempt) setError((e as Error).message);
      if (stage === "patient.create" && !exact) throw e;
    } finally {
      setBusy(false);
      setRevision((r) => r + 1);
    }
  };
  const save = () => {
    const stage = mode === "booking" ? "appointment.book" : "visit.arrive";
    const body: Row = {
      patientId: draft.context.patientId,
      visitType,
      priority,
    };
    if (mode === "booking")
      Object.assign(body, {
        startAt: fields.startAt,
        source: fields.source || "staff",
        notes: fields.notes || "",
      });
    else
      Object.assign(body, {
        slotAt: pinned
          ? pinned.startAt || pinned.slotAt
          : timestamp(fields.slotAt),
        ...(pinned
          ? {
              appointmentId: pinned.id,
              appointmentVersion: draft.versions.appointment ?? pinned.version,
            }
          : {}),
      });
    void execute(
      stage,
      mode === "booking" ? "/staff/appointments" : "/staff/visits",
      body,
    );
  };
  if (owner !== actor?.id || receptionDrafts.current[key] !== draft)
    return null;
  return (
    <Modal
      title={
        ar
          ? "تسجيل الطفل والحضور والحجز"
          : "Child registration, arrival and booking"
      }
      closeLabel={t("close")}
      onClose={onClose}
    >
      <div className="row-actions">
        {c.queueManage && (
          <button
            disabled={!!uncertain || busy}
            aria-pressed={mode === "arrival"}
            onClick={() => setMode("arrival")}
          >
            {ar ? "الحضور" : "Arrival"}
          </button>
        )}
        {c.booking && (
          <button
            disabled={!!uncertain || busy}
            aria-pressed={mode === "booking"}
            onClick={() => setMode("booking")}
          >
            {ar ? "الحجز" : "Booking"}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {recoveryNeeded && (
        <section
          aria-label={
            ar ? "مراجعة نتيجة الحفظ السابقة" : "Review previous save outcome"
          }
        >
          <p>
            {ar
              ? "سُحبت بيانات المحاولة السابقة مع تغير الصلاحيات. راجع السجل الحالي؛ لا تعود بيانات الطلب أو مفتاحه."
              : "The previous command payload was removed after permissions changed. Review current records; its body and key cannot be restored."}
          </p>
          <button
            disabled={busy || receptionAccessPending}
            onClick={() => void reviewRecords()}
          >
            {ar ? "مراجعة السجلات الحالية" : "Review current records"}
          </button>
        </section>
      )}
      {recoveryStage && recoveryRows && (
        <section aria-label={ar ? "السجلات الحالية" : "Current records"}>
          {recoveryRows.map((row) => (
            <div key={row.id}>
              <bdi dir="ltr">{row.id}</bdi>
              <span>
                {" "}
                {row.name || row.patientName}{" "}
                {row.slotAt || row.startAt
                  ? date(row.slotAt || row.startAt, lang)
                  : ""}{" "}
                {receptionLabel(row.status, lang)}
              </span>
              <button onClick={() => adoptRecord(row)}>
                {(ar ? "استخدام السجل الحالي " : "Use existing record ") +
                  row.id}
              </button>
            </div>
          ))}
          {recoveryStage === "patient.create" && (
            <PatientSearch
              value=""
              onSelect={adoptRecord}
              onNew={() => setCreating(true)}
            />
          )}
          <p>
            {ar
              ? "النتيجة غير المحسومة تظل محمية حتى تحديد السجل المحفوظ. غياب صف من قائمة اليوم لا يثبت عدم الحفظ."
              : "An unresolved outcome remains guarded until a saved record is identified. Absence from today's projection does not prove it was unsaved."}
          </p>
          {recoveryHasMore && (
            <button
              disabled={busy || receptionAccessPending}
              onClick={() => void reviewRecords(true)}
            >
              {ar ? "تحميل سجلات أقدم للمراجعة" : "Load older current records"}
            </button>
          )}
          {recoveryStage === "visit.arrive" && !c.registryRead && (
            <p>
              {ar
                ? "إن لم يظهر السجل، يلزم موظف مخول بمراجعة تاريخ زيارات الطفل قبل طلب آخر."
                : "If the record is absent, an authorized registry reader must review the child's visit history; a new request remains blocked."}
            </p>
          )}
        </section>
      )}

      {uncertain && (
        <div role="status">
          <p>
            {ar
              ? "لم تتأكد نتيجة الحفظ. أعد نفس الطلب قبل تغيير البيانات."
              : "The save outcome is uncertain. Replay the same request before editing."}
          </p>
          <button
            disabled={
              busy ||
              receptionAccessPending ||
              !actor ||
              !receptionCommandPermissions(actor)[
                uncertain[0] as ReceptionCommandStage
              ]
            }
            onClick={() =>
              void execute(
                uncertain[0] as ReceptionCommandStage,
                uncertain[1].path,
                uncertain[1].body,
                true,
              )
            }
          >
            {ar ? "إعادة نفس الطلب" : "Retry same request"}
          </button>
        </div>
      )}
      <fieldset
        disabled={busy || !!uncertain || receptionAccessPending || !online}
      >
        {!pinned && !creating && (
          <PatientSearch
            value=""
            onSelect={choose}
            onNew={() => setCreating(true)}
          />
        )}
        {creating && c.registryWrite && (
          <PatientDemographics
            draft={draft.sections.patient}
            onDraft={(values) => {
              if (c.registryWrite) draft.sections.patient = values;
            }}
            onSubmit={(values) =>
              execute("patient.create", "/staff/patients", {
                ...values,
                temporary: values.temporary === "true",
              })
            }
          />
        )}
        {draft.context.patientId && (
          <>
            <p>
              {(ar ? "الطفل المختار: " : "Selected child: ") +
                draft.context.patientName}
            </p>
            {identity && c.registryRead && (
              <PatientIdentity patient={identity} />
            )}
          </>
        )}
        {allowed && !creating && (
          <div className="form-grid">
            <label>
              {t("visitType")}
              <select
                aria-label={t("visitType")}
                value={visitType}
                disabled={!!pinned}
                onChange={(e) =>
                  edited({ visitType: e.target.value, startAt: "" })
                }
              >
                <option value="">—</option>
                {types
                  .filter((type) => type.enabled !== false)
                  .map((type) => (
                    <option key={type.id} value={type.id}>
                      {type[ar ? "nameAr" : "nameEn"] || type.id}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {t("priority")}
              <select
                aria-label={t("priority")}
                value={priority}
                disabled={!!pinned}
                onChange={(e) =>
                  edited({ priority: e.target.value, startAt: "" })
                }
              >
                {["normal", "urgent"].map((v) => (
                  <option key={v} value={v}>
                    {receptionLabel(v, lang)}
                  </option>
                ))}
              </select>
            </label>
            {mode === "booking" ? (
              <>
                <label>
                  {t("date")}
                  <input
                    type="date"
                    value={bookingDay}
                    onChange={(e) =>
                      edited({ day: e.target.value, startAt: "" })
                    }
                  />
                </label>
                <div className="slots">
                  {(slots.data || []).map((slot) => (
                    <button
                      type="button"
                      key={slot.startAt}
                      aria-pressed={fields.startAt === slot.startAt}
                      onClick={() => edited({ startAt: slot.startAt })}
                    >
                      {date(slot.startAt, lang)}
                    </button>
                  ))}
                </div>
                {slots.error && <p role="alert">{slots.error}</p>}
                <label>
                  {ar ? "المصدر" : "Source"}
                  <select
                    value={fields.source || "staff"}
                    onChange={(e) => edited({ source: e.target.value })}
                  >
                    {["staff", "phone", "guardian"].map((v) => (
                      <option key={v} value={v}>
                        {receptionLabel(v, lang)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("notes")}
                  <textarea
                    value={fields.notes || ""}
                    onChange={(e) => edited({ notes: e.target.value })}
                  />
                </label>
              </>
            ) : pinned ? (
              <div>
                <p>{date(pinned.startAt || pinned.slotAt, lang)}</p>
                <p>{pinned.notes}</p>
              </div>
            ) : (
              <label>
                {t("time")}
                <input
                  type="datetime-local"
                  aria-label={t("time")}
                  value={fields.slotAt || ""}
                  onChange={(e) => edited({ slotAt: e.target.value })}
                />
              </label>
            )}
            <p>
              {pinned && pinned.priceMinor == null && pinned.price_minor == null
                ? ar
                  ? "الرسوم المثبتة في الموعد"
                  : "Fee recorded in the appointment"
                : money(
                    pinned
                      ? (pinned.priceMinor ?? pinned.price_minor)
                      : types.find((type) => type.id === visitType)
                          ?.priceMinor || 0,
                    lang,
                  )}
            </p>
            <button
              type="button"
              disabled={
                !draft.context.patientId ||
                !visitType ||
                (mode === "booking"
                  ? !fields.startAt
                  : !pinned && !fields.slotAt)
              }
              onClick={save}
            >
              {mode === "booking"
                ? ar
                  ? "حفظ الحجز"
                  : "Save booking"
                : ar
                  ? "حفظ الحضور"
                  : "Save arrival"}
            </button>
          </div>
        )}
      </fieldset>
      {pinned && error && !uncertain && c.queueManage && (
        <button
          disabled={busy || receptionAccessPending}
          onClick={async () => {
            const expectedAuthority = reviewAuthority.current;
            setBusy(true);
            try {
              let latest: Row | undefined,
                more = true,
                offset = 0;
              for (let page = 0; page < 20 && more && !latest; page++) {
                let limit = 200;
                const path = c.booking
                  ? "/staff/appointments?patientId=" +
                    encodeURIComponent(draft.context.patientId)
                  : "/staff/reception/day?search=" +
                    encodeURIComponent(draft.context.patientName || "");
                const data = await api<Row | Row[]>(
                  path + "&offset=" + offset,
                  "GET",
                  undefined,
                  undefined,
                  (response) => {
                    more = response.headers.get("X-Has-More") === "true";
                    const size = Number(
                      response.headers.get("X-Page-Limit") || 200,
                    );
                    limit = Number.isFinite(size) && size > 0 ? size : 200;
                  },
                );
                const rows = c.booking
                  ? (data as Row[])
                  : (data as Row).rows || [];
                const match = rows.find((row: Row) =>
                  c.booking
                    ? row.id === pinned.id
                    : row.kind === "expected" &&
                      row.appointmentId === pinned.id,
                );
                if (match)
                  latest = c.booking
                    ? match
                    : {
                        ...match,
                        id: match.appointmentId,
                        startAt: match.slotAt,
                      };
                offset += limit;
              }
              if (
                reviewAuthority.current !== expectedAuthority ||
                receptionDrafts.current[key] !== draft
              )
                return;
              if (!latest)
                throw new Error(
                  ar ? "الموعد غير متاح" : "Appointment unavailable",
                );
              setReview(latest);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {ar ? "مراجعة آخر بيانات الموعد" : "Review latest appointment"}
        </button>
      )}
      {review && c.queueManage && (
        <div role="status">
          <p>
            {date(review.startAt, lang)} ·{" "}
            {types.find((type) => type.id === review.visitType)?.[
              ar ? "nameAr" : "nameEn"
            ] || review.visitType}{" "}
            ·{" "}
            {review.priceMinor == null
              ? ar
                ? "الرسوم المثبتة في الموعد"
                : "Fee recorded in the appointment"
              : money(review.priceMinor, lang)}{" "}
            · {receptionLabel(review.priority, lang)} · {review.notes}
          </p>
          <button
            onClick={() => {
              draft.sections.arrival = {
                appointment: structuredClone(review),
                visitType: review.visitType,
                priority: review.priority,
                slotAt: review.startAt,
              };
              draft.versions.appointment = review.version;
              setReview(null);
              setError("");
              setRevision(revision + 1);
            }}
          >
            {ar ? "راجعت بيانات الموعد" : "Use reviewed appointment"}
          </button>
        </div>
      )}
    </Modal>
  );
}
