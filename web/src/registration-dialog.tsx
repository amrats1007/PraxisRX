import { useEffect, useRef, useState } from "react";
import { westernDigits } from "./i18n";
import {
  CalendarDays,
  CalendarClock,
  CheckCircle2,
  ClipboardPlus,
  Eraser,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
  UsersRound,
} from "lucide-react";
import { BookingRequestDialog } from "./booking-request-dialog";
import { FollowupBookingDialog } from "./followup-booking-dialog";
import type { BookingRequest } from "./reception-model";
import { api, ApiError, field, list, parse, type Row } from "./api";
import { useApp, useResource, day, date, money, timestamp } from "./ui";
import Modal from "./modal";
import { PatientSearch, PatientIdentity } from "./patient-search";
import { PatientDemographics } from "./patient-demographics";
import {
  PatientBirthFields,
  patientBirthPayload,
  patientBirthDate,
} from "./patient-birth";
import { VisitIntake } from "./visit-intake";
import { VisitPaymentChoice } from "./visit-payment-choice";
import "./reception-dialogs.css";
import "./registration-design.css";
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
  receptionPatientReference,
  receptionAppointmentDay,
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
  const [resetRevision, setResetRevision] = useState(0);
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
    <RegularRegistrationDialog
      {...props}
      key={resetRevision}
      onClear={() => setResetRevision((current) => current + 1)}
    />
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
  onClear,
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
  onClear: () => void;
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
          ? {
              patientId: patient.id,
              patientNumber: patient.patientNumber,
              patientName: patient.name,
            }
          : {}),
        ...(appointment
          ? {
              patientId: appointment.patientId,
              patientNumber: appointment.patientNumber,
              patientName: appointment.patientName,
              appointmentId: appointment.id,
              appointmentDay: receptionAppointmentDay(appointment),
            }
          : {}),
        ...(visit
          ? {
              patientId: visit.patientId,
              patientNumber: visit.patientNumber,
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
  const [mode, setMode] = useState<"arrival" | "booking">(() => {
      const stages = [
        "visit.arrive",
        "appointment.book",
        "appointment.update",
      ] as const;
      const saved = stages.filter((stage) => draft.attempts[stage]);
      const resume =
        stages.find((stage) => {
          const attempt = draft.attempts[stage];
          return (
            attempt &&
            (attempt.status === "uncertain" ||
              isReceptionAttemptRunning(attempt))
          );
        }) ||
        stages.find((stage) => draft.versions["reviewRequired:" + stage]) ||
        stages.find((stage) => draft.attempts[stage]?.status === "confirmed") ||
        (saved.length === 1 ? saved[0] : undefined);
      return resume
        ? resume === "visit.arrive"
          ? "arrival"
          : "booking"
        : initialMode;
    }),
    [selected, setSelected] = useState<Row | null>(() =>
      patient && patient.id === draft.context.patientId ? patient : null,
    ),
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
  const patientContacts =
    patientFields.contacts === undefined
      ? [{ name: "", phone: "", relationship: "", address: "" }]
      : list(patientFields.contacts);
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
        day: receptionAppointmentDay(appointment),
        bookingOrder: appointment.bookingOrder,
        source: appointment.source || "staff",
        notes: appointment.notes || "",
        paymentMode: appointment.paymentMode || "later",
        transferType: appointment.transferType,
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
        paymentMode: appointment.paymentMode || "later",
        transferType: appointment.transferType,
      };
      draft.versions.appointment = appointment.version;
      setRevision((r) => r + 1);
    }
  }, []);
  const patientRecord = useResource<Row>(
    (!selected || receptionPatientReference(selected) === "—") &&
      draft.context.patientId &&
      c.registryRead &&
      !receptionAccessPending
      ? "/staff/patients/" + encodeURIComponent(draft.context.patientId)
      : null,
  );
  const identity =
    patientRecord.data?.id === draft.context.patientId
      ? { ...selected, ...patientRecord.data }
      : selected;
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
    priority = fields.priority || "normal";
  const bookingPosition = useResource<Row>(
    !patientOnly &&
      c.booking &&
      !receptionAccessPending &&
      mode === "booking" &&
      !visit &&
      fields.day !== ""
      ? "/staff/reception/booking-position" +
          (fields.day ? "?day=" + encodeURIComponent(fields.day) : "")
      : null,
  );
  const bookingDay = fields.day ?? bookingPosition.data?.day ?? day();
  useEffect(() => {
    if (
      mode === "booking" &&
      fields.day === undefined &&
      bookingPosition.data?.day
    )
      edited({ day: bookingPosition.data.day });
  }, [mode, fields.day, bookingPosition.data?.day]);
  const bookingPositionCurrent =
    bookingPosition.data?.day === bookingDay &&
    Number.isInteger(bookingPosition.data?.nextBookingOrder) &&
    Number(bookingPosition.data?.nextBookingOrder) > 0;
  const suggestedBookingOrder = bookingPositionCurrent
    ? bookingPosition.data!.nextBookingOrder
    : "";
  const bookingDescription = (row: Row) =>
    row.bookingDay
      ? `${row.bookingDay} · ${ar ? "الدور" : "Booking position"} ${row.bookingOrder}`
      : date(row.startAt || row.slotAt, lang);
  const queueDay = useResource<Row>(
    !patientOnly &&
      c.queueManage &&
      !receptionAccessPending &&
      mode === "arrival" &&
      !visit
      ? "/staff/reception/day"
      : null,
  );
  const configuredType = types.find((type) => type.id === visitType);
  const configuredPrice =
    priority === "urgent"
      ? (configuredType?.urgentPriceMinor ?? configuredType?.priceMinor ?? 0)
      : (configuredType?.priceMinor ?? 0);
  const effectivePrice = configuredPrice;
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
  const bookingReviewRequired =
    !!draft.versions["reviewRequired:appointment.update"];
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
    ) &&
    relatedDrafts().every(([, current]) => isResolvedDraft(current));
  const startAnother = () => {
    if (
      !canStartAnother ||
      busy ||
      flow.current ||
      receptionAccessPending ||
      actor?.id !== owner ||
      !relatedDrafts().every(([, current]) => isResolvedDraft(current))
    )
      return;
    for (const [name, current] of relatedDrafts())
      if (name !== key && receptionDrafts.current[name] === current)
        delete receptionDrafts.current[name];
    draft.context = {};
    draft.completedStages = [];
    draft.versions = {};
    draft.sections = {};
    draft.attempts = {};
    resultFiles.current = [];
    const resultFileInput = document.querySelector<HTMLInputElement>(
      '#reception-registration-dialog .registration-results-details input[type="file"]',
    );
    if (resultFileInput) resultFileInput.value = "";
    invalidField.current = null;
    setSelected(null);
    setCreating(false);
    setEditing(null);
    setEditReview(null);
    setReview(null);
    setRecoveryStage(null);
    setRecoveryRows(null);
    setRecoveryHasMore(false);
    setError("");
    setRevision((r) => r + 1);
  };
  const intakeFields = draft.sections.intakeManual || {};
  const intakeEdited = (patch: Row) => {
    if (!c.intake) return;
    draft.sections.intakeManual = { ...draft.sections.intakeManual, ...patch };
    setRevision((r) => r + 1);
  };
  useEffect(() => {
    if (
      appointment &&
      c.intake &&
      appointment.chiefComplaint !== undefined &&
      !draft.sections.intakeManual
    ) {
      draft.sections.intakeManual = {
        chiefComplaint: appointment.chiefComplaint,
      };
      setRevision((r) => r + 1);
    }
  }, [appointment?.id, appointment?.chiefComplaint, c.intake]);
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
            "dobEstimated",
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
  const canClearRegistration = () =>
    allowed &&
    !visit &&
    !pinned &&
    !registered &&
    !busy &&
    !flow.current &&
    !live.current.receptionAccessPending &&
    live.current.actor?.id === owner &&
    receptionDrafts.current[key] === draft &&
    relatedDrafts().every(
      ([, current]) =>
        !current.context.visitId &&
        !current.context.appointmentId &&
        current.completedStages.length === 0 &&
        !Object.keys(current.versions).some((name) =>
          name.startsWith("reviewRequired:"),
        ) &&
        Object.values(current.attempts).every(
          (attempt) =>
            attempt.status === "pending" && !isReceptionAttemptRunning(attempt),
        ),
    );
  const clearRegistration = () => {
    if (
      !canClearRegistration() ||
      !ownsStage(
        patientOnly
          ? "patient.create"
          : mode === "booking"
            ? "appointment.book"
            : "visit.arrive",
      )
    )
      return;
    // Remount from the original entry props, including local search/input state.
    // Saved or unresolved commands above must retain their recovery metadata.
    for (const [name, current] of relatedDrafts())
      if (receptionDrafts.current[name] === current)
        delete receptionDrafts.current[name];
    resultFiles.current = [];
    onClear();
  };
  const preventPatientChange = () => {
    const hasPatientData =
      draft.legacyIntake ||
      resultFiles.current.length > 0 ||
      Object.entries(draft.sections).some(
        ([section, values]) =>
          !["arrival", "booking"].includes(section) &&
          Object.values(values).some(
            (value) => String(value ?? "").trim() !== "",
          ),
      ) ||
      draft.completedStages.length > 0 ||
      Object.keys(draft.attempts).length > 0 ||
      Object.keys(draft.versions).some((name) =>
        name.startsWith("reviewRequired:"),
      ) ||
      relatedDrafts().some(
        ([name, current]) => name !== key && !isResolvedDraft(current),
      );
    if (!draft.context.patientId || !hasPatientData) return false;
    setError(
      ar
        ? "أكمل التسجيل الحالي أو أغلق النافذة قبل تغيير المريض؛ توجد بيانات مرتبطة بالمريض المختار."
        : "There is data linked to the selected patient. Complete the current registration or close this window before changing the patient.",
    );
    return true;
  };
  const choose = (row: Row) => {
    if (
      uncertain ||
      busy ||
      flow.current ||
      receptionAccessPending ||
      !online ||
      actor?.id !== owner ||
      receptionDrafts.current[key] !== draft
    )
      return false;
    const samePatient = draft.context.patientId === row.id;
    if (!samePatient && preventPatientChange()) return false;
    setSelected(row);
    setCreating(false);
    draft.context = {
      ...(samePatient ? draft.context : {}),
      patientId: row.id,
      patientNumber: row.patientNumber,
      patientName: row.name,
    };
    if (recoveryStage === "patient.create") {
      delete draft.versions["reviewRequired:patient.create"];
      setRecoveryStage(null);
      setRecoveryRows(null);
    }
    setError("");
    return true;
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
    if (preventPatientChange()) return;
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
              "patientNumber",
              "canonicalPatientNumber",
              "patientName",
              "name",
              "dob",
              "dobEstimated",
              "phone",
              "address",
              "status",
              "startAt",
              "slotAt",
              "bookingDay",
              "bookingOrder",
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
    if (recoveryStage === "patient.create") {
      if (!choose(row)) return;
      setRecoveryStage(null);
      setRecoveryRows(null);
      if (patientOnly) complete();
    } else {
      delete draft.versions["reviewRequired:" + recoveryStage];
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
        patientNumber: result.patientNumber,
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
            ...(receptionAppointmentDay(result)
              ? { appointmentDay: receptionAppointmentDay(result) }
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
    const attempt = exact
      ? draft.attempts[stage]
      : commandAttempt(draft.attempts[stage], path, method, body);
    draft.attempts[stage] = attempt;
    const canContinue = (expected: typeof attempt) =>
      ownsStage(stage) && draft.attempts[stage] === expected;
    try {
      const result = await runReceptionAttempt<Row>(attempt);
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
          mode === "arrival" &&
          (!!fields.queueOrder ||
            fields.notes !== undefined ||
            (!!fields.source &&
              fields.source !== (pinned?.source || "walk-in")) ||
            !!resultFields.order?.id ||
            !!resultFields.name ||
            resultFiles.current.length > 0);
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
          ...patientBirthPayload(values),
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
        paymentMode: fields.paymentMode || "later",
        ...(fields.paymentMode === "transfer"
          ? {
              transferType:
                fields.transferType === "wallet" ? "wallet" : "instapay",
            }
          : {}),
      };
      if (mode === "booking")
        Object.assign(body, {
          day: bookingDay,
          ...(fields.bookingOrder != null
            ? { bookingOrder: Number(fields.bookingOrder) }
            : {}),
          source: fields.source || "staff",
          notes: fields.notes || "",
          ...(c.intake && intakeFields.chiefComplaint !== undefined
            ? { chiefComplaint: intakeFields.chiefComplaint }
            : {}),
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
              : undefined,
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
  const showPatientLookup =
    !patientOnly && !visit && !pinned && !creating && !editing && !registered;
  const needsPatientSelection = showPatientLookup && !draft.context.patientId;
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
  const patientIdentity = draft.context.patientId ? (
    <section
      className={`reception-registration-identity${showPatientLookup ? " registration-identity-compact" : ""}`}
      aria-label={ar ? "بيانات المريض المختار" : "Selected patient details"}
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
          !showPatientLookup &&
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
              <span>{patientBirthDate(identity, lang)}</span>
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
              <bdi dir="ltr">{westernDigits(identity.phone) || "—"}</bdi>
            </dd>
          </div>
          <div className="registration-patient-record">
            <dt>{ar ? "رقم المريض" : "Patient number"}</dt>
            <dd>
              <bdi dir="ltr">{receptionPatientReference(identity)}</bdi>
            </dd>
          </div>
          <div className="registration-patient-address">
            <dt>{t("address")}</dt>
            <dd>{identity.address || "—"}</dd>
          </div>
        </dl>
      )}
      {!registered && draft.completedStages.includes("patient.create") && (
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
                {patientBirthDate(editReview, lang)}
              </p>
              {list(parse(editReview.contacts)).map((contact, index) => (
                <p key={"contact-" + index}>
                  {contact.name} · <bdi dir="ltr">{contact.phone}</bdi> ·{" "}
                  {contact.relationship}
                  {contact.address && <> · {contact.address}</>}
                </p>
              ))}
              {list(parse(editReview.guardians)).map((guardian, index) => (
                <p key={"guardian-" + index}>
                  {guardian.name} · <bdi dir="ltr">{guardian.phone}</bdi> ·{" "}
                  {guardian.relationship}
                </p>
              ))}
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
  ) : undefined;
  const saveFooter = hasSaveFooter ? (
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
      <div className="registration-footer-actions">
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
            {ar ? "تسجيل زيارة / حجز آخر" : "Register another visit / booking"}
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
              (!bookingDay ||
                (fields.bookingOrder == null && !bookingPositionCurrent) ||
                (editingBooking && !String(fields.reason || "").trim())))
          }
          onClick={() => void save()}
        >
          <ClipboardPlus size={17} aria-hidden="true" />
          {patientOnly
            ? ar
              ? "حفظ"
              : "Save"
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
                    ? "حفظ"
                    : "Save"
                : pinned
                  ? ar
                    ? "إثبات الحضور وتحديد الدور"
                    : "Confirm arrival and queue"
                  : ar
                    ? "حفظ"
                    : "Save"}
        </button>
        {!registered && !pinned && (
          <button
            type="button"
            className="registration-clear"
            disabled={!canClearRegistration()}
            onClick={clearRegistration}
          >
            <Eraser size={16} aria-hidden="true" />
            {ar ? "تفريغ" : "Clear"}
          </button>
        )}
        {!registered && (
          <button
            type="button"
            disabled={busy || receptionAccessPending}
            onClick={onClose}
          >
            {ar ? "إلغاء" : "Cancel"}
          </button>
        )}
      </div>
    </div>
  ) : undefined;
  return (
    <Modal
      id="reception-registration-dialog"
      footer={saveFooter}
      className={`registration-design${patientOnly ? " registration-design--patient-only" : ""}`}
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
            ? "بيانات المريض وتفاصيل الزيارة والحجز"
            : "Patient details, visit registration and booking"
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
          {recoveryRows.map((row) => {
            const reference = recoveryStage.startsWith("patient.")
              ? receptionPatientReference(row)
              : row.id;
            return (
              <div key={row.id}>
                <bdi dir="ltr">{reference}</bdi>
                <span>
                  {" "}
                  {row.name || row.patientName}{" "}
                  {row.bookingDay || row.slotAt || row.startAt
                    ? bookingDescription(row)
                    : ""}{" "}
                  {receptionLabel(row.status, lang)}
                </span>
                <button onClick={() => adoptRecord(row)}>
                  {(ar ? "استخدام السجل الحالي " : "Use existing record ") +
                    reference}
                </button>
              </div>
            );
          })}
          {recoveryStage === "patient.create" && (
            <PatientSearch
              value=""
              onSelect={adoptRecord}
              onNew={beginNewPatient}
              label={ar ? "البحث عن المريض" : "Search patient"}
              maxResults={10}
              resultPresentation="reception"
              showNew={false}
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
        {showPatientLookup && (
          <section className="registration-search-section">
            {!patient && (
              <>
                <Search
                  className="registration-search-icon"
                  size={19}
                  aria-hidden="true"
                />
                <PatientSearch
                  value=""
                  onSelect={choose}
                  onNew={beginNewPatient}
                  label={ar ? "البحث عن المريض" : "Search patient"}
                  maxResults={10}
                  resultPresentation="reception"
                  showNew={false}
                  placeholder={
                    ar
                      ? "اسم الطفل، رقم المريض، الهاتف أو العنوان"
                      : "Child name, patient number, phone or address"
                  }
                />
              </>
            )}
            {needsPatientSelection ? (
              <div className="registration-search-empty" role="status">
                <UsersRound size={28} aria-hidden="true" />
                <p>
                  {ar
                    ? "اختر المريض لاستكمال التسجيل"
                    : "Select a patient to continue registration"}
                </p>
              </div>
            ) : (
              patientIdentity
            )}
          </section>
        )}
        {creating && c.registryWrite && (
          <fieldset
            id="registration-new-patient-fields"
            className="registration-new-fields"
            aria-label={ar ? "بيانات المريض" : "Patient details"}
          >
            <div className="reception-dialog-fields registration-new-grid">
              <label className="field registration-name-field">
                <span>
                  {t("name")}{" "}
                  <span className="registration-required" aria-hidden="true">
                    *
                  </span>
                </span>
                <input
                  name="name"
                  aria-label={t("name")}
                  placeholder={
                    ar
                      ? "أدخل الاسم الكامل للمريض"
                      : "Enter the patient's full name"
                  }
                  required
                  value={patientFields.name || ""}
                  onChange={(e) => patientEdited({ name: e.target.value })}
                />
              </label>
              <PatientBirthFields
                values={patientFields}
                onChange={patientEdited}
                referenceDay={queueDay.data?.day}
                compactAge
                hideDateLabel
              />
              <label className="field registration-phone-field">
                <span>
                  {t("phone")}{" "}
                  <span className="registration-required" aria-hidden="true">
                    *
                  </span>
                </span>
                <input
                  name="phone"
                  aria-label={t("phone")}
                  type="tel"
                  lang="en"
                  placeholder={
                    ar ? "أدخل رقم الهاتف" : "Enter the phone number"
                  }
                  required
                  value={patientFields.phone || ""}
                  onChange={(e) => patientEdited({ phone: e.target.value })}
                />
              </label>
              <label className="field registration-address-field">
                <span>
                  {t("address")}{" "}
                  <small className="registration-disclosure-hint">
                    ({ar ? "اختياري" : "Optional"})
                  </small>
                </span>
                <input
                  name="address"
                  aria-label={t("address")}
                  placeholder={
                    ar ? "أدخل عنوان السكن" : "Enter the home address"
                  }
                  value={patientFields.address || ""}
                  onChange={(e) => patientEdited({ address: e.target.value })}
                />
              </label>
              {patientOnly ? (
                <fieldset
                  className="registration-gender-field"
                  role="radiogroup"
                  aria-label={t("gender")}
                >
                  <legend>
                    {t("gender")}{" "}
                    <span className="registration-required" aria-hidden="true">
                      *
                    </span>
                  </legend>
                  <div className="registration-gender-choice">
                    {(["male", "female"] as const).map((value) => {
                      return (
                        <label key={value}>
                          <input
                            type="radio"
                            name="gender"
                            value={value}
                            aria-label={t(value)}
                            required
                            checked={patientFields.gender === value}
                            onChange={() => patientEdited({ gender: value })}
                          />
                          <span>{t(value)}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ) : (
                <label className="field registration-gender-field">
                  <span>
                    {t("gender")}{" "}
                    <span className="registration-required" aria-hidden="true">
                      *
                    </span>
                  </span>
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
              )}
            </div>
            <details className="registration-contact-details" open>
              <summary>
                <UsersRound size={18} aria-hidden="true" />
                <span>
                  {ar ? "جهات الاتصال والأسرة" : "Contact persons and family"}
                </span>
                <small className="registration-disclosure-hint">
                  {ar ? "اختياري" : "Optional"}
                </small>
              </summary>
              <div className="registration-contact-list">
                {patientContacts.map((contact, index) => (
                  <div className="registration-contact-card" key={index}>
                    <div className="registration-contact-heading">
                      <span className="registration-contact-title">
                        <UserRound size={16} aria-hidden="true" />
                        {ar
                          ? `جهة اتصال ${index + 1}`
                          : `Contact person ${index + 1}`}
                      </span>
                      <button
                        className="registration-contact-remove"
                        type="button"
                        aria-label={
                          ar
                            ? `حذف جهة اتصال ${index + 1}`
                            : `Remove contact person ${index + 1}`
                        }
                        onClick={() =>
                          patientEdited({
                            contacts: patientContacts.filter(
                              (_, i) => i !== index,
                            ),
                          })
                        }
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        {ar ? "حذف" : "Remove"}
                      </button>
                    </div>
                    <div className="reception-dialog-fields registration-contact-fields">
                      {["name", "phone", "relationship", "address"].map(
                        (name) => (
                          <label className="field" key={name}>
                            <span>{t(name)}</span>
                            <input
                              required={
                                (name === "name" || name === "relationship") &&
                                contactHasDetails(contact)
                              }
                              aria-label={`${t(name)} ${index + 1}`}
                              type={name === "phone" ? "tel" : "text"}
                              placeholder={
                                ar
                                  ? {
                                      name: "اسم جهة الاتصال",
                                      phone: "رقم الهاتف",
                                      relationship: "مثل: الأب أو الأم",
                                      address: "عنوان جهة الاتصال",
                                    }[name]
                                  : {
                                      name: "Contact person's name",
                                      phone: "Phone number",
                                      relationship:
                                        "For example, father or mother",
                                      address: "Contact address",
                                    }[name]
                              }
                              value={contact[name] || ""}
                              onChange={(e) =>
                                patientEdited({
                                  contacts: patientContacts.map((item, i) =>
                                    i === index
                                      ? { ...item, [name]: e.target.value }
                                      : item,
                                  ),
                                })
                              }
                            />
                          </label>
                        ),
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <button
                className="registration-contact-add"
                type="button"
                onClick={() =>
                  patientEdited({
                    contacts: [
                      ...patientContacts,
                      { name: "", phone: "", relationship: "", address: "" },
                    ],
                  })
                }
              >
                <Plus size={16} aria-hidden="true" />
                {ar ? "إضافة جهة اتصال" : "Add contact person"}
              </button>
            </details>
          </fieldset>
        )}
        {!showPatientLookup && patientIdentity}
        {!patientOnly && !visit && (
          <section className="registration-visit-section" data-mode={mode}>
            {creating && (
              <div className="registration-section-heading">
                <h3>
                  <CalendarDays size={20} aria-hidden="true" />
                  {ar ? "تفاصيل الزيارة" : "Visit details"}
                </h3>
              </div>
            )}
            <div className="row-actions registration-mode-choice">
              {c.queueManage && (
                <button
                  type="button"
                  disabled={!!uncertain || busy || !!pinned || registered}
                  aria-pressed={mode === "arrival"}
                  onClick={() => setMode("arrival")}
                >
                  <CalendarDays size={17} aria-hidden="true" />
                  {ar ? "تسجيل زيارة" : "Register visit"}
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
                  <CalendarClock size={17} aria-hidden="true" />
                  {ar ? "حجز زيارة" : "Book visit"}
                </button>
              )}
            </div>
            {allowed && !editing && !registered && (
              <div className="form-grid registration-visit-fields">
                <label>
                  {t("visitType")}
                  <select
                    aria-label={t("visitType")}
                    value={visitType}
                    disabled={!!pinned && !editingBooking}
                    onChange={(e) => edited({ visitType: e.target.value })}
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
                    onChange={(e) => edited({ priority: e.target.value })}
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
                        lang="en"
                        aria-label={t("date")}
                        required
                        value={bookingDay}
                        onChange={(e) =>
                          edited({
                            day: e.target.value,
                            bookingOrder: undefined,
                          })
                        }
                      />
                    </label>
                    <label className="field">
                      <span>{ar ? "الدور" : "Booking position"}</span>
                      <input
                        type="number"
                        lang="en"
                        min={1}
                        max={100000}
                        step={1}
                        aria-label={ar ? "الدور" : "Booking position"}
                        required
                        value={fields.bookingOrder ?? suggestedBookingOrder}
                        onChange={(e) =>
                          edited({
                            bookingOrder: e.target.value,
                          })
                        }
                      />
                      <small>
                        {ar
                          ? "ترتيب المريض في قائمة الحجز لليوم المحدد"
                          : "The patient's position in the selected day's booking list"}
                      </small>
                      {bookingPosition.error && (
                        <span role="alert">
                          {ar
                            ? "تعذر تحميل الدور المقترح"
                            : "Could not load the suggested booking position"}{" "}
                          <button
                            type="button"
                            onClick={bookingPosition.reload}
                          >
                            {ar ? "إعادة المحاولة" : "Retry"}
                          </button>
                        </span>
                      )}
                    </label>
                  </>
                ) : pinned ? (
                  <div>
                    <p>{bookingDescription(pinned)}</p>
                    <p>{pinned.notes}</p>
                  </div>
                ) : null}
                <label className="field registration-source-field">
                  <span>
                    {ar
                      ? "مصدر التسجيل / الحجز"
                      : "Registration / booking source"}
                  </span>
                  <select
                    aria-label={
                      ar
                        ? "مصدر التسجيل / الحجز"
                        : "Registration / booking source"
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
                  <label className="field registration-queue-field">
                    <span>{ar ? "الدور" : "Queue position"}</span>
                    <input
                      type="number"
                      lang="en"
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
                <label className="field wide registration-notes-field">
                  <span>{ar ? "ملاحظات" : "Organizational notes"}</span>
                  <input
                    aria-label={ar ? "ملاحظات" : "Organizational notes"}
                    placeholder={
                      ar
                        ? "ملاحظات تنظيمية للزيارة"
                        : "Organizational visit notes"
                    }
                    value={fields.notes ?? pinned?.notes ?? ""}
                    onChange={(e) => edited({ notes: e.target.value })}
                  />
                </label>
                {editingBooking && (
                  <label className="field wide">
                    <span>
                      {ar ? "سبب تعديل الحجز" : "Booking change reason"}
                    </span>
                    <input
                      required
                      aria-label={
                        ar ? "سبب تعديل الحجز" : "Booking change reason"
                      }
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
          </section>
        )}
        {!patientOnly && !visit && !registered && (
          <details className="registration-complaint-details">
            <summary>
              {ar ? "الشكوى" : "Complaint"}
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
              </div>
            ) : (
              <p className="muted">
                {ar
                  ? "استكمال الشكوى بواسطة حساب مخوّل بالتجهيز"
                  : "An authorized intake colleague can complete the complaint"}
              </p>
            )}
          </details>
        )}
        {!patientOnly && !visit && mode === "arrival" && !registered && (
          <details className="registration-measurements-details">
            <summary>
              {ar ? "القياسات" : "Measurements"}
              <span className="reception-dialog-pill pending">
                {ar ? "يمكن استكمالها لاحقًا" : "Can be completed later"}
              </span>
            </summary>
            {c.intake ? (
              <div className="reception-dialog-fields">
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
                    key: "temperature",
                    ar: "درجة الحرارة",
                    en: "Temperature",
                    unit: "°C",
                    min: 25,
                    max: 45,
                  },
                  {
                    key: "height",
                    ar: "الطول",
                    en: "Height",
                    unit: "cm",
                    min: 0.01,
                    max: 250,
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
                      lang="en"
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
                  ? "استكمال القياسات بواسطة حساب مخوّل بالتجهيز"
                  : "An authorized intake colleague can complete measurements"}
              </p>
            )}
          </details>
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
                  lang="en"
                  aria-label={t("time")}
                  value={fields.slotAt || ""}
                  onChange={(e) => edited({ slotAt: e.target.value })}
                />
                <small>
                  {ar
                    ? "يُسجّل وقت الخادم تلقائيًا عند تركه فارغًا"
                    : "Uses the server time automatically when left blank"}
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
              ? "تم تسجيل الحضور"
              : "Arrival saved"}
        </p>
      )}
      {registered && mode === "arrival" && (c.intake || c.clinicalRead) && (
        <details className="registration-intake-details">
          <summary>
            {ar ? "الشكوى والقياسات" : "Complaint and measurements"}
          </summary>
          <VisitIntake visitId={draft.context.visitId} draftKey={key} />
        </details>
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
            {bookingDescription(review)} ·{" "}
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
                      day: fields.day || receptionAppointmentDay(review),
                      bookingOrder: fields.bookingOrder ?? review.bookingOrder,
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
