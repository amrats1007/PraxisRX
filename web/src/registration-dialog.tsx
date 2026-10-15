import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardPlus,
  Pencil,
  UserRound,
  UserRoundPlus,
} from "lucide-react";
import { BookingRequestDialog } from "./booking-request-dialog";
import { FollowupBookingDialog } from "./followup-booking-dialog";
import type { BookingRequest } from "./reception-model";
import { api, ApiError, field, list, parse, type Row } from "./api";
import { useApp, useResource, day, date, money, timestamp } from "./ui";
import Modal from "./modal";
import {
  PatientSearch,
  PatientIdentity,
  usePatientMatches,
} from "./patient-search";
import { PatientDemographics } from "./patient-demographics";
import { VisitIntake } from "./visit-intake";
import { VisitResults } from "./visit-results";
import { VisitPayments } from "./visit-payments";
import { VisitPaymentChoice } from "./visit-payment-choice";
import "./reception-dialogs.css";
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
  receptionAge,
  receptionCapabilities,
  receptionLabel,
  requestBookingDay,
  type ReceptionRow,
} from "./reception-model";
function contactHasDetails(contact: Row) {
  return Object.values(contact).some(
    (value) => String(value ?? "").trim() !== "",
  );
}
type RegistrationDialogProps = {
  clinic: Row;
  patient?: Row;
  appointment?: Row;
  visit?: ReceptionRow;
  bookingRequest?: BookingRequest;
  followupTask?: Row;
  initialMode: "arrival" | "booking";
  newPatient?: boolean;
  patientOnly?: boolean;
  onClose: () => void;
  onSaved: (context: Row) => void;
};
export function RegistrationDialog(props: RegistrationDialogProps) {
  return !props.patientOnly && props.followupTask ? (
    <FollowupBookingDialog
      clinic={props.clinic}
      task={props.followupTask}
      onClose={props.onClose}
      onSaved={props.onSaved}
    />
  ) : !props.patientOnly && props.bookingRequest ? (
    <BookingRequestDialog
      clinic={props.clinic}
      request={props.bookingRequest}
      onClose={props.onClose}
      onSaved={props.onSaved}
    />
  ) : (
    <RegularRegistrationDialog {...props} />
  );
}

function RegistrationResultsFields({
  patientId,
  fields,
  onChange,
  onFiles,
  locked,
}: {
  patientId?: string;
  fields: Row;
  onChange: (patch: Row) => void;
  onFiles: (files: File[]) => void;
  locked: boolean;
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const orders = useResource<Row[]>(
    patientId && c.captureResults && !receptionAccessPending
      ? "/staff/test-orders?patientId=" + encodeURIComponent(patientId)
      : null,
  );
  return (
    <details className="registration-results-details">
      <summary>
        {ar ? "نتائج الفحوصات والمرفقات" : "Test results and attachments"}
        <span className="reception-dialog-pill">
          {ar ? "اختياري" : "Optional"}
        </span>
      </summary>
      <div className="reception-dialog-fields">
        <label className="field">
          <span>{ar ? "مصدر النتيجة" : "Result source"}</span>
          <select
            aria-label={ar ? "مصدر النتيجة" : "Result source"}
            disabled={locked}
            value={fields.source || "patient"}
            onChange={(e) =>
              onChange({ source: e.target.value, order: undefined, name: "" })
            }
          >
            <option value="patient">
              {ar ? "نتيجة أحضرها المريض" : "Result brought by patient"}
            </option>
            <option value="doctor" disabled={!patientId}>
              {ar ? "طلب سابق من الطبيب" : "Previous doctor order"}
            </option>
          </select>
        </label>
        {fields.source === "doctor" ? (
          <label className="field">
            <span>{ar ? "طلب الفحص" : "Test order"}</span>
            <select
              aria-label={ar ? "طلب الفحص" : "Test order"}
              disabled={locked}
              value={fields.order?.id || ""}
              onChange={(e) => {
                const order = (orders.data || []).find(
                  (row) => row.id === e.target.value,
                );
                onChange({
                  order: order ? structuredClone(order) : undefined,
                  name: order?.name || "",
                });
              }}
            >
              <option value="">
                {ar ? "اختر طلب الطبيب" : "Choose doctor order"}
              </option>
              {(orders.data || [])
                .filter((row) => row.status !== "cancelled")
                .map((row) => (
                  <option value={row.id} key={row.id}>
                    {row.name} · {row.status}
                  </option>
                ))}
            </select>
          </label>
        ) : (
          <label className="field">
            <span>{ar ? "اسم الفحص" : "Test name"}</span>
            <input
              aria-label={ar ? "اسم الفحص" : "Test name"}
              disabled={locked}
              placeholder={
                ar ? "اسم الفحص المستلم" : "Name of the received test"
              }
              value={fields.name || ""}
              onChange={(e) => onChange({ name: e.target.value })}
            />
          </label>
        )}
        <label className="field wide">
          <span>{ar ? "نص النتيجة" : "Result text"}</span>
          <textarea
            aria-label={ar ? "نص النتيجة" : "Result text"}
            disabled={locked}
            value={fields.text || ""}
            onChange={(e) => onChange({ text: e.target.value })}
          />
        </label>
        {fields.source === "doctor" && fields.order?.status !== "ordered" && (
          <label className="field wide">
            <span>
              {ar
                ? "سبب إضافة أو تصحيح النتيجة"
                : "Result addition or correction reason"}
            </span>
            <input
              aria-label={
                ar
                  ? "سبب إضافة أو تصحيح النتيجة"
                  : "Result addition or correction reason"
              }
              value={fields.reason || ""}
              onChange={(e) => onChange({ reason: e.target.value })}
            />
          </label>
        )}
        {c.uploadAttachments && (
          <label className="field wide">
            <span>{ar ? "مرفقات النتيجة" : "Result attachments"}</span>
            <input
              type="file"
              multiple
              aria-label={ar ? "مرفقات النتيجة" : "Result attachments"}
              onChange={(e) => onFiles(Array.from(e.target.files || []))}
            />
          </label>
        )}
      </div>
      {orders.error && <p role="alert">{orders.error}</p>}
      <p className="reception-dialog-note">
        {ar
          ? "تُحفظ النتيجة والمرفقات في سياقها الأصلي؛ مراجعة الطبيب منفصلة عن استلام النتيجة."
          : "Results and attachments retain their original context; physician review is separate from receipt."}
      </p>
    </details>
  );
}
function RegularRegistrationDialog({
  clinic,
  patient,
  appointment,
  visit,
  initialMode,
  newPatient = false,
  patientOnly = false,
  onClose,
  onSaved,
}: {
  clinic: Row;
  patient?: Row;
  appointment?: Row;
  visit?: ReceptionRow;
  initialMode: "arrival" | "booking";
  newPatient?: boolean;
  patientOnly?: boolean;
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
    patientOnly
      ? "registration:patient-only:create"
      : visit
        ? `registration:visit:${visit.visitId}`
        : appointment
          ? `registration:appointment:${appointment.id}`
          : patient
            ? `registration:patient:${patient.id}`
            : newPatient
              ? "registration:create"
              : "registration:new",
  ).current;
  const owner = useRef(actor?.id).current;
  const [draft] = useState<ReceptionDraft>(() => {
    const previous = receptionDrafts.current[key];
    // A patient choice and unsaved visit options belong to the closed lookup.
    // Creation, clinical details and command recovery keep their original draft.
    const freshLookup =
      key === "registration:new" &&
      previous?.context.patientId &&
      !previous.context.visitId &&
      !previous.context.appointmentId &&
      !previous.legacyIntake &&
      Object.keys(previous.sections).every((section) =>
        ["arrival", "booking"].includes(section),
      ) &&
      previous.completedStages.length === 0 &&
      Object.keys(previous.attempts).length === 0 &&
      Object.keys(previous.versions).length === 0 &&
      !Object.keys(receptionDrafts.current).some((name) =>
        name.startsWith(key + ":"),
      );
    const stored = (freshLookup ? undefined : previous) || {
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
              appointmentDay: appointment.startAt
                ? requestBookingDay(appointment.startAt)
                : "",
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
    [creating, setCreating] = useState(
      (newPatient || patientOnly || !!draft.sections.patient) &&
        !draft.context.patientId,
    ),
    [editing, setEditing] = useState<Row | null>(null),
    [editReview, setEditReview] = useState<Row | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [review, setReview] = useState<Row | null>(null),
    [recoveryStage, setRecoveryStage] = useState<ReceptionCommandStage | null>(
      null,
    ),
    [recoveryRows, setRecoveryRows] = useState<Row[] | null>(null),
    [recoveryHasMore, setRecoveryHasMore] = useState(false);
  const flow = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const invalidField = useRef<HTMLInputElement | HTMLSelectElement | null>(
    null,
  );
  useEffect(() => {
    if (!error || busy) return;
    const target = invalidField.current?.matches(":invalid")
      ? invalidField.current
      : feedback.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [error, busy]);
  const patientFields = draft.sections.patient || {};
  const matches = usePatientMatches(
    creating ? String(patientFields.phone || patientFields.name || "") : "",
  );
  const patientEdited = (patch: Row) => {
    if (!c.registryWrite) return;
    draft.sections.patient = { ...draft.sections.patient, ...patch };
    setRevision((r) => r + 1);
  };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const live = useRef({ actor, receptionAccessPending });
  live.current = { actor, receptionAccessPending };
  const ownsStage = (stage: ReceptionCommandStage) =>
    mounted.current &&
    live.current.actor?.id === owner &&
    !live.current.receptionAccessPending &&
    receptionDrafts.current[key] === draft &&
    !!live.current.actor &&
    receptionCommandPermissions(live.current.actor)[stage];
  useEffect(() => {
    if (!c.registryRead || !c.registryWrite) {
      setEditing(null);
      setEditReview(null);
    }
  }, [c.registryRead, c.registryWrite]);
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
  const editingBooking = !!appointment && initialMode === "booking";
  const edited = (patch: Row) => {
    draft.sections[section] = { ...fields, ...patch };
    setRevision((r) => r + 1);
  };
  useEffect(() => {
    if (appointment && c.booking && editingBooking && !draft.sections.booking) {
      draft.sections.booking = {
        visitType: appointment.visitType,
        priority: appointment.priority,
        day: requestBookingDay(appointment.startAt || appointment.slotAt),
        startAt: appointment.startAt || appointment.slotAt,
        source: appointment.source || "staff",
        notes: appointment.notes || "",
      };
      draft.versions.appointment = appointment.version;
      setRevision((r) => r + 1);
    }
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
    !patientOnly && c.registryRead && !receptionAccessPending
      ? "/staff/workflow-settings"
      : null,
  );
  const types = list(config.data?.schedule?.visitTypes || clinic.visitTypes);
  const visitType =
      fields.visitType ||
      types.find((type) => type.enabled !== false)?.id ||
      "",
    priority = fields.priority || "normal",
    bookingDay = fields.day || day();
  const queueDay = useResource<Row>(
    !patientOnly &&
      c.queueManage &&
      !receptionAccessPending &&
      mode === "arrival" &&
      !visit
      ? "/staff/reception/day"
      : null,
  );
  const slots = useResource<Row[]>(
    !patientOnly &&
      mode === "booking" &&
      c.booking &&
      visitType &&
      !receptionAccessPending &&
      !visit
      ? `/staff/appointments/slots?day=${bookingDay}&visitType=${encodeURIComponent(visitType)}&priority=${priority}`
      : null,
  );
  const configuredType = types.find((type) => type.id === visitType);
  const configuredPrice =
    priority === "urgent"
      ? (configuredType?.urgentPriceMinor ?? configuredType?.priceMinor ?? 0)
      : (configuredType?.priceMinor ?? 0);
  const effectivePrice =
    mode === "booking"
      ? (slots.data?.find((slot) => slot.startAt === fields.startAt)
          ?.priceMinor ?? configuredPrice)
      : configuredPrice;
  const registered =
    !patientOnly &&
    !visit &&
    (draft.completedStages.includes("visit.arrive") ||
      draft.completedStages.includes("appointment.book") ||
      draft.completedStages.includes("appointment.update"));
  const registrationResult = draft.attempts["visit.arrive"]?.result;
  const resultFiles = useRef<File[]>([]);
  useEffect(() => {
    if (owner === actor?.id && c.captureResults && c.uploadAttachments) return;
    resultFiles.current = [];
    const input = document.querySelector<HTMLInputElement>(
      '#reception-registration-dialog .registration-results-details input[type="file"]',
    );
    if (input) input.value = "";
  }, [actor?.id, c.captureResults, c.uploadAttachments, owner]);
  const resultFields = draft.sections.results || {};
  const resultEdited = (patch: Row) => {
    if (!c.captureResults) return;
    draft.sections.results = { ...draft.sections.results, ...patch };
    setRevision((r) => r + 1);
  };
  const bookingReviewRequired =
    !!draft.versions["reviewRequired:appointment.update"];
  const canStartAnother =
    registered &&
    !pinned &&
    !visit &&
    ["visit.arrive", "appointment.book"].some(
      (stage) => draft.attempts[stage]?.status === "confirmed",
    ) &&
    !Object.keys(draft.versions).some((name) =>
      name.startsWith("reviewRequired:"),
    ) &&
    Object.entries(draft.attempts).every(
      ([stage, attempt]) =>
        [
          "patient.create",
          "patient.update",
          "visit.arrive",
          "appointment.book",
        ].includes(stage) &&
        attempt.status === "confirmed" &&
        !isReceptionAttemptRunning(attempt),
    );
  const startAnother = () => {
    if (
      !canStartAnother ||
      busy ||
      flow.current ||
      receptionAccessPending ||
      actor?.id !== owner
    )
      return;
    draft.context = {
      patientId: draft.context.patientId,
      patientName: draft.context.patientName,
    };
    draft.completedStages = [];
    draft.versions = {};
    draft.sections = {};
    draft.attempts = {};
    resultFiles.current = [];
    setError("");
    setRevision((r) => r + 1);
  };
  const intakeFields = draft.sections.intakeManual || {};
  const intakeEdited = (patch: Row) => {
    if (!c.intake) return;
    draft.sections.intakeManual = { ...draft.sections.intakeManual, ...patch };
    setRevision((r) => r + 1);
  };
  const nextQueue =
    Math.max(
      0,
      ...(queueDay.data?.rows || [])
        .filter(
          (row: Row) =>
            row.kind === "visit" &&
            row.operatingDay === queueDay.data?.day &&
            ["waiting", "in_room"].includes(row.status),
        )
        .map((row: Row) => Number(row.queueOrder) || 0),
    ) + 1;
  const relatedDrafts = () =>
    Object.entries(receptionDrafts.current).filter(
      ([name]) => name === key || name.startsWith(key + ":"),
    );
  const isResolvedDraft = (current: ReceptionDraft) =>
    !Object.keys(current.versions).some((name) =>
      name.startsWith("reviewRequired:"),
    ) &&
    Object.values(current.attempts).every(
      (attempt) =>
        attempt.status === "confirmed" && !isReceptionAttemptRunning(attempt),
    );
  const complete = () => {
    if (
      !ownsStage(
        patientOnly
          ? "patient.create"
          : visit
            ? "patient.update"
            : mode === "booking"
              ? "appointment.book"
              : "visit.arrive",
      )
    )
      return;
    const related = relatedDrafts();
    if (related.every(([, current]) => isResolvedDraft(current)))
      for (const [name, current] of related)
        if (receptionDrafts.current[name] === current)
          delete receptionDrafts.current[name];
    onSaved({ ...draft.context });
  };
  const loadEdit = async () => {
    if (!c.registryRead) {
      setError(
        ar
          ? "يلزم إذن قراءة المرضى لتحرير الهوية الحالية كاملة"
          : "Patient-read access is required to edit the complete current identity",
      );
      return;
    }
    if (!ownsStage("patient.update") || busy || uncertain) return;
    setBusy(true);
    setError("");
    try {
      const current = await api<Row>(
        "/staff/patients/" + encodeURIComponent(draft.context.patientId),
      );
      if (!ownsStage("patient.update")) return;
      const snapshot = Object.fromEntries(
        Object.entries(current).filter(([key]) =>
          [
            "id",
            "version",
            "name",
            "dob",
            "gender",
            "phone",
            "address",
            "guardians",
            "contacts",
            "temporary",
            "identityReason",
          ].includes(key),
        ),
      );
      const stored = draft.sections.patientEdit;
      if (
        stored?.snapshot?.id === current.id &&
        stored.fields &&
        Object.keys(stored.fields).length
      ) {
        setEditing(stored.snapshot);
        if (stored.snapshot.version !== current.version)
          setEditReview(snapshot);
      } else {
        draft.sections.patientEdit = { snapshot, fields: {} };
        draft.versions.patientEdit = current.version;
        setEditing(snapshot);
      }
      setCreating(false);
    } catch (e) {
      if (ownsStage("patient.update")) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const uncertain = Object.entries(draft.attempts).find(
    ([, a]) => a.status === "uncertain" || isReceptionAttemptRunning(a),
  );
  const allowed = patientOnly
    ? c.registryWrite
    : mode === "booking"
      ? c.booking
      : c.queueManage;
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
      "patient.update",
      "appointment.book",
      "visit.arrive",
    ] as ReceptionCommandStage[]
  ).find(
    (stage) =>
      !draft.attempts[stage] &&
      (draft.versions["reviewRequired:" + stage] ||
        (draft.completedStages.includes(stage) &&
          stage !== "patient.update" &&
          (stage !== "patient.create" || !draft.context.patientId))),
  );
  const beginNewPatient = () => {
    if (
      !ownsStage("patient.create") ||
      busy ||
      flow.current ||
      uncertain ||
      !online ||
      registered
    )
      return;
    if (
      recoveryNeeded ||
      Object.keys(draft.versions).some((name) =>
        name.startsWith("reviewRequired:"),
      ) ||
      relatedDrafts().some(
        ([name, current]) => name !== key && !isResolvedDraft(current),
      )
    ) {
      setError(
        ar
          ? "راجع نتيجة الحفظ السابقة قبل بدء مريض جديد"
          : "Review the previous save outcome before starting a new patient",
      );
      return;
    }
    for (const [name, current] of relatedDrafts())
      if (name !== key && receptionDrafts.current[name] === current)
        delete receptionDrafts.current[name];
    draft.context = {};
    draft.completedStages = [];
    draft.versions = {};
    draft.sections = { patient: {} };
    draft.attempts = {};
    resultFiles.current = [];
    setSelected(null);
    setEditing(null);
    setEditReview(null);
    setRecoveryStage(null);
    setRecoveryRows(null);
    setRecoveryHasMore(false);
    setCreating(true);
    setError("");
    setRevision((r) => r + 1);
  };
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
      } else if (stage === "patient.update") {
        if (!ownsStage("patient.update"))
          throw new Error(
            ar
              ? "يلزم إذنا قراءة وتسجيل المرضى للمراجعة"
              : "Patient-read and registration access are required to review this edit",
          );
        rows = [
          await api<Row>(
            "/staff/patients/" + encodeURIComponent(draft.context.patientId),
          ),
        ];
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
      if (patientOnly) complete();
    } else {
      finish(recoveryStage, row);
      if (
        ["visit.arrive", "appointment.book", "appointment.update"].includes(
          recoveryStage,
        )
      )
        complete();
    }
  };
  const finish = (stage: ReceptionCommandStage, result: Row) => {
    if (stage === "patient.update") {
      if (
        draft.attempts[stage]?.status === "confirmed" &&
        !draft.completedStages.includes(stage)
      )
        draft.completedStages.push(stage);
      draft.context = {
        ...draft.context,
        patientName: result.name || draft.context.patientName,
      };
      setSelected(result);
      setEditing(null);
      setEditReview(null);
      setRecoveryStage(null);
      setRecoveryRows(null);
      setRecoveryHasMore(false);
      delete draft.sections.patientEdit;
      draft.versions.patientEdit = result.version;
      changed();
      return;
    }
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
      if (patientOnly) {
        changed();
        complete();
      }
      return;
    }
    const context = {
      ...draft.context,
      ...(stage === "visit.arrive"
        ? { visitId: result.id }
        : {
            appointmentId: result.id,
            ...(result.startAt
              ? { appointmentDay: requestBookingDay(result.startAt) }
              : {}),
          }),
    };
    draft.context = context;
    changed();
    setRevision((r) => r + 1);
  };
  const execute = async (
    stage: ReceptionCommandStage,
    path: string,
    body: Row,
    exact = false,
    method = "POST",
  ) => {
    if (busy || !ownsStage(stage)) return;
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
      ((stage !== "patient.update" && draft.completedStages.includes(stage)) ||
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
      : commandAttempt(draft.attempts[stage], path, method, body);
    draft.attempts[stage] = attempt;
    const canContinue = (expected: typeof attempt) =>
      ownsStage(stage) && draft.attempts[stage] === expected;
    try {
      let result: Row;
      try {
        result = await runReceptionAttempt<Row>(attempt);
      } catch (e) {
        if (
          e instanceof ApiError &&
          e.code === "daily_visit_limit" &&
          (stage === "visit.arrive" || stage === "appointment.book")
        ) {
          if (!canContinue(attempt)) return;
          const confirmed = await window.confirm(
            ar
              ? "تم بلوغ الحد الأقصى. هل تؤكد الحجز مع تجاوز العدد المحدد؟ سيُسجّل التجاوز باسمك."
              : "The daily or visit-type booking limit has been reached. Confirm booking above the configured count? The override will be recorded under your account.",
          );
          if (!canContinue(attempt)) return;
          if (!confirmed) throw e;
          const original = attempt;
          if (!canContinue(original)) return;
          attempt = commandAttempt(undefined, path, method, {
            ...original.body,
            capacityOverride: true,
          });
          if (!canContinue(original)) return;
          draft.attempts[stage] = attempt;
          if (!canContinue(attempt)) return;
          result = await runReceptionAttempt<Row>(attempt);
        } else throw e;
      }
      if (!canContinue(attempt)) return;
      if (
        [
          "patient.create",
          "patient.update",
          "visit.arrive",
          "appointment.book",
          "appointment.update",
        ].includes(stage)
      )
        finish(stage, result);
      else {
        if (!draft.completedStages.includes(stage))
          draft.completedStages.push(stage);
        if (stage === "external.upload" || stage === "result.upload") {
          const uploaded = draft.sections.externalUpload?.completed || [];
          draft.sections.externalUpload = {
            completed: [...uploaded, attempt.body.fingerprint],
          };
        }
        changed();
      }
      if (
        exact &&
        ["visit.arrive", "appointment.book", "appointment.update"].includes(
          stage,
        )
      ) {
        const needsContinuation =
          (mode === "arrival" &&
            (!!fields.queueOrder ||
              fields.notes !== undefined ||
              (!!fields.source &&
                fields.source !== (pinned?.source || "walk-in")) ||
              !!resultFields.order?.id ||
              !!resultFields.name ||
              resultFiles.current.length > 0)) ||
          (!!fields.paymentMode && fields.paymentMode !== "later");
        if (!needsContinuation) complete();
      }
      return result;
    } catch (e) {
      if (draft.attempts[stage] === attempt) setError((e as Error).message);
      if (
        stage === "appointment.update" &&
        e instanceof ApiError &&
        [
          "conflict",
          "idempotency_conflict",
          "appointment_already_attended",
          "appointment_unavailable",
        ].includes(e.code)
      )
        draft.versions["reviewRequired:appointment.update"] = 1;
      if ((stage === "patient.create" || stage === "patient.update") && !exact)
        throw e;
    } finally {
      setBusy(false);
      setRevision((r) => r + 1);
    }
  };
  const reportInvalid = (input: HTMLInputElement | HTMLSelectElement) => {
    invalidField.current = input;
    for (
      let ancestor = input.parentElement;
      ancestor && ancestor.id !== "reception-registration-dialog";
      ancestor = ancestor.parentElement
    ) {
      if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
    }
    const label =
      input.getAttribute("aria-label") ||
      input.labels?.[0]?.querySelector("span")?.textContent ||
      input.name;
    setError(
      ar
        ? `يرجى مراجعة حقل «${label}» وإدخال قيمة صحيحة.`
        : `Please review "${label}" and enter a valid value.`,
    );
    input.scrollIntoView({ block: "center" });
    input.focus({ preventScroll: true });
    input.reportValidity();
  };
  const save = async () => {
    if (flow.current || busy || uncertain || !online || bookingReviewRequired)
      return;
    flow.current = true;
    invalidField.current = null;
    setError("");
    try {
      const invalid = document.querySelector<
        HTMLInputElement | HTMLSelectElement
      >(
        "#reception-registration-dialog input:invalid, #reception-registration-dialog select:invalid",
      );
      if (invalid) {
        reportInvalid(invalid);
        return;
      }
      let arrivalSlot: string | undefined;
      if (
        !patientOnly &&
        !visit &&
        mode === "arrival" &&
        !registered &&
        !pinned &&
        !fields.slotAt
      ) {
        if (!ownsStage("visit.arrive")) return;
        setBusy(true);
        const available = await api<Row[]>(
          `/staff/reception/slots?visitType=${encodeURIComponent(visitType)}&priority=${priority}`,
        );
        if (!ownsStage("visit.arrive")) return;
        arrivalSlot = available[0]?.startAt;
        if (!arrivalSlot) {
          const duration = Number(configuredType?.durationMinutes);
          const fullVisit =
            Number.isFinite(duration) && duration > 0
              ? ar
                ? `مدة الزيارة كاملة (${duration} دقيقة)`
                : `the full visit (${duration} minutes)`
              : ar
                ? "مدة الزيارة كاملة"
                : "the full visit";
          throw new Error(
            ar
              ? `لا يوجد وقت متاح اليوم يستوعب ${fullVisit} قبل إغلاق العيادة دون تداخل مع حجز آخر. اختر حجز موعد آخر.`
              : `No available time remains today for ${fullVisit} before clinic closing without overlapping another booking. Book another appointment.`,
          );
        }
      }
      if (creating) {
        const patientForm = document.getElementById(
          "registration-new-patient-fields",
        ) as HTMLFieldSetElement | null;
        const invalid = patientForm?.querySelector<
          HTMLInputElement | HTMLSelectElement
        >("input:invalid, select:invalid");
        if (invalid) {
          reportInvalid(invalid);
          return;
        }
        const values = draft.sections.patient || {};
        const created = await execute("patient.create", "/staff/patients", {
          name: values.name || "",
          dob: values.dob || "",
          gender: values.gender,
          phone: values.phone || "",
          address: values.address || "",
          temporary: false,
          identityReason: "",
          guardians: [],
          contacts: list(values.contacts).filter(contactHasDetails),
          duplicateReason: values.duplicateReason || "",
        });
        if (
          !created ||
          patientOnly ||
          !ownsStage(mode === "booking" ? "appointment.book" : "visit.arrive")
        )
          return;
      }
      if (patientOnly) {
        if (draft.context.patientId && ownsStage("patient.create")) complete();
        return;
      }
      const stage =
        mode === "booking"
          ? editingBooking
            ? "appointment.update"
            : "appointment.book"
          : "visit.arrive";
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
          ...(editingBooking
            ? {
                version: draft.versions.appointment ?? appointment!.version,
                reason: fields.reason || "",
              }
            : {}),
        });
      else
        Object.assign(body, {
          slotAt: pinned
            ? pinned.startAt || pinned.slotAt
            : fields.slotAt
              ? timestamp(fields.slotAt)
              : arrivalSlot,
          ...(pinned
            ? {
                appointmentId: pinned.id,
                appointmentVersion:
                  draft.versions.appointment ?? pinned.version,
              }
            : {}),
        });
      if (mode === "arrival" && c.intake) {
        Object.assign(body, {
          chiefComplaint: intakeFields.chiefComplaint || "",
          observations: Object.fromEntries(
            ["weight", "height", "temperature"]
              .filter(
                (name) =>
                  intakeFields[name] !== "" && intakeFields[name] !== undefined,
              )
              .map((name) => [
                name,
                {
                  value: Number(intakeFields[name]),
                  unit: { weight: "kg", height: "cm", temperature: "°C" }[name],
                  measuredAt: new Date().toISOString(),
                  ...(name === "height"
                    ? { posture: intakeFields.posture || "standing" }
                    : {}),
                },
              ]),
          ),
        });
      }
      const saved = registered
        ? draft.attempts[stage]?.result
        : await execute(
            stage,
            mode === "booking"
              ? editingBooking
                ? "/staff/appointments/" + encodeURIComponent(appointment!.id)
                : "/staff/appointments"
              : "/staff/visits",
            body,
            false,
            editingBooking ? "PUT" : "POST",
          );
      if (!saved || !ownsStage(stage)) return;
      if (mode === "arrival") {
        let current = saved;
        if (
          (fields.source && fields.source !== (pinned?.source || "walk-in")) ||
          fields.notes !== undefined
        ) {
          const updated = await execute(
            "visit.registration",
            "/staff/visits/" + encodeURIComponent(saved.id) + "/registration",
            {
              version: Number(field(current, "version")),
              visitType,
              priority,
              source: fields.source || pinned?.source || "walk-in",
              notes: fields.notes ?? pinned?.notes ?? "",
              reason: ar
                ? "استكمال بيانات التسجيل عند إثبات الحضور"
                : "Complete registration details at arrival",
            },
          );
          if (!updated || !ownsStage(stage)) return;
          current = updated;
        }
        if (
          fields.queueOrder &&
          Number(fields.queueOrder) !== Number(field(current, "queueOrder"))
        ) {
          const reordered = await execute(
            "visit.queue",
            "/staff/visits/" + encodeURIComponent(saved.id) + "/queue",
            {
              version: Number(field(current, "version")),
              queueOrder: Number(fields.queueOrder),
              reason:
                fields.queueReason ||
                (ar
                  ? "تحديد الدور عند تسجيل الحضور"
                  : "Queue position chosen at arrival"),
            },
          );
          if (!reordered || !ownsStage(stage)) return;
        }
      }
      if (
        mode === "arrival" &&
        c.captureResults &&
        (resultFields.order?.id ||
          resultFields.name ||
          resultFiles.current.length)
      ) {
        let target: Row;
        if (resultFields.source === "doctor" && resultFields.order?.id) {
          const original = resultFields.order;
          const patientId = draft.context.patientId;
          if (field(original, "patientId") !== patientId) {
            let belongs = false,
              more = true,
              offset = 0;
            for (let page = 0; page < 20 && more && !belongs; page++) {
              let limit = 200;
              const scoped = await api<Row[]>(
                "/staff/test-orders?patientId=" +
                  encodeURIComponent(patientId) +
                  "&limit=200&offset=" +
                  offset,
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
              if (
                !ownsStage("result.capture") ||
                draft.context.patientId !== patientId
              )
                return;
              belongs = scoped.some(
                (row) =>
                  row.id === original.id &&
                  field(row, "patientId") === field(original, "patientId") &&
                  field(row, "visitId") === field(original, "visitId"),
              );
              offset += limit;
            }
            if (!belongs)
              throw new Error(
                ar
                  ? "طلب الفحص لا يخص المريض المحدد؛ اختر طلبًا من ملفه الحالي"
                  : "The test order does not belong to the selected patient; choose an order from their current file",
              );
          }
          const capturePath =
            "/staff/test-orders/" + encodeURIComponent(original.id) + "/result";
          const previousCapture = draft.attempts["result.capture"];
          const confirmedCapture =
            previousCapture?.status === "confirmed" &&
            previousCapture.path === capturePath &&
            previousCapture.method === "POST" &&
            previousCapture.body.version === original.version &&
            parse(previousCapture.body.result)?.text === resultFields.text
              ? previousCapture
              : undefined;
          const order = await api<Row>(
            "/staff/test-orders/" + encodeURIComponent(original.id),
          );
          if (
            !ownsStage("result.capture") ||
            draft.context.patientId !== patientId
          )
            return;
          if (
            order.id !== original.id ||
            field(order, "patientId") !== field(original, "patientId") ||
            field(order, "visitId") !== field(original, "visitId") ||
            (order.version !== original.version && !confirmedCapture)
          )
            throw new Error(
              ar
                ? "تغير طلب الفحص؛ راجع الطلب الحالي قبل حفظ النتيجة"
                : "The test order changed; review the current order before saving its result",
            );
          target = {
            patientId: field(order, "patientId"),
            visitId: field(order, "visitId"),
            testOrderId: order.id,
          };
          if (String(resultFields.text || "").trim()) {
            const result = confirmedCapture
              ? confirmedCapture.result
              : await execute("result.capture", capturePath, {
                  version: order.version,
                  result: { text: resultFields.text },
                  reason: resultFields.reason || undefined,
                });
            if (!result || !ownsStage("result.capture")) return;
          }
        } else {
          if (!String(resultFields.name || "").trim())
            throw new Error(
              ar
                ? "أدخل اسم الفحص لإرفاق نتيجته"
                : "Enter the test name to attach its result",
            );
          const result =
            draft.attempts["result.capture"]?.status === "confirmed"
              ? draft.attempts["result.capture"].result
              : await execute("result.capture", "/staff/external-results", {
                  patientId: draft.context.patientId,
                  visitId: saved.id,
                  name: resultFields.name,
                  category: resultFields.category || "laboratory",
                  source: "patient",
                  result: { text: resultFields.text || "" },
                });
          if (!result || !ownsStage("result.capture")) return;
          target = {
            patientId: draft.context.patientId,
            visitId: saved.id,
            externalResultId: result.id,
          };
        }
        for (const file of resultFiles.current) {
          const bytes = await file.arrayBuffer();
          const digest = Array.from(
            new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
          )
            .map((n) => n.toString(16).padStart(2, "0"))
            .join("");
          const fingerprint = JSON.stringify([
            file.name,
            file.type,
            file.size,
            file.lastModified,
            digest,
          ]);
          const uploadStage = target.externalResultId
            ? "external.upload"
            : "result.upload";
          if (!ownsStage(uploadStage)) return;
          if (draft.sections.externalUpload?.completed?.includes(fingerprint))
            continue;
          const uploaded = await execute(uploadStage, "/staff/attachments", {
            ...target,
            uploadFile: file,
            fileName: file.name,
            fileType: file.type,
            fingerprint,
            ...(target.testOrderId
              ? {
                  reason:
                    resultFields.reason ||
                    (ar
                      ? "مستند النتيجة عند التسجيل"
                      : "Result document received at registration"),
                }
              : {}),
          });
          if (!uploaded || !ownsStage(uploadStage)) return;
        }
      }
      if (fields.paymentMode && fields.paymentMode !== "later") {
        setRevision((r) => r + 1);
        return;
      }
      complete();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      flow.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  useEffect(() => {
    const created = draft.attempts["patient.create"];
    if (
      patientOnly &&
      ownsStage("patient.create") &&
      created?.status === "confirmed" &&
      created.result
    )
      finish("patient.create", created.result);
  }, [patientOnly, draft, actor?.id, c.registryWrite, receptionAccessPending]);
  if (owner !== actor?.id || receptionDrafts.current[key] !== draft)
    return null;
  const hasSaveFooter = !visit && allowed && !editing;
  const errorFeedback = error && (
    <p
      ref={feedback}
      className="registration-feedback"
      role="alert"
      tabIndex={-1}
    >
      {error}
    </p>
  );
  return (
    <Modal
      id="reception-registration-dialog"
      title={
        patientOnly
          ? ar
            ? "تسجيل مريض"
            : "Register patient"
          : creating
            ? ar
              ? "حجز وتسجيل"
              : "Booking and registration"
            : editingBooking
              ? ar
                ? "مراجعة الحجز وتعديله"
                : "Review and edit booking"
              : pinned
                ? ar
                  ? "إثبات الحضور ومراجعة الحجز"
                  : "Confirm arrival and review booking"
                : visit
                  ? ar
                    ? "هوية المريض والتسجيل"
                    : "Patient identity and registration"
                  : ar
                    ? "تسجيل/حجز زيارة"
                    : "Register / book visit"
      }
      closeLabel={t("close")}
      onClose={onClose}
      subtitle={
        patientOnly
          ? ar
            ? "حفظ بيانات المريض وجهات الاتصال"
            : "Save patient and contact details"
          : ar
            ? "مراجعة المريض والحجز والتجهيز في نافذة واحدة"
            : "Review the patient, booking and preparation in one window"
      }
    >
      {!hasSaveFooter && errorFeedback}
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
              onNew={beginNewPatient}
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
        className="registration-content-fields"
        disabled={busy || !!uncertain || receptionAccessPending || !online}
      >
        {!patientOnly &&
          !visit &&
          !pinned &&
          !creating &&
          !editing &&
          !draft.context.patientId &&
          !registered && (
            <PatientSearch value="" onSelect={choose} onNew={beginNewPatient} />
          )}
        {creating && c.registryWrite && (
          <fieldset
            id="registration-new-patient-fields"
            className="registration-new-fields"
          >
            <legend>
              <UserRoundPlus size={17} aria-hidden="true" />
              {ar ? "بيانات المريض الجديد" : "New patient details"}
            </legend>
            <div className="reception-dialog-fields">
              <label className="field">
                <span>{t("name")}</span>
                <input
                  name="name"
                  aria-label={t("name")}
                  required
                  value={patientFields.name || ""}
                  onChange={(e) => patientEdited({ name: e.target.value })}
                />
              </label>
              <label className="field">
                <span>{t("dob")}</span>
                <input
                  name="dob"
                  aria-label={t("dob")}
                  type="date"
                  required
                  max={day()}
                  value={patientFields.dob || ""}
                  onChange={(e) => patientEdited({ dob: e.target.value })}
                />
              </label>
              <label className="field">
                <span>{t("phone")}</span>
                <input
                  name="phone"
                  aria-label={t("phone")}
                  type="tel"
                  required
                  value={patientFields.phone || ""}
                  onChange={(e) => patientEdited({ phone: e.target.value })}
                />
              </label>
              <label className="field">
                <span>{t("address")}</span>
                <input
                  name="address"
                  aria-label={t("address")}
                  value={patientFields.address || ""}
                  onChange={(e) => patientEdited({ address: e.target.value })}
                />
              </label>
              <label className="field">
                <span>{t("gender")}</span>
                <select
                  name="gender"
                  aria-label={t("gender")}
                  required
                  value={
                    ["male", "female"].includes(patientFields.gender)
                      ? patientFields.gender
                      : ""
                  }
                  onChange={(e) => patientEdited({ gender: e.target.value })}
                >
                  <option value="" disabled>
                    {ar ? "اختر النوع" : "Select gender"}
                  </option>
                  {["male", "female"].map((value) => (
                    <option key={value} value={value}>
                      {t(value)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {matches.rows.length > 0 && (
              <div className="registration-duplicates" role="status">
                <strong>
                  {ar
                    ? "سجلات مشابهة — راجع الهوية؛ قد يشترك الإخوة في الهاتف"
                    : "Similar records — review identities; siblings may share a phone"}
                </strong>
                {matches.rows.map((row) => (
                  <button
                    type="button"
                    key={row.id}
                    onClick={() => choose(row)}
                  >
                    <PatientIdentity patient={row} />
                  </button>
                ))}
                <label className="field">
                  <span>
                    {ar
                      ? "سبب التسجيل إذا ظهرت بيانات مكررة"
                      : "Registration reason if duplicates are detected"}
                  </span>
                  <input
                    name="duplicateReason"
                    aria-label={
                      ar
                        ? "سبب التسجيل إذا ظهرت بيانات مكررة"
                        : "Registration reason if duplicates are detected"
                    }
                    value={patientFields.duplicateReason || ""}
                    onChange={(e) =>
                      patientEdited({ duplicateReason: e.target.value })
                    }
                  />
                </label>
              </div>
            )}
            <details
              className="registration-contact-details"
              onToggle={(event) => {
                if (
                  event.currentTarget.open &&
                  patientFields.contacts === undefined &&
                  ownsStage("patient.create") &&
                  !busy &&
                  !flow.current &&
                  !uncertain &&
                  !recoveryNeeded &&
                  !Object.keys(draft.versions).some((name) =>
                    name.startsWith("reviewRequired:"),
                  ) &&
                  online
                )
                  patientEdited({
                    contacts: [
                      { name: "", phone: "", relationship: "", address: "" },
                    ],
                  });
              }}
            >
              <summary>
                {ar ? "جهات الاتصال والأسرة" : "Contact persons and family"}
              </summary>
              {list(patientFields.contacts).map((contact, index) => (
                <div className="reception-dialog-fields" key={index}>
                  {["name", "phone", "relationship", "address"].map((name) => (
                    <label className="field" key={name}>
                      <span>{t(name)}</span>
                      <input
                        required={
                          (name === "name" || name === "relationship") &&
                          contactHasDetails(contact)
                        }
                        aria-label={`${t(name)} ${index + 1}`}
                        type={name === "phone" ? "tel" : "text"}
                        value={contact[name] || ""}
                        onChange={(e) =>
                          patientEdited({
                            contacts: list(patientFields.contacts).map(
                              (item, i) =>
                                i === index
                                  ? { ...item, [name]: e.target.value }
                                  : item,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      patientEdited({
                        contacts: list(patientFields.contacts).filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                  >
                    {ar ? "حذف" : "Remove"}
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  patientEdited({
                    contacts: [
                      ...list(patientFields.contacts),
                      { name: "", phone: "", relationship: "", address: "" },
                    ],
                  })
                }
              >
                {ar ? "إضافة جهة اتصال" : "Add contact person"}
              </button>
            </details>
          </fieldset>
        )}
        {draft.context.patientId && (
          <section
            className="reception-registration-identity"
            aria-label={
              ar ? "بيانات المريض المختار" : "Selected patient details"
            }
          >
            <div className="registration-patient-heading">
              <div className="registration-patient-title">
                <span className="registration-patient-icon">
                  <UserRound size={20} aria-hidden="true" />
                </span>
                <div>
                  <span className="registration-patient-caption">
                    {ar ? "بيانات المريض" : "Patient details"}
                  </span>
                  <h3>{draft.context.patientName}</h3>
                </div>
              </div>
              {c.registryWrite &&
                (editing ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(null);
                      setEditReview(null);
                      delete draft.sections.patientEdit;
                      delete draft.versions.patientEdit;
                      setError("");
                    }}
                  >
                    {ar ? "إلغاء التعديل" : "Cancel edit"}
                  </button>
                ) : (
                  <button type="button" onClick={() => void loadEdit()}>
                    <Pencil size={14} aria-hidden="true" />
                    {ar ? "تعديل بيانات المريض" : "Edit patient details"}
                  </button>
                ))}
            </div>
            {identity && c.registryRead && !editing && (
              <dl className="registration-patient-details">
                <div>
                  <dt>{ar ? "العمر" : "Age"}</dt>
                  <dd>{receptionAge(identity.dob, day(), lang)}</dd>
                </div>
                <div>
                  <dt>{t("dob")}</dt>
                  <dd>
                    <bdi dir="ltr">{identity.dob || "—"}</bdi>
                  </dd>
                </div>
                <div>
                  <dt>{t("gender")}</dt>
                  <dd>
                    {["male", "female"].includes(identity.gender)
                      ? t(identity.gender)
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{t("phone")}</dt>
                  <dd>
                    <bdi dir="ltr">{identity.phone || "—"}</bdi>
                  </dd>
                </div>
                <div className="registration-patient-record">
                  <dt>{ar ? "رقم المريض" : "Patient number"}</dt>
                  <dd>
                    <bdi dir="ltr">
                      {identity.canonicalId ||
                        identity.canonical_id ||
                        identity.id}
                    </bdi>
                  </dd>
                </div>
                <div className="registration-patient-address">
                  <dt>{t("address")}</dt>
                  <dd>{identity.address || "—"}</dd>
                </div>
              </dl>
            )}
            {!registered &&
              draft.completedStages.includes("patient.create") && (
                <p role="status" className="registration-patient-status">
                  {ar
                    ? mode === "booking"
                      ? "تم حفظ المريض. الحجز لم يُسجَّل بعد؛ أكمل تسجيله من الزر بالأسفل."
                      : "تم حفظ المريض. الزيارة لم تُسجَّل بعد؛ أكمل تسجيلها من الزر بالأسفل."
                    : mode === "booking"
                      ? "Patient saved. The booking has not been registered yet; complete registration below."
                      : "Patient saved. The visit has not been registered yet; complete registration below."}
                </p>
              )}
            {c.registryWrite && !c.registryRead && (
              <p className="reception-dialog-note">
                {ar
                  ? "يلزم إذن قراءة المرضى لتحرير الهوية الحالية كاملة"
                  : "Patient-read access is required to edit the complete current identity"}
              </p>
            )}
            {(editing || editReview) && (
              <div className="registration-patient-edit">
                {editing && c.registryWrite && c.registryRead && (
                  <PatientDemographics
                    hideIdentityStatus
                    submitLabel={ar ? "حفظ التعديلات" : "Save changes"}
                    key={editing.id + "|" + editing.version}
                    patient={editing}
                    draft={draft.sections.patientEdit?.fields}
                    onDraft={(fields) => {
                      if (ownsStage("patient.update"))
                        draft.sections.patientEdit = {
                          snapshot: editing,
                          fields,
                        };
                    }}
                    onSubmit={(values) =>
                      execute(
                        "patient.update",
                        "/staff/patients/" +
                          encodeURIComponent(draft.context.patientId),
                        {
                          ...values,
                          temporary: values.temporary === "true",
                          version: editing.version,
                        },
                        false,
                        "PUT",
                      )
                    }
                  />
                )}
                {editReview && c.registryRead && c.registryWrite && (
                  <section>
                    <p className="registration-selected-name">
                      {ar
                        ? "تغيرت الهوية. راجع النسخة الحالية قبل حفظ إدخالك"
                        : "Identity changed. Review the current version before saving your input"}
                    </p>
                    <PatientIdentity patient={editReview} />
                    <p>
                      {t("gender")}: {t(editReview.gender)} · {t("dob")}:{" "}
                      {editReview.dob}
                    </p>
                    {list(parse(editReview.contacts)).map((contact, index) => (
                      <p key={"contact-" + index}>
                        {contact.name} · <bdi dir="ltr">{contact.phone}</bdi> ·{" "}
                        {contact.relationship}
                        {contact.address && <> · {contact.address}</>}
                      </p>
                    ))}
                    {list(parse(editReview.guardians)).map(
                      (guardian, index) => (
                        <p key={"guardian-" + index}>
                          {guardian.name} ·{" "}
                          <bdi dir="ltr">{guardian.phone}</bdi> ·{" "}
                          {guardian.relationship}
                        </p>
                      ),
                    )}
                    <button
                      onClick={() => {
                        draft.sections.patientEdit = {
                          snapshot: editReview,
                          fields: draft.sections.patientEdit?.fields || {},
                        };
                        draft.versions.patientEdit = editReview.version;
                        setEditing(editReview);
                        setEditReview(null);
                      }}
                    >
                      {ar
                        ? "راجعت الهوية الحالية — الاحتفاظ بإدخالي"
                        : "Use reviewed identity version — keep my input"}
                    </button>
                  </section>
                )}
              </div>
            )}
          </section>
        )}
        {!patientOnly && !visit && (
          <div className="row-actions registration-mode-choice">
            {c.queueManage && (
              <button
                type="button"
                disabled={!!uncertain || busy || !!pinned || registered}
                aria-pressed={mode === "arrival"}
                onClick={() => setMode("arrival")}
              >
                {ar ? "زيارة اليوم" : "Today visit"}
              </button>
            )}
            {c.booking && (
              <button
                type="button"
                disabled={
                  !!uncertain ||
                  busy ||
                  (!!pinned && !editingBooking) ||
                  registered
                }
                aria-pressed={mode === "booking"}
                onClick={() => setMode("booking")}
              >
                {ar ? "حجز موعد" : "Book appointment"}
              </button>
            )}
          </div>
        )}
        {!patientOnly && !visit && allowed && !editing && !registered && (
          <div className="form-grid registration-visit-fields">
            <label>
              {t("visitType")}
              <select
                aria-label={t("visitType")}
                value={visitType}
                disabled={!!pinned && !editingBooking}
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
                disabled={!!pinned && !editingBooking}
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
                <label className="field">
                  <span>{ar ? "الميعاد" : "Appointment time"}</span>
                  <select
                    aria-label={ar ? "الميعاد" : "Appointment time"}
                    value={fields.startAt || ""}
                    onChange={(e) => edited({ startAt: e.target.value })}
                  >
                    <option value="">
                      {ar ? "اختر ميعادًا متاحًا" : "Choose an available time"}
                    </option>
                    {editingBooking &&
                      bookingDay ===
                        requestBookingDay(
                          appointment!.startAt || appointment!.slotAt,
                        ) &&
                      !(slots.data || []).some(
                        (slot) =>
                          slot.startAt ===
                          (appointment!.startAt || appointment!.slotAt),
                      ) && (
                        <option
                          value={appointment!.startAt || appointment!.slotAt}
                        >
                          {date(
                            appointment!.startAt || appointment!.slotAt,
                            lang,
                          )}
                        </option>
                      )}
                    {(slots.data || []).map((slot) => (
                      <option key={slot.startAt} value={slot.startAt}>
                        {date(slot.startAt, lang)}
                      </option>
                    ))}
                  </select>
                </label>
                {slots.error && <p role="alert">{slots.error}</p>}
              </>
            ) : pinned ? (
              <div>
                <p>{date(pinned.startAt || pinned.slotAt, lang)}</p>
                <p>{pinned.notes}</p>
              </div>
            ) : null}
            <label className="field">
              <span>
                {ar ? "مصدر التسجيل / الحجز" : "Registration / booking source"}
              </span>
              <select
                aria-label={
                  ar ? "مصدر التسجيل / الحجز" : "Registration / booking source"
                }
                value={
                  fields.source ||
                  pinned?.source ||
                  (mode === "booking" ? "staff" : "walk-in")
                }
                onChange={(e) => edited({ source: e.target.value })}
              >
                {[
                  "walk-in",
                  "phone",
                  "guardian",
                  "staff",
                  "doctor-followup",
                ].map((value) => (
                  <option key={value} value={value}>
                    {value === "doctor-followup"
                      ? ar
                        ? "إعادة الطبيب"
                        : "Doctor follow-up"
                      : receptionLabel(value, lang)}
                  </option>
                ))}
              </select>
            </label>
            {mode === "arrival" && (
              <label className="field">
                <span>{ar ? "الدور" : "Queue position"}</span>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  aria-label={ar ? "الدور" : "Queue position"}
                  value={fields.queueOrder ?? nextQueue}
                  onChange={(e) => edited({ queueOrder: e.target.value })}
                />
                <small>
                  {ar
                    ? "يؤكد الخادم الدور عند الحفظ"
                    : "The server confirms queue order on save"}
                </small>
              </label>
            )}
            <label className="field wide">
              <span>{ar ? "ملاحظات" : "Organizational notes"}</span>
              <input
                aria-label={ar ? "ملاحظات" : "Organizational notes"}
                placeholder={
                  ar ? "ملاحظات تنظيمية للزيارة" : "Organizational visit notes"
                }
                value={fields.notes ?? pinned?.notes ?? ""}
                onChange={(e) => edited({ notes: e.target.value })}
              />
            </label>
            {editingBooking && (
              <label className="field wide">
                <span>{ar ? "سبب تعديل الحجز" : "Booking change reason"}</span>
                <input
                  required
                  aria-label={ar ? "سبب تعديل الحجز" : "Booking change reason"}
                  value={fields.reason || ""}
                  onChange={(e) => edited({ reason: e.target.value })}
                />
              </label>
            )}
            <div className="registration-price wide">
              <div>
                <small>{ar ? "رسوم الكشف" : "Visit fee"}</small>
                <strong>
                  {pinned &&
                  pinned.priceMinor == null &&
                  pinned.price_minor == null
                    ? ar
                      ? "الرسوم المثبتة في الموعد"
                      : "Fee recorded in the appointment"
                    : money(
                        pinned
                          ? (pinned.priceMinor ?? pinned.price_minor)
                          : effectivePrice,
                        lang,
                      )}
                </strong>
              </div>
              <VisitPaymentChoice
                disabled={!c.recordPayment}
                mode={fields.paymentMode || "later"}
                transferType={
                  fields.transferType === "wallet" ? "wallet" : "instapay"
                }
                onModeChange={(paymentMode) => edited({ paymentMode })}
                onTransferTypeChange={(transferType) =>
                  edited({ transferType })
                }
              />
            </div>
          </div>
        )}
        {!patientOnly && !visit && mode === "arrival" && !registered && (
          <details className="registration-intake-details">
            <summary>
              {ar
                ? "الشكوى والبيانات قبل الكشف"
                : "Complaint and pre-visit details"}
              <span className="reception-dialog-pill pending">
                {ar ? "يمكن استكمالها لاحقًا" : "Can be completed later"}
              </span>
            </summary>
            {c.intake ? (
              <div className="reception-dialog-fields">
                <label className="field wide">
                  <span>{ar ? "الشكوى الرئيسية" : "Chief complaint"}</span>
                  <input
                    aria-label={ar ? "الشكوى الرئيسية" : "Chief complaint"}
                    placeholder={
                      ar
                        ? "الشكوى كما أفاد بها ولي الأمر"
                        : "Complaint as reported by the guardian"
                    }
                    value={intakeFields.chiefComplaint || ""}
                    onChange={(e) =>
                      intakeEdited({ chiefComplaint: e.target.value })
                    }
                  />
                </label>
                {[
                  {
                    key: "weight",
                    ar: "الوزن",
                    en: "Weight",
                    unit: "kg",
                    min: 0.01,
                    max: 300,
                  },
                  {
                    key: "height",
                    ar: "الطول",
                    en: "Height",
                    unit: "cm",
                    min: 0.01,
                    max: 250,
                  },
                  {
                    key: "temperature",
                    ar: "درجة الحرارة",
                    en: "Temperature",
                    unit: "°C",
                    min: 25,
                    max: 45,
                  },
                ].map((measurement) => (
                  <label className="field" key={measurement.key}>
                    <span>
                      {ar ? measurement.ar : measurement.en} ·{" "}
                      {measurement.unit}
                    </span>
                    <input
                      aria-label={ar ? measurement.ar : measurement.en}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={measurement.min}
                      max={measurement.max}
                      placeholder={measurement.unit}
                      value={intakeFields[measurement.key] || ""}
                      onChange={(e) =>
                        intakeEdited({ [measurement.key]: e.target.value })
                      }
                    />
                  </label>
                ))}
                <label className="field">
                  <span>{ar ? "وضع قياس الطول" : "Height posture"}</span>
                  <select
                    aria-label={ar ? "وضع قياس الطول" : "Height posture"}
                    value={intakeFields.posture || "standing"}
                    onChange={(e) => intakeEdited({ posture: e.target.value })}
                  >
                    <option value="standing">{ar ? "واقف" : "Standing"}</option>
                    <option value="recumbent">
                      {ar ? "مستلقي" : "Recumbent"}
                    </option>
                  </select>
                </label>
              </div>
            ) : (
              <p className="muted">
                {ar
                  ? "استكمال الشكوى والقياسات بواسطة حساب مخوّل بالتجهيز"
                  : "An authorized intake colleague can complete complaint and measurements"}
              </p>
            )}
          </details>
        )}
        {!patientOnly && !visit && mode === "arrival" && c.captureResults && (
          <RegistrationResultsFields
            patientId={draft.context.patientId}
            fields={resultFields}
            onChange={resultEdited}
            onFiles={(files) => {
              resultFiles.current = files;
            }}
            locked={draft.attempts["result.capture"]?.status === "confirmed"}
          />
        )}
        {!patientOnly &&
          !visit &&
          allowed &&
          !editing &&
          !registered &&
          mode === "arrival" &&
          !pinned && (
            <details className="registration-arrival-time wide">
              <summary>
                {ar ? "تحديد وقت التسجيل" : "Choose registration time"}
              </summary>
              <label className="field">
                <span>{t("time")}</span>
                <input
                  type="datetime-local"
                  aria-label={t("time")}
                  value={fields.slotAt || ""}
                  onChange={(e) => edited({ slotAt: e.target.value })}
                />
                <small>
                  {ar
                    ? "يُختار أول وقت متاح اليوم ضمن مواعيد العيادة عند تركه فارغًا"
                    : "Uses today's first available clinic time when left blank"}
                </small>
              </label>
            </details>
          )}
      </fieldset>
      {registered && (
        <p className="registration-saved-state" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          {mode === "booking"
            ? ar
              ? "تم حفظ الموعد"
              : "Appointment saved"
            : ar
              ? "تم تسجيل الحضور؛ يمكن استكمال التجهيز والتحصيل هنا"
              : "Arrival saved; complete preparation and payment here"}
        </p>
      )}
      {registered && mode === "arrival" && (c.intake || c.clinicalRead) && (
        <details className="registration-intake-details">
          <summary>
            {ar
              ? "الشكوى والبيانات قبل الكشف"
              : "Complaint and pre-visit details"}
          </summary>
          <VisitIntake visitId={draft.context.visitId} draftKey={key} />
        </details>
      )}
      {registered &&
        mode === "arrival" &&
        (c.captureResults || c.clinicalRead) && (
          <details className="registration-results-details">
            <summary>
              {ar
                ? "النتائج والمرفقات المحفوظة"
                : "Saved results and attachments"}
            </summary>
            <VisitResults
              patientId={draft.context.patientId}
              visitId={draft.context.visitId}
              draftKey={key}
            />
          </details>
        )}
      {registered &&
        c.recordPayment &&
        fields.paymentMode &&
        fields.paymentMode !== "later" && (
          <VisitPayments
            patientId={draft.context.patientId}
            visitId={mode === "arrival" ? draft.context.visitId : undefined}
            appointmentId={
              mode === "booking" ? draft.context.appointmentId : undefined
            }
            clinic={clinic}
            draftKey={key}
            preferredMethod={fields.paymentMode}
            preferredTransferType={
              fields.transferType === "wallet" ? "wallet" : "instapay"
            }
            feeMinor={effectivePrice}
          />
        )}
      {!patientOnly && !visit && (
        <p className="reception-dialog-note">
          {mode === "booking"
            ? ar
              ? "الحجز لا يثبت الحضور. يبدأ الدور عند حضور المريض في يوم الموعد."
              : "Booking does not record arrival. Queue order starts when the patient attends."
            : ar
              ? "الرسوم والبيانات المطلوبة تُستكمل قبل الدخول لغرفة الكشف. النتائج اختيارية."
              : "Complete required intake and fees before room entry. Results are optional."}
        </p>
      )}
      {hasSaveFooter && (
        <div className="reception-dialog-footer">
          {errorFeedback}
          <small>
            {busy
              ? ar
                ? "جارٍ حفظ البيانات…"
                : "Saving…"
              : ar
                ? "تُحفظ المسودة حتى اكتمال الخطوات"
                : "Your draft is retained until the steps are complete"}
          </small>
          {registered && !error && !uncertain && (
            <button
              type="button"
              onClick={complete}
              disabled={busy || receptionAccessPending || !online}
            >
              {ar ? "تم" : "Done"}
            </button>
          )}
          {canStartAnother && (
            <button
              type="button"
              disabled={busy || !!uncertain || receptionAccessPending}
              onClick={startAnother}
            >
              {ar
                ? "تسجيل زيارة / حجز آخر"
                : "Register another visit / booking"}
            </button>
          )}
          <button
            className="primary registration-save"
            type="button"
            disabled={
              busy ||
              !!uncertain ||
              receptionAccessPending ||
              !online ||
              bookingReviewRequired ||
              (!creating && !draft.context.patientId) ||
              (!patientOnly && !visitType) ||
              (!patientOnly &&
                mode === "booking" &&
                (!fields.startAt ||
                  (editingBooking && !String(fields.reason || "").trim())))
            }
            onClick={() => void save()}
          >
            <ClipboardPlus size={17} aria-hidden="true" />
            {patientOnly
              ? ar
                ? "حفظ المريض"
                : "Save patient"
              : registered
                ? ar
                  ? "استكمال التسجيل"
                  : "Continue registration"
                : mode === "booking"
                  ? editingBooking
                    ? ar
                      ? "حفظ تعديل الحجز"
                      : "Save booking changes"
                    : ar
                      ? "تأكيد الحجز"
                      : "Confirm booking"
                  : pinned
                    ? ar
                      ? "إثبات الحضور وتحديد الدور"
                      : "Confirm arrival and queue"
                    : ar
                      ? "تسجيل في الانتظار"
                      : "Register in waiting"}
          </button>
        </div>
      )}
      {pinned &&
        error &&
        !uncertain &&
        (c.queueManage || (editingBooking && c.booking)) && (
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
      {review && (c.queueManage || (editingBooking && c.booking)) && (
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
              draft.sections[editingBooking ? "booking" : "arrival"] = {
                ...(editingBooking ? fields : {}),
                appointment: structuredClone(review),
                visitType: editingBooking
                  ? fields.visitType || review.visitType
                  : review.visitType,
                priority: editingBooking
                  ? fields.priority || review.priority
                  : review.priority,
                slotAt: review.startAt,
                ...(editingBooking
                  ? {
                      day: fields.day || requestBookingDay(review.startAt),
                      startAt: fields.startAt || review.startAt,
                    }
                  : {}),
              };
              draft.versions.appointment = review.version;
              delete draft.versions["reviewRequired:appointment.update"];
              delete draft.attempts["appointment.update"];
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
