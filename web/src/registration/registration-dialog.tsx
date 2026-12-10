import { fileDate } from "../patients/patient-file-date";
import { stageResultFiles, resultContentMessage } from "../investigations/result-content";
import type { StagedResultFile } from "../investigations/result-content";
import { useOperationFeedback } from "../shared/operation-feedback";
import { ActionButton } from "../shared/action-button";
import {
  notifyOperationError,
  operationErrorMessage,
} from "../shared/operation-errors";
import {
  attendIntoRoom,
  canRegisterIntoRoom,
  enterRoomDirectly,
  examinationContext,
  registerAndEnterLabel,
} from "../reception/register-and-enter";
import { RequiredMark } from "../shared/required-mark";
import { fieldPlaceholder } from "../shared/field-placeholder";
import { useEffect, useRef, useState } from "react";
import { westernDigits } from "../shared/i18n";
import { orderedMeasurementFields } from "../measurements/measurement-order";
import { commandApplication, useApplicationGate } from "../access/application-access";
import {
  CalendarDays,
  CalendarClock,
  CheckCircle2,
  DoorOpen,
  Eraser,
  Search,
  UserRound,
  UserCheck,
  UsersRound,
} from "lucide-react";
import type { BookingRequest, FollowupBookingRequest } from "../reception/reception-model";
import { api, ApiError, field, list, parse, type Row } from "../shared/api";
import { useApp, useResource, day, date, timestamp, money } from "../shared/ui";
import {
  PatientRegistrationFields,
  contactHasDetails,
} from "../patients/patient-registration-fields";
import { PatientNationalIdBadge } from "../patients/patient-national-id-badge";
import { PatientName } from "../patients/patient-name";
import {
  PatientDuplicateNotice,
  usePatientDuplicateReview,
} from "../patients/patient-duplicate";
import Modal from "../shared/modal";
import {
  PatientSearch,
  PatientIdentity,
  PatientSearchResult,
} from "../patients/patient-search";
import { PatientDemographics } from "../patients/patient-demographics";
import { FormEditButton, useFormEditMode } from "../shared/form-edit-mode";
import { patientBirthPayload, patientBirthDate } from "../patients/patient-birth";
import { VisitIntake } from "../visits/visit-intake";
import {
  MeasurementFieldInput,
  MeasurementInputGroup,
} from "../measurements/measurement-input-group";
import {
  bmiMismatch,
  bmiMismatchText,
  registrationMeasurements,
} from "../measurements/intake-measurements";
import { VisitPaymentChoice } from "../finance/visit-payment-choice";
import { ReceptionBookingEditFields } from "../reception/reception-booking-edit";
import {
  registrationDateBlock,
  registrationPolicyBlock,
  useRegistrationPolicy,
} from "./registration-policy-access";
import {
  visitTypeChoiceLabel,
  visitTypeChoices as visitTypeChoicesFor,
} from "../visits/visit-type-choices";
import { RegistrationBookingConflict } from "./registration-booking-conflict";
import {
  HolidayDateField,
  HolidayDateTimeField,
  HolidayNotice,
  requireHolidayAvailability,
} from "../scheduling/holiday-availability";
import { useReceptionToday, useReceptionWorkday } from "../reception/reception-day-clock";
import {
  RegistrationSourceSelect,
  useRegistrationSources,
} from "./registration-sources";
import "../reception/reception-dialogs.css";
import "./registration-design.css";
import {
  commandAttempt,
  receptionCommandPermissions,
  type ReceptionDraft,
  type ReceptionCommandStage,
} from "../reception/reception-state";
import {
  runReceptionAttempt,
  isReceptionAttemptRunning,
} from "../reception/reception-command";
import { commandAttemptUnresolved } from "../shared/command-attempt";
import {
  receptionCapabilities,
  receptionLabel,
  receptionPatientReference,
  receptionAppointmentDay,
  requestBookingDay,
  type ReceptionDay,
  type ReceptionRow,
} from "../reception/reception-model";
function newRegistrationVisitSections(): ReceptionDraft["sections"] {
  return {
    arrival: { paymentMode: "later" },
    booking: { paymentMode: "later" },
  };
}
type RegistrationDialogProps = {
  clinic: Row;
  patient?: Row;
  appointment?: Row;
  visit?: ReceptionRow;
  bookingRequest?: BookingRequest;
  followupRequest?: FollowupBookingRequest;
  initialMode: "arrival" | "booking";
  editBookingOnOpen?: boolean;
  newPatient?: boolean;
  patientOnly?: boolean;
  onClose: () => void;
  onSaved: (context: Row) => void;
};
export function RegistrationDialog(props: RegistrationDialogProps) {
  return <RegularRegistrationDialog {...props} />;
}

function RegularRegistrationDialog({
  clinic,
  patient,
  appointment,
  visit,
  bookingRequest,
  followupRequest,
  initialMode,
  editBookingOnOpen = false,
  newPatient = false,
  patientOnly = false,
  onClose,
  onSaved,
}: {
  clinic: Row;
  patient?: Row;
  appointment?: Row;
  visit?: ReceptionRow;
  bookingRequest?: BookingRequest;
  followupRequest?: FollowupBookingRequest;
  initialMode: "arrival" | "booking";
  editBookingOnOpen?: boolean;
  newPatient?: boolean;
  patientOnly?: boolean;
  onClose: () => void;
  onSaved: (context: Row) => void;
}) {
  // A guardian's portal request is booked in the same form as a doctor's
  // follow-up; saving approves the request and books its visit.
  const guardianRequest = patientOnly ? undefined : bookingRequest;
  const requestLinked = !!(followupRequest || guardianRequest);
  const bookStage: ReceptionCommandStage = guardianRequest
    ? "booking_request.approve"
    : "appointment.book";
  const {
      actor,
      lang,
      t,
      receptionDrafts,
      receptionAccessPending,
      changed,
      online,
      accessRevision,
      notify,
      navigate,
    } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const applicationWritable = useApplicationGate();
  const intakeCreate = !!actor?.permissions.some((permission) =>
    ["*", "visits.intake.create", "clinical.create"].includes(permission),
  );
  const key = useRef(
    patientOnly
      ? "registration:patient-only:create"
      : followupRequest
        ? `registration:followup:${followupRequest.id}:${followupRequest.recordVersion}`
        : guardianRequest
          ? `registration:guardian-request:${guardianRequest.id}:${guardianRequest.version}`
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
      !Object.values(previous.sections).some((values) =>
        String(values.doctorNote ?? "").trim(),
      ) &&
      previous.completedStages.length === 0 &&
      Object.keys(previous.attempts).length === 0 &&
      Object.keys(previous.versions).length === 0 &&
      !Object.keys(receptionDrafts.current).some((name) =>
        name.startsWith(key + ":"),
      );
    // A new-patient draft whose patient exists and whose every command has a
    // known outcome (confirmed, or rejected by the server) cannot create a
    // duplicate, so a fresh "Register New Patient" starts blank; the saved
    // patient is found by search. Unsaved identities, uncertain or running
    // commands and recovered attempts still reopen the exact draft.
    const freshCreation =
      key === "registration:create" &&
      !!previous?.context.patientId &&
      !previous.legacyIntake &&
      Object.values(previous.attempts).every(
        (attempt) =>
          !!attempt &&
          !commandAttemptUnresolved(attempt) &&
          !isReceptionAttemptRunning(attempt),
      ) &&
      !Object.keys(receptionDrafts.current).some((name) =>
        name.startsWith(key + ":"),
      );
    const stored = (freshLookup || freshCreation ? undefined : previous) || {
      key,
      context: {
        ...(guardianRequest
          ? {
              patientId: guardianRequest.patientId,
              patientNumber: guardianRequest.patientNumber,
              patientName: guardianRequest.patientName,
            }
          : {}),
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
      sections: followupRequest
        ? {
            booking: {
              ...newRegistrationVisitSections().booking,
              day: followupRequest.requestedDate,
              visitType: followupRequest.visitType,
              source: "doctor-followup",
            },
          }
        : guardianRequest
          ? {
              booking: {
                ...newRegistrationVisitSections().booking,
                day: requestBookingDay(guardianRequest.startAt),
                visitType: guardianRequest.visitType,
                priority: guardianRequest.priority || "normal",
                source: "guardian",
              },
            }
          : appointment || visit || patientOnly
            ? {}
            : newRegistrationVisitSections(),
      attempts: {},
    };
    receptionDrafts.current[key] = stored;
    return stored;
  });
  const [resetRevision, setResetRevision] = useState(0);
  const [mode, setMode] = useState<"arrival" | "booking">(() => {
      const stages = ["visit.arrive", bookStage, "appointment.update"] as const;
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
    // The dialog announces every error as a toast; `error` only gates commands.
    [error, setError, reportError] = useOperationFeedback({ toastOnly: true }),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [review, setReview] = useState<Row | null>(null),
    [bookingConflict, setBookingConflict] = useState<{
      patientId: string;
      mode: "arrival" | "booking";
      code: string;
      day?: string;
      seq: number;
    } | null>(null),
    [recoveryStage, setRecoveryStage] = useState<ReceptionCommandStage | null>(
      null,
    ),
    [recoveryRows, setRecoveryRows] = useState<Row[] | null>(null),
    [recoveryHasMore, setRecoveryHasMore] = useState(false);
  const flow = useRef(false);
  const invalidField = useRef<HTMLInputElement | HTMLSelectElement | null>(
    null,
  );
  // A rejected field may be disabled while the command is busy; focus it once
  // the form is editable again.
  useEffect(() => {
    if (!error || busy) return;
    const target = invalidField.current;
    if (!target?.isConnected) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }, [error, busy]);
  const patientFields = draft.sections.patient || {};
  const duplicate = usePatientDuplicateReview();
  const patientContacts =
    patientFields.contacts === undefined
      ? [{ name: "", phone: "", relationship: "", address: "" }]
      : list(patientFields.contacts);
  const patientEdited = (patch: Row) => {
    if (!applicationWritable("patients")) return;
    if (!(creating ? c.registryCreate : c.registryWrite)) return;
    duplicate.clear();
    draft.sections.patient = { ...draft.sections.patient, ...patch };
    draft.versions["dirty:patient"] = 1;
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
  const paymentMode = fields.paymentMode ?? pinned?.paymentMode ?? "later";
  const paymentSubmethod = fields.transferType ?? pinned?.transferType ?? "";
  const bookingEdit = useFormEditMode(
    editingBooking && !editBookingOnOpen,
    JSON.stringify([
      actor?.id,
      accessRevision,
      appointment?.id,
      appointment?.version,
    ]),
    patientOnly ? "patients" : mode === "booking" ? "appointments" : "visits",
  );
  const policy = useRegistrationPolicy();
  const rescheduleBlocked = registrationPolicyBlock(policy, "reschedule", ar);
  // New bookings and direct (walk-in) registration switched off in
  // Registration & Booking Rules disable their mode and say why. Booking
  // attendance and guardian-request approval keep their own server checks.
  const bookingBlocked = registrationPolicyBlock(policy, "booking", ar);
  const directBlocked = registrationPolicyBlock(policy, "direct", ar);
  const urgentBlocked = registrationPolicyBlock(policy, "urgent", ar);
  const edited = (patch: Row) => {
    if (
      bookingEdit.locked ||
      !applicationWritable(mode === "booking" ? "appointments" : "visits")
    )
      return;
    draft.sections[section] = { ...fields, ...patch };
    draft.versions["dirty:" + section] = 1;
    setRevision((r) => r + 1);
  };
  useEffect(() => {
    if (appointment && c.booking && editingBooking && !draft.sections.booking) {
      draft.sections.booking = {
        visitType: appointment.visitType,
        priority: appointment.priority,
        day: receptionAppointmentDay(appointment),
        source: appointment.source || "staff",
        notes: appointment.notes || "",
        doctorNote: appointment.doctorNote || "",
        paymentMode: appointment.paymentMode || "later",
        transferType: appointment.transferType,
      };
      draft.versions.appointment = appointment.version;
      setRevision((r) => r + 1);
    }
    if (appointment && c.visitCreate && !draft.sections.arrival?.appointment) {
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
    (requestLinked ||
      !selected ||
      receptionPatientReference(selected) === "—") &&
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
  const sourceSettings = useRegistrationSources();
  const sourceAttempt =
    draft.attempts[
      mode === "booking"
        ? editingBooking
          ? "appointment.update"
          : bookStage
        : "visit.arrive"
    ];
  const attemptedSource =
    sourceAttempt &&
    (sourceAttempt.status !== "pending" ||
      isReceptionAttemptRunning(sourceAttempt))
      ? (sourceAttempt.body.source as string | undefined)
      : undefined;
  const sourceCandidate =
    attemptedSource ||
    fields.source ||
    pinned?.source ||
    (mode === "booking"
      ? sourceSettings.value.defaultBooking
      : sourceSettings.value.defaultRegistration);
  const sourceChoices = sourceSettings.options(
    attemptedSource || pinned?.source,
  );
  // An approved guardian request is always recorded as a guardian booking.
  const registrationSource = guardianRequest
    ? "guardian"
    : sourceChoices.some((source) => source.id === sourceCandidate)
      ? sourceCandidate
      : followupRequest && sourceCandidate === "doctor-followup"
        ? sourceSettings.value.defaultBooking
        : "";
  const registrationMetadataNeedsSave = (result: Row) => {
    const recorded = result.registration;
    if (recorded)
      return (
        recorded.source !== registrationSource ||
        (fields.notes !== undefined && recorded.notes !== fields.notes)
      );
    return (
      registrationSource !== (pinned?.source || "walk-in") ||
      fields.notes !== undefined
    );
  };
  const intakeSettings = useResource<Row>(
    !patientOnly && intakeCreate && !receptionAccessPending
      ? "/staff/reception/intake-settings"
      : null,
  );
  const intakeDefinitions = list(intakeSettings.data?.fields);
  const measurementFields = orderedMeasurementFields(
    intakeDefinitions.filter((f) => f.key !== "chiefComplaint"),
  );
  const visitType =
      fields.visitType ||
      types.find((type) => type.enabled !== false)?.id ||
      "",
    priority = fields.priority || "normal";
  const selectedType = types.find((type) => type.id === visitType);
  const visitTypeChoices = visitTypeChoicesFor(
    types,
    pinned && !editingBooking ? pinned : undefined,
  );
  // A requested type (a doctor's follow-up, a guardian request or a restored
  // draft) may be disabled since. Show it as it is, unselectable, instead of
  // letting the select display another type than the one that would be sent.
  const unavailableVisitType =
    visitType && !visitTypeChoices.some((type) => type.id === visitType)
      ? (() => {
          const requested =
            followupRequest?.visitType === visitType
              ? followupRequest
              : undefined;
          const nameAr =
            selectedType?.nameAr || requested?.visitTypeNameAr || "";
          const nameEn =
            selectedType?.nameEn || requested?.visitTypeNameEn || "";
          const name = ar ? nameAr || nameEn : nameEn || nameAr;
          return {
            id: visitType,
            label: name
              ? `${name} (${ar ? "غير متاح" : "Unavailable"})`
              : ar
                ? "نوع زيارة غير متاح"
                : "Visit Type Unavailable",
          };
        })()
      : null;
  const requiredMeasurements = new Set([
    ...intakeDefinitions.filter((f) => f.required).map((f) => f.key),
    ...(list(intakeSettings.data?.visitTypes).find(
      (type) => type.id === visitType,
    )?.requiredFields || []),
  ]);
  const feeMinor =
    pinned && !editingBooking
      ? pinned.priceMinor
      : priority === "urgent"
        ? (selectedType?.urgentPriceMinor ?? selectedType?.priceMinor)
        : selectedType?.priceMinor;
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
  const today = useReceptionToday();
  useEffect(() => {
    if (
      mode === "booking" &&
      fields.day === undefined &&
      bookingPosition.data?.day
    )
      edited({ day: bookingPosition.data.day });
  }, [mode, fields.day, bookingPosition.data?.day]);
  const bookingDescription = (row: Row) =>
    row.bookingDay
      ? `${fileDate(row.bookingDay, lang)} · ${ar ? "الدور" : "Booking Position"} ${row.bookingOrder}`
      : date(row.startAt || row.slotAt, lang);
  // In the combined workspace a follow-up or guardian request can be booked,
  // attended and entered into the room at once, so it needs today's workday.
  const requestIntoRoom =
    requestLinked &&
    mode === "booking" &&
    canRegisterIntoRoom(actor) &&
    c.visitCreate &&
    c.queueManage;
  const queueDay = useResource<ReceptionDay>(
    !patientOnly &&
      c.visitCreate &&
      !receptionAccessPending &&
      (mode === "arrival" || requestIntoRoom) &&
      !visit
      ? "/staff/reception/day"
      : null,
  );
  const workday = useReceptionWorkday(queueDay.data);
  const requestRoomBlocked =
    requestIntoRoom && (!workday || bookingDay !== workday)
      ? ar
        ? "دخول الغرفة متاح لزيارات يوم عمل العيادة الحالي فقط؛ اختر تاريخ اليوم."
        : "Room entry is only available for the current clinic workday; choose today's date."
      : "";
  const registered =
    !patientOnly &&
    !visit &&
    (draft.completedStages.includes("visit.arrive") ||
      draft.completedStages.includes(bookStage) ||
      draft.completedStages.includes("appointment.update"));
  // The server refuses these the same way; saying so up front saves a
  // rejected attempt. Rules that cannot be read leave the form enabled.
  const policyBlocked =
    patientOnly || visit || registered
      ? ""
      : (mode === "booking"
          ? // Editing a saved booking or approving a guardian request stays
            // allowed when new bookings stop.
            editingBooking || guardianRequest
            ? ""
            : bookingBlocked
          : pinned
            ? ""
            : directBlocked) ||
        (priority === "urgent" ? urgentBlocked : "") ||
        // A saved booking kept on its own day is not re-dated.
        (mode === "booking" &&
        (!editingBooking ||
          bookingDay !== receptionAppointmentDay(appointment!))
          ? registrationDateBlock(policy, bookingDay, today, ar)
          : "");
  const registrationResult = draft.attempts["visit.arrive"]?.result;
  const resultFiles = useRef<File[]>([]);
  const stagedResultFiles = useRef(new Map<File, StagedResultFile>());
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
    draft.sections = patientOnly ? {} : newRegistrationVisitSections();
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
  const registrationBmi = bmiMismatch(
    intakeFields.weight,
    intakeFields.height,
    intakeFields.bmi,
  );
  const registrationBmiWarning =
    registrationBmi === null
      ? undefined
      : bmiMismatchText(registrationBmi, lang);
  const intakeEdited = (patch: Row) => {
    if (!applicationWritable("intake")) return;
    if (!intakeCreate) return;
    draft.sections.intakeManual = { ...draft.sections.intakeManual, ...patch };
    draft.versions["dirty:intakeManual"] = 1;
    setRevision((r) => r + 1);
  };
  useEffect(() => {
    if (
      appointment &&
      intakeCreate &&
      appointment.chiefComplaint !== undefined &&
      !draft.sections.intakeManual
    ) {
      draft.sections.intakeManual = {
        chiefComplaint: appointment.chiefComplaint,
      };
      setRevision((r) => r + 1);
    }
  }, [appointment?.id, appointment?.chiefComplaint, intakeCreate]);
  const complete = () => {
    if (
      !ownsStage(
        patientOnly
          ? "patient.create"
          : visit
            ? "patient.update"
            : mode === "booking"
              ? bookStage
              : "visit.arrive",
      )
    )
      return;
    const related = relatedDrafts();
    if (related.every(([, current]) => isResolvedDraft(current)))
      for (const [name, current] of related)
        if (receptionDrafts.current[name] === current)
          delete receptionDrafts.current[name];
    notify(
      patientOnly
        ? ar
          ? "تم حفظ بيانات المريض"
          : "Patient details saved"
        : mode === "booking"
          ? ar
            ? "تم حفظ الموعد"
            : "Appointment saved"
          : ar
            ? "تم تسجيل الحضور"
            : "Arrival saved",
    );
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
    ? creating
      ? c.registryCreate
      : c.registryWrite
    : mode === "booking"
      ? editingBooking
        ? !!actor?.permissions.some(
            (p) => p === "*" || p === "appointments.manage",
          )
        : guardianRequest
          ? c.review && c.bookingCreate
          : c.bookingCreate
      : visit
        ? c.queueManage
        : c.visitCreate;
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
    // Keep the dialog and its live draft mounted; reset only the input subtree.
    // Saved or unresolved commands above must retain their recovery metadata.
    for (const [name, current] of relatedDrafts())
      if (name !== key && receptionDrafts.current[name] === current)
        delete receptionDrafts.current[name];
    draft.context = patient
      ? {
          patientId: patient.id,
          patientNumber: patient.patientNumber,
          patientName: patient.name,
        }
      : {};
    draft.completedStages = [];
    draft.versions = {};
    draft.sections = patientOnly ? {} : newRegistrationVisitSections();
    draft.attempts = {};
    delete draft.legacyIntake;
    resultFiles.current = [];
    invalidField.current = null;
    recoveryCursor.current = { offset: 0, limit: 200 };
    duplicate.clear();
    setMode(initialMode);
    setSelected(patient || null);
    setCreating((newPatient || patientOnly) && !patient);
    setEditing(null);
    setEditReview(null);
    setReview(null);
    setRecoveryStage(null);
    setRecoveryRows(null);
    setRecoveryHasMore(false);
    setError("");
    setResetRevision((current) => current + 1);
  };
  const preventPatientChange = () => {
    const hasPatientData =
      draft.legacyIntake ||
      resultFiles.current.length > 0 ||
      Object.values(draft.sections).some((values) =>
        String(values.doctorNote ?? "").trim(),
      ) ||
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
      bookStage,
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
    draft.sections = {
      ...(patientOnly ? {} : newRegistrationVisitSections()),
      patient: {},
    };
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
      } else if (stage === bookStage)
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
        ["visit.arrive", bookStage, "appointment.update"].includes(
          recoveryStage,
        )
      )
        complete();
    }
  };
  const finish = (stage: ReceptionCommandStage, result: Row) => {
    const savedSection =
      stage === "patient.create"
        ? "patient"
        : stage === "patient.update"
          ? "patientEdit"
          : stage === "visit.arrive"
            ? "arrival"
            : "booking";
    delete draft.versions["dirty:" + savedSection];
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
    if (
      busy ||
      !ownsStage(stage) ||
      !applicationWritable(commandApplication(stage))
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
      const response = await runReceptionAttempt<Row>(attempt);
      if (!canContinue(attempt)) return;
      // Approving a guardian request answers with the request and the
      // appointment it booked; the dialog continues with the appointment.
      const result =
        stage === "booking_request.approve"
          ? bookingRequestAppointment(response, ar)
          : response;
      if (
        [
          "patient.create",
          "patient.update",
          "visit.arrive",
          "appointment.book",
          "booking_request.approve",
          "appointment.update",
        ].includes(stage)
      )
        finish(stage, result);
      else {
        if (!draft.completedStages.includes(stage))
          draft.completedStages.push(stage);
        if (stage === "visit.intake.manual")
          delete draft.versions["dirty:intakeManual"];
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
        [
          "visit.arrive",
          "appointment.book",
          "booking_request.approve",
          "appointment.update",
        ].includes(stage)
      ) {
        const needsContinuation =
          mode === "arrival" &&
          (registrationMetadataNeedsSave(result) ||
            !!resultFields.order?.id ||
            !!resultFields.name ||
            resultFiles.current.length > 0);
        if (!needsContinuation) complete();
      }
      return result;
    } catch (e) {
      if (draft.attempts[stage] === attempt) {
        if (
          e instanceof ApiError &&
          e.outcome === "rejected" &&
          attempt.status !== "uncertain" &&
          ["patient_booking_pending", "patient_booking_same_day"].includes(
            e.code,
          ) &&
          [
            "visit.arrive",
            "appointment.book",
            "booking_request.approve",
          ].includes(stage)
        ) {
          // A new sequence re-announces the conflict toast on every rejection.
          setBookingConflict((current) => ({
            patientId: draft.context.patientId,
            mode,
            code: e.code,
            day: mode === "booking" ? bookingDay : undefined,
            seq: (current?.seq ?? 0) + 1,
          }));
          if (c.booking) setError("");
          else
            reportError(
              new ApiError(
                e.code,
                mode === "arrival"
                  ? ar
                    ? "لم تُسجّل الزيارة لوجود حجز قائم للمريض. " +
                      (c.booking
                        ? "راجع تفاصيل الحجز داخل النافذة."
                        : "اطلب من موظف مخوّل مراجعة الحجز لتسجيل الحضور منه.")
                    : "The visit was not registered because this patient already has a booking. " +
                      (c.booking
                        ? "Review its details in this window."
                        : "Ask an authorized colleague to review the booking and record attendance from it.")
                  : ar
                    ? "لم يُحفظ الحجز لوجود حجز قائم للمريض. راجع تفاصيله داخل النافذة."
                    : "The booking was not saved because this patient already has a booking. Review its details in this window.",
                e.requestId,
                e.httpStatus,
                e.details,
                e.outcome,
              ),
            );
        } else reportSaveError(e);
      }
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
  const revealInvalidField = (input: HTMLInputElement | HTMLSelectElement) => {
    invalidField.current = input;
    for (
      let ancestor = input.parentElement;
      ancestor && ancestor.id !== "reception-registration-dialog";
      ancestor = ancestor.parentElement
    ) {
      if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
    }
    input.scrollIntoView({ block: "center" });
    input.focus({ preventScroll: true });
  };
  const reportSaveError = (failure: unknown) => {
    if (
      failure instanceof ApiError &&
      failure.details?.fieldKey &&
      [
        "invalid_observations",
        "invalid_weight",
        "invalid_height",
        "invalid_head_circumference",
        "invalid_bmi",
        "invalid_temperature",
        "invalid_measurement_time",
      ].includes(failure.code)
    ) {
      const key = failure.details.fieldKey;
      const name = failure.details.linkedFieldKey
        ? `linked:${key}:${failure.details.linkedFieldKey}`
        : failure.details.reason === "posture"
          ? "posture"
          : failure.details.reason === "time"
            ? key + "Time"
            : key;
      const dialog = document.getElementById("reception-registration-dialog");
      const input =
        dialog?.querySelector<HTMLInputElement | HTMLSelectElement>(
          `[name="${CSS.escape(name)}"]`,
        ) ||
        dialog?.querySelector<HTMLInputElement | HTMLSelectElement>(
          `[name="${CSS.escape(key)}"]`,
        );
      if (input) revealInvalidField(input);
      setError(failure.message);
    } else reportError(failure);
  };
  // The validation toast names the field and the browser's actual reason
  // (missing, out of range, ...), so no second, vaguer message is set here.
  const reportInvalid = (input: HTMLInputElement | HTMLSelectElement) => {
    revealInvalidField(input);
    input.reportValidity();
  };
  // "Register and enter room" (combined workflow) finishes the registration,
  // then admits the visit; a failed entry leaves it registered and waiting.
  const enterRoomAfterSave = useRef(false);
  const arrivedVisit = useRef<Row | null>(null);
  const enterExaminationRoom = async (visit: Row) => {
    try {
      const entered = await enterRoomDirectly(visit);
      navigate?.(
        "clinical",
        examinationContext(entered, draft.context.patientName),
      );
    } catch (e) {
      notifyOperationError(
        notify,
        new Error(
          (ar
            ? "تم تسجيل المريض في قائمة الانتظار، وتعذر إدخاله الغرفة: "
            : "The patient is registered in the waiting list but could not enter the room: ") +
            operationErrorMessage(e),
        ),
      );
    }
  };
  // The request's booking is already saved; a failed attendance leaves it
  // booked for today, ready to be attended from the reception desk.
  const attendRequestIntoRoom = async (booked: Row) => {
    const { patientId, patientName } = draft.context;
    try {
      const entered = await attendIntoRoom(booked, patientId!);
      changed();
      navigate?.(
        "clinical",
        examinationContext({ ...entered, patientId }, patientName),
      );
    } catch (e) {
      notifyOperationError(
        notify,
        new Error(
          (ar
            ? "تم حجز الزيارة، وتعذر تسجيل الحضور ودخول الغرفة: "
            : "The visit is booked, but the patient could not be registered into the room: ") +
            operationErrorMessage(e),
        ),
      );
    }
  };
  const save = async (enterRoom = false) => {
    if (
      flow.current ||
      busy ||
      uncertain ||
      !online ||
      bookingReviewRequired ||
      (!patientOnly && !sourceSettings.ready) ||
      (!patientOnly && !registrationSource) ||
      bookingEdit.locked
    )
      return;
    flow.current = true;
    enterRoomAfterSave.current = enterRoom;
    arrivedVisit.current = null;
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
      if (!patientOnly && !registered) {
        if (mode === "booking") {
          if (
            !editingBooking ||
            bookingDay !== receptionAppointmentDay(appointment!)
          )
            await requireHolidayAvailability(
              editingBooking
                ? "reschedule"
                : guardianRequest
                  ? "bookingApproval"
                  : followupRequest
                    ? "followupBooking"
                    : "receptionBooking",
              bookingDay,
              lang,
              "staff",
              guardianRequest ? { visitType, priority } : undefined,
            );
          if (enterRoom)
            await requireHolidayAvailability("attendance", "", lang);
        } else {
          await requireHolidayAvailability(
            pinned ? "attendance" : "directVisit",
            "",
            lang,
          );
          if (!pinned && fields.slotAt)
            await requireHolidayAvailability(
              "directVisit",
              String(fields.slotAt).slice(0, 10),
              lang,
              "staff",
              { startAt: timestamp(fields.slotAt) },
            );
        }
        if (
          !ownsStage(
            mode === "booking"
              ? editingBooking
                ? "appointment.update"
                : bookStage
              : "visit.arrive",
          )
        )
          return;
      }
      if (!patientOnly)
        draft.sections[section] = {
          ...draft.sections[section],
          source: registrationSource,
        };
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
        const created = await duplicate.submit(
          {
            name: values.name || "",
            nationalId: values.nationalId || "",
            ...patientBirthPayload(values),
            gender: values.gender,
            phone: values.phone || "",
            address: values.address || "",
            temporary: false,
            identityReason: "",
            guardians: [],
            contacts: list(values.contacts).filter(contactHasDetails),
          },
          (body) => execute("patient.create", "/staff/patients", body),
        );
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
            : bookStage
          : "visit.arrive";
      const body: Row = {
        ...(!editingBooking ? { patientId: draft.context.patientId } : {}),
        ...(followupRequest && !editingBooking
          ? {
              followupRecordId: followupRequest.id,
              followupRecordVersion: followupRequest.recordVersion,
            }
          : {}),
        visitType,
        priority,
        paymentMode,
        ...(paymentSubmethod ? { transferType: paymentSubmethod } : {}),
      };
      if (mode === "booking")
        Object.assign(body, {
          day: bookingDay,
          source: registrationSource,
          notes: fields.notes || "",
          ...(fields.doctorNote !== undefined ||
          pinned?.doctorNote !== undefined
            ? { doctorNote: fields.doctorNote ?? pinned?.doctorNote ?? "" }
            : {}),
          ...(!editingBooking &&
          intakeCreate &&
          intakeFields.chiefComplaint !== undefined
            ? { chiefComplaint: intakeFields.chiefComplaint }
            : {}),
          ...(editingBooking
            ? {
                version: draft.versions.appointment ?? appointment!.version,
              }
            : {}),
        });
      else
        Object.assign(body, {
          source: registrationSource,
          ...(fields.notes !== undefined ? { notes: fields.notes } : {}),
          ...(fields.doctorNote !== undefined
            ? { doctorNote: fields.doctorNote }
            : {}),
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
      if (mode === "arrival" && intakeCreate) {
        Object.assign(body, {
          chiefComplaint: intakeFields.chiefComplaint || "",
          observations: registrationMeasurements(
            measurementFields,
            intakeFields,
            { lang },
          ),
        });
      }
      const saved = registered
        ? draft.attempts[stage]?.result
        : guardianRequest
          ? await execute(
              stage,
              "/staff/booking-requests/" +
                encodeURIComponent(guardianRequest.id) +
                "/approve",
              guardianApprovalBody(guardianRequest, body),
            )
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
        arrivedVisit.current = saved;
        if (registrationMetadataNeedsSave(saved)) {
          const updated = await execute(
            "visit.registration",
            "/staff/visits/" + encodeURIComponent(saved.id) + "/registration",
            {
              version: Number(field(saved, "version")),
              visitType,
              priority,
              source: registrationSource,
              notes: fields.notes ?? pinned?.notes ?? "",
              ...(fields.doctorNote !== undefined
                ? { doctorNote: fields.doctorNote }
                : {}),
              reason: ar
                ? "استكمال بيانات التسجيل عند إثبات الحضور"
                : "Complete registration details at arrival",
            },
          );
          if (!updated || !ownsStage(stage)) return;
          arrivedVisit.current = updated;
        }
      }
      if (
        mode === "arrival" &&
        c.captureResults &&
        (resultFields.order?.id ||
          resultFields.name ||
          resultFiles.current.length)
      ) {
        if (
          !String(resultFields.text || "").trim() &&
          !resultFiles.current.length
        )
          throw new Error(resultContentMessage(ar));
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
          const attachmentIds = await stageResultFiles(
            draft.context.patientId,
            resultFiles.current,
            stagedResultFiles.current,
          );
          if (!ownsStage("result.capture")) return;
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
                  attachmentIds,
                });
          if (!result || !ownsStage("result.capture")) return;
          target = {
            patientId: draft.context.patientId,
            visitId: saved.id,
            externalResultId: result.id,
          };
        }
        for (const file of resultFiles.current) {
          if (target.externalResultId) continue;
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
      bookingEdit.end();
      complete();
      if (
        enterRoomAfterSave.current &&
        mode === "arrival" &&
        arrivedVisit.current
      )
        await enterExaminationRoom(arrivedVisit.current);
      else if (enterRoomAfterSave.current && requestIntoRoom)
        await attendRequestIntoRoom(saved);
    } catch (e) {
      if (mounted.current) reportSaveError(e);
    } finally {
      flow.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const reviewAppointment = async () => {
    if (
      !pinned ||
      !ownsStage(editingBooking ? "appointment.update" : "visit.arrive")
    )
      return;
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
            const size = Number(response.headers.get("X-Page-Limit") || 200);
            limit = Number.isFinite(size) && size > 0 ? size : 200;
          },
        );
        const rows = c.booking ? (data as Row[]) : (data as Row).rows || [];
        const match = rows.find((row: Row) =>
          c.booking
            ? row.id === pinned.id
            : row.kind === "expected" && row.appointmentId === pinned.id,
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
        receptionDrafts.current[key] !== draft ||
        !ownsStage(editingBooking ? "appointment.update" : "visit.arrive")
      )
        return;
      if (!latest)
        throw new Error(ar ? "الموعد غير متاح" : "Appointment unavailable");
      setReview(latest);
    } catch (e) {
      if (mounted.current && reviewAuthority.current === expectedAuthority)
        setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  useEffect(() => {
    // Load conflicts automatically; adopting the newer version still requires
    // the user's review, and the existing edits remain in the draft.
    if (
      editingBooking &&
      bookingReviewRequired &&
      !uncertain &&
      c.booking &&
      !receptionAccessPending
    )
      void reviewAppointment();
  }, [
    editingBooking,
    bookingReviewRequired,
    !!uncertain,
    c.booking,
    receptionAccessPending,
  ]);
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
    !requestLinked &&
    !patientOnly &&
    !visit &&
    !pinned &&
    !creating &&
    !editing &&
    !registered;
  const needsPatientSelection = showPatientLookup && !draft.context.patientId;
  const errorFeedback = duplicate.review ? (
    <PatientDuplicateNotice matches={duplicate.review.matches} />
  ) : null;
  const patientIdentity = draft.context.patientId ? (
    <section
      className={`reception-registration-identity${showPatientLookup ? " registration-identity-compact" : ""}`}
      aria-label={ar ? "بيانات المريض المختار" : "Selected Patient Details"}
    >
      <div className="registration-patient-heading">
        {identity && c.registryRead && !editing ? (
          <PatientSearchResult
            patient={{ ...identity, name: draft.context.patientName }}
          />
        ) : (
          <div className="registration-patient-title">
            <span className="registration-patient-icon">
              <UserRound size={20} aria-hidden="true" />
            </span>
            <div>
              <span className="registration-patient-caption">
                {ar ? "بيانات المريض" : "Patient Details"}
              </span>
              <h3>
                <PatientName>{draft.context.patientName}</PatientName>
              </h3>
              <PatientNationalIdBadge patient={identity} />
            </div>
          </div>
        )}
        {!requestLinked &&
          c.registryCreate &&
          !showPatientLookup &&
          (editing ? (
            <ActionButton
              action="cancel"
              type="button"
              onClick={() => {
                setEditing(null);
                setEditReview(null);
                delete draft.sections.patientEdit;
                delete draft.versions.patientEdit;
                setError("");
              }}
            >
              {ar ? "إلغاء التعديل" : "Cancel Edit"}
            </ActionButton>
          ) : (
            <ActionButton
              action="edit"
              type="button"
              onClick={() => void loadEdit()}
            >
              {ar ? "تعديل بيانات المريض" : "Edit Patient Details"}
            </ActionButton>
          ))}
      </div>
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
      {c.registryCreate && !c.registryRead && (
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
              submitLabel={ar ? "حفظ التعديلات" : "Save Changes"}
              key={editing.id + "|" + editing.version}
              patient={editing}
              draft={draft.sections.patientEdit?.fields}
              onDraft={(fields) => {
                if (ownsStage("patient.update")) {
                  draft.sections.patientEdit = {
                    snapshot: editing,
                    fields,
                  };
                  draft.versions["dirty:patientEdit"] = 1;
                }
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
    <div
      className={`reception-dialog-footer${editingBooking ? " reception-preparation-footer" : ""}`}
    >
      {errorFeedback}
      {editingBooking && bookingEdit.locked && rescheduleBlocked && (
        <small role="status">{rescheduleBlocked}</small>
      )}
      {policyBlocked && !(editingBooking && bookingEdit.locked) && (
        <small role="status" className="registration-policy-blocked">
          {policyBlocked}
        </small>
      )}
      {!editingBooking && (
        <small>
          {busy
            ? ar
              ? "جارٍ حفظ البيانات…"
              : "Saving…"
            : ar
              ? "تُحفظ المسودة حتى اكتمال الخطوات"
              : "Your draft is retained until the steps are complete"}
        </small>
      )}
      <div className="registration-footer-actions">
        {editingBooking && !registered && (
          <ActionButton
            action="cancel"
            type="button"
            disabled={busy || receptionAccessPending}
            onClick={onClose}
          >
            {ar ? "إلغاء" : "Cancel"}
          </ActionButton>
        )}
        {registered && !error && !uncertain && (
          <ActionButton
            action="confirm"
            type="button"
            onClick={complete}
            disabled={busy || receptionAccessPending || !online}
          >
            {ar ? "تم" : "Done"}
          </ActionButton>
        )}
        {canStartAnother && (
          <button
            type="button"
            disabled={busy || !!uncertain || receptionAccessPending}
            onClick={startAnother}
          >
            {ar ? "تسجيل زيارة / حجز آخر" : "Register Another Visit / Booking"}
          </button>
        )}
        {bookingEdit.locked ? (
          <FormEditButton
            lang={lang}
            onClick={bookingEdit.begin}
            disabled={
              busy ||
              !!uncertain ||
              receptionAccessPending ||
              !online ||
              !applicationWritable("appointments") ||
              !c.booking ||
              (editingBooking && !!rescheduleBlocked)
            }
          />
        ) : (
          <ActionButton
            busy={busy}
            action="save"
            icon={
              !patientOnly && !registered && mode === "arrival" && pinned ? (
                <UserCheck size={17} aria-hidden="true" />
              ) : undefined
            }
            className="primary registration-save"
            type="button"
            disabled={
              busy ||
              !!uncertain ||
              receptionAccessPending ||
              !online ||
              !applicationWritable(
                patientOnly
                  ? "patients"
                  : mode === "booking"
                    ? "appointments"
                    : "visits",
              ) ||
              (creating && !applicationWritable("patients")) ||
              bookingReviewRequired ||
              (!creating && !draft.context.patientId) ||
              (!patientOnly && !visitType) ||
              (!patientOnly && !sourceSettings.ready) ||
              (!patientOnly && !registrationSource) ||
              (!patientOnly && mode === "booking" && !bookingDay) ||
              !!policyBlocked
            }
            onClick={() => void save()}
          >
            {patientOnly
              ? ar
                ? "حفظ"
                : "Save"
              : registered
                ? ar
                  ? "استكمال التسجيل"
                  : "Continue Registration"
                : mode === "booking"
                  ? editingBooking
                    ? ar
                      ? "حفظ"
                      : "Save"
                    : ar
                      ? "حفظ"
                      : "Save"
                  : pinned
                    ? ar
                      ? "إثبات الحضور وتحديد الدور"
                      : "Confirm Arrival and Queue"
                    : ar
                      ? "حفظ"
                      : "Save"}
          </ActionButton>
        )}
        {!bookingEdit.locked &&
          !patientOnly &&
          !registered &&
          (requestIntoRoom ||
            (mode === "arrival" && canRegisterIntoRoom(actor))) && (
            <ActionButton
              busy={busy}
              action="save"
              icon={<DoorOpen size={17} aria-hidden="true" />}
              className="registration-enter-room"
              type="button"
              data-tooltip={requestRoomBlocked || undefined}
              aria-description={requestRoomBlocked || undefined}
              disabled={
                busy ||
                !!uncertain ||
                receptionAccessPending ||
                !online ||
                !applicationWritable("visits") ||
                (requestIntoRoom && !applicationWritable("appointments")) ||
                !!requestRoomBlocked ||
                (creating && !applicationWritable("patients")) ||
                (!creating && !draft.context.patientId) ||
                !visitType ||
                !sourceSettings.ready ||
                !registrationSource ||
                !!policyBlocked
              }
              onClick={() => void save(true)}
            >
              {registerAndEnterLabel(ar)}
            </ActionButton>
          )}
        {!requestLinked && !registered && !pinned && (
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
        {!registered && !editingBooking && (
          <ActionButton
            action="cancel"
            type="button"
            disabled={busy || receptionAccessPending}
            onClick={onClose}
          >
            {ar ? "إلغاء" : "Cancel"}
          </ActionButton>
        )}
      </div>
    </div>
  ) : undefined;
  return (
    <Modal
      loading={
        patientRecord.loading ||
        config.loading ||
        intakeSettings.loading ||
        bookingPosition.loading ||
        queueDay.loading
      }
      id="reception-registration-dialog"
      footer={saveFooter}
      className={
        editingBooking
          ? "reception-visit-edit-dialog"
          : `registration-design${patientOnly ? " registration-design--patient-only" : ""}`
      }
      title={
        patientOnly
          ? ar
            ? "تسجيل مريض"
            : "Register Patient"
          : creating
            ? ar
              ? "حجز وتسجيل"
              : "Booking and Registration"
            : editingBooking
              ? ar
                ? "تعديل الزيارة"
                : "Edit Visit"
              : pinned
                ? ar
                  ? "إثبات الحضور ومراجعة الحجز"
                  : "Confirm Arrival and Review Booking"
                : visit
                  ? ar
                    ? "هوية المريض والتسجيل"
                    : "Patient Identity and Registration"
                  : ar
                    ? "تسجيل/حجز زيارة"
                    : "Register / Book Visit"
      }
      closeLabel={t("close")}
      onClose={onClose}
      subtitle={
        editingBooking
          ? ar
            ? "بيانات الزيارة ونوعها وموعدها"
            : "Visit details, type and schedule"
          : patientOnly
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
            ar ? "مراجعة نتيجة الحفظ السابقة" : "Review Previous Save Outcome"
          }
        >
          <p>
            {ar
              ? "سُحبت بيانات المحاولة السابقة مع تغير الصلاحيات. راجع السجل الحالي؛ لا تعود بيانات الطلب أو مفتاحه."
              : "The previous request details were removed after permissions changed. Review the current records; the original request cannot be restored."}
          </p>
          <button
            disabled={busy || receptionAccessPending}
            onClick={() => void reviewRecords()}
          >
            {ar ? "مراجعة السجلات الحالية" : "Review Current Records"}
          </button>
        </section>
      )}
      {recoveryStage && recoveryRows && (
        <section aria-label={ar ? "السجلات الحالية" : "Current Records"}>
          {recoveryRows.map((row) => {
            const reference = recoveryStage.startsWith("patient.")
              ? receptionPatientReference(row)
              : row.id;
            return (
              <div key={row.id}>
                <bdi dir="ltr">{reference}</bdi>
                <span>
                  {" "}
                  <PatientName>{row.name || row.patientName}</PatientName>{" "}
                  {row.bookingDay || row.slotAt || row.startAt
                    ? bookingDescription(row)
                    : ""}{" "}
                  {receptionLabel(row.status, lang)}
                </span>
                <button onClick={() => adoptRecord(row)}>
                  {(ar ? "استخدام السجل الحالي " : "Use Existing Record ") +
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
              label={ar ? "البحث عن المريض" : "Search Patient"}
              maxResults={10}
              resultPresentation="reception"
              showNew={false}
            />
          )}
          <p>
            {ar
              ? "النتيجة غير المحسومة تظل محمية حتى تحديد السجل المحفوظ. غياب صف من قائمة اليوم لا يثبت عدم الحفظ."
              : "An unresolved outcome remains guarded until a saved record is identified. Its absence from today's list does not prove it was not saved."}
          </p>
          {recoveryHasMore && (
            <button
              disabled={busy || receptionAccessPending}
              onClick={() => void reviewRecords(true)}
            >
              {ar ? "تحميل سجلات أقدم للمراجعة" : "Load Older Current Records"}
            </button>
          )}
          {recoveryStage === "visit.arrive" && !c.registryRead && (
            <p>
              {ar
                ? "إن لم يظهر السجل، يلزم موظف مخول بمراجعة تاريخ زيارات المريض قبل طلب آخر."
                : "If the record is absent, an authorized registry reader must review the patient's visit history; a new request remains blocked."}
            </p>
          )}
        </section>
      )}

      {uncertain && !busy && (
        <div className="callout" role="status">
          <p>
            {ar
              ? "لم تتأكد نتيجة الحفظ. أعد نفس الطلب قبل تغيير البيانات."
              : "The save outcome is uncertain. Retry the same request before editing."}
          </p>
          <button
            disabled={
              busy ||
              receptionAccessPending ||
              !actor ||
              !applicationWritable(commandApplication(uncertain[0])) ||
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
            {ar ? "إعادة نفس الطلب" : "Retry Same Request"}
          </button>
        </div>
      )}
      <fieldset
        key={resetRevision}
        className="registration-content-fields"
        disabled={
          busy ||
          !!uncertain ||
          receptionAccessPending ||
          !online ||
          bookingEdit.locked
        }
      >
        {!patientOnly && !visit && !registered && mode === "arrival" && (
          <HolidayNotice action={pinned ? "attendance" : "directVisit"} />
        )}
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
                  label={ar ? "البحث عن المريض" : "Search Patient"}
                  maxResults={10}
                  resultPresentation="reception"
                  showNew={false}
                  placeholder={
                    ar
                      ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
                      : "Patient name, file number, phone or address"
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
        {creating && c.registryCreate && (
          <fieldset
            id="registration-new-patient-fields"
            disabled={!applicationWritable("patients")}
            className="registration-new-fields"
            aria-label={ar ? "بيانات المريض" : "Patient Details"}
          >
            <PatientRegistrationFields
              values={patientFields}
              contacts={patientContacts}
              onChange={patientEdited}
              referenceDay={queueDay.data?.day}
              genderChoices
            />
          </fieldset>
        )}
        {!showPatientLookup && !editingBooking && patientIdentity}
        {bookingConflict &&
          bookingConflict.patientId === draft.context.patientId &&
          bookingConflict.mode === mode &&
          !pinned &&
          c.booking &&
          !receptionAccessPending && (
            <RegistrationBookingConflict
              key={bookingConflict.patientId + mode + bookingConflict.seq}
              patientId={bookingConflict.patientId}
              mode={mode}
              code={bookingConflict.code}
              day={bookingConflict.day}
            />
          )}
        {editingBooking ? (
          <ReceptionBookingEditFields
            recorded={pinned}
            existingDay={receptionAppointmentDay(appointment!)}
            types={types}
            values={{
              ...fields,
              visitType,
              priority,
              day: bookingDay,
              source: registrationSource,
              doctorNote: fields.doctorNote ?? pinned?.doctorNote ?? "",
            }}
            onChange={edited}
          />
        ) : (
          !patientOnly &&
          !visit && (
            <section className="registration-visit-section" data-mode={mode}>
              {creating && (
                <div className="registration-section-heading">
                  <h3>
                    <CalendarDays size={20} aria-hidden="true" />
                    {ar ? "تفاصيل الزيارة" : "Visit Details"}
                  </h3>
                </div>
              )}
              <div className="row-actions registration-mode-choice">
                {c.visitCreate && !requestLinked && (
                  <button
                    type="button"
                    disabled={!!uncertain || busy || !!pinned || registered}
                    data-tooltip={(!pinned && directBlocked) || undefined}
                    aria-description={(!pinned && directBlocked) || undefined}
                    aria-pressed={mode === "arrival"}
                    onClick={() => setMode("arrival")}
                  >
                    <CalendarDays size={17} aria-hidden="true" />
                    {ar ? "تسجيل زيارة" : "Register Visit"}
                  </button>
                )}
                {c.bookingCreate && (
                  <button
                    type="button"
                    disabled={
                      !!uncertain ||
                      busy ||
                      (!!pinned && !editingBooking) ||
                      registered
                    }
                    data-tooltip={
                      (!editingBooking && !guardianRequest && bookingBlocked) ||
                      undefined
                    }
                    aria-description={
                      (!editingBooking && !guardianRequest && bookingBlocked) ||
                      undefined
                    }
                    aria-pressed={mode === "booking"}
                    onClick={() => setMode("booking")}
                  >
                    <CalendarClock size={17} aria-hidden="true" />
                    {ar ? "حجز زيارة" : "Book Visit"}
                  </button>
                )}
              </div>
              {allowed && !editing && !registered && (
                <fieldset
                  className="form-grid registration-visit-fields"
                  disabled={
                    !applicationWritable(
                      mode === "booking" ? "appointments" : "visits",
                    )
                  }
                >
                  <label>
                    <span>
                      {t("visitType")}
                      <RequiredMark />
                    </span>
                    <select
                      aria-label={t("visitType")}
                      aria-required="true"
                      value={visitType}
                      disabled={!!pinned && !editingBooking}
                      onChange={(e) => edited({ visitType: e.target.value })}
                    >
                      {unavailableVisitType && (
                        <option value={unavailableVisitType.id} disabled>
                          {unavailableVisitType.label}
                        </option>
                      )}
                      {visitTypeChoices.map((type) => (
                        <option key={type.id} value={type.id}>
                          {visitTypeChoiceLabel(type, ar)}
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
                        <option
                          key={v}
                          value={v}
                          disabled={
                            v === "urgent" &&
                            !!urgentBlocked &&
                            priority !== "urgent"
                          }
                        >
                          {receptionLabel(v, lang)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {mode === "booking" ? (
                    <>
                      <HolidayDateField
                        action={
                          guardianRequest
                            ? "bookingApproval"
                            : followupRequest
                              ? "followupBooking"
                              : "receptionBooking"
                        }
                        label={t("date")}
                        required
                        min={today}
                        value={bookingDay}
                        onChange={(day) => edited({ day })}
                      />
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
                        : "Registration / Booking Source"}
                      <RequiredMark />
                    </span>
                    <RegistrationSourceSelect
                      showPlaceholder={false}
                      label={
                        ar
                          ? "مصدر التسجيل / الحجز"
                          : "Registration / Booking Source"
                      }
                      value={registrationSource}
                      current={
                        guardianRequest
                          ? "guardian"
                          : attemptedSource || pinned?.source
                      }
                      disabled={!!guardianRequest}
                      onChange={(source) => edited({ source })}
                    />
                  </label>
                  <label className="field wide registration-notes-field">
                    <span>{ar ? "ملاحظات" : "Organizational Notes"}</span>
                    <textarea
                      aria-label={ar ? "ملاحظات" : "Organizational Notes"}
                      rows={2}
                      placeholder={
                        ar
                          ? "ملاحظات تنظيمية للزيارة"
                          : "Organizational visit notes"
                      }
                      value={fields.notes ?? pinned?.notes ?? ""}
                      onChange={(e) => edited({ notes: e.target.value })}
                    />
                  </label>
                  <label className="field wide registration-doctor-note-field">
                    <span>{ar ? "ملاحظة للطبيب" : "Note to Doctor"}</span>
                    <textarea
                      placeholder={fieldPlaceholder(
                        ar ? "ملاحظة للطبيب" : "Note to doctor",
                        "textarea",
                      )}
                      aria-label={ar ? "ملاحظة للطبيب" : "Note to Doctor"}
                      rows={1}
                      value={fields.doctorNote ?? pinned?.doctorNote ?? ""}
                      onChange={(e) => edited({ doctorNote: e.target.value })}
                    />
                  </label>
                  <div className="registration-payment wide">
                    <div
                      className="registration-visit-price"
                      role="status"
                      aria-label={ar ? "سعر الكشف" : "Consultation Fee"}
                    >
                      <span>{ar ? "سعر الكشف" : "Consultation Fee"}</span>
                      <strong>
                        {typeof feeMinor === "number" &&
                        Number.isFinite(feeMinor)
                          ? money(feeMinor, lang)
                          : "—"}
                      </strong>
                    </div>
                    <VisitPaymentChoice
                      mode={paymentMode}
                      transferType={paymentSubmethod}
                      recorded={pinned}
                      onModeChange={(paymentMode, transferType) =>
                        edited({
                          paymentMode,
                          transferType: transferType || "",
                        })
                      }
                    />
                  </div>
                </fieldset>
              )}
            </section>
          )
        )}
        {!patientOnly && !visit && !registered && !editingBooking && (
          <details className="registration-intake-details">
            <summary>
              {mode === "booking"
                ? ar
                  ? "الشكوى الرئيسية"
                  : "Chief Complaint"
                : ar
                  ? "الشكوى والقياسات"
                  : "Complaint and Measurements"}
              <span className="reception-dialog-pill pending">
                {ar ? "يمكن استكمالها لاحقًا" : "Can be completed later"}
              </span>
            </summary>
            {intakeCreate ? (
              <fieldset
                className="reception-dialog-fields"
                disabled={!applicationWritable("intake")}
              >
                <label className="field wide registration-complaint-field">
                  <span>
                    {ar ? "الشكوى الرئيسية" : "Chief Complaint"}
                    <RequiredMark
                      required={
                        mode === "arrival" &&
                        requiredMeasurements.has("chiefComplaint")
                      }
                    />
                  </span>
                  <textarea
                    rows={3}
                    aria-label={ar ? "الشكوى الرئيسية" : "Chief Complaint"}
                    aria-required={
                      (mode === "arrival" &&
                        requiredMeasurements.has("chiefComplaint")) ||
                      undefined
                    }
                    placeholder={
                      ar
                        ? "الشكوى كما أفاد بها ولي الأمر"
                        : "Complaint as reported by the guardian"
                    }
                    value={
                      intakeFields.chiefComplaint ??
                      guardianRequest?.chiefComplaint ??
                      ""
                    }
                    onChange={(e) =>
                      intakeEdited({ chiefComplaint: e.target.value })
                    }
                  />
                  {requiredMeasurements.has("chiefComplaint") &&
                    mode === "arrival" && (
                      <small>
                        {ar ? "مطلوب للدخول" : "Required for Entry"}
                      </small>
                    )}
                </label>
                {mode === "arrival" && (
                  <>
                    {intakeSettings.error && (
                      <p className="wide" role="alert">
                        {ar
                          ? "تعذر تحميل إعدادات القياسات."
                          : "Could not load measurement settings."}{" "}
                        <button type="button" onClick={intakeSettings.reload}>
                          {ar ? "إعادة المحاولة" : "Retry"}
                        </button>
                      </p>
                    )}
                    {measurementFields.map((measurement) => (
                      <MeasurementInputGroup
                        key={measurement.key}
                        measurement={measurement}
                        posture={intakeFields.posture}
                        onPostureChange={(posture) => intakeEdited({ posture })}
                        linkedValues={intakeFields}
                        onLinkedValueChange={(name, value) =>
                          intakeEdited({ [name]: value })
                        }
                      >
                        <MeasurementFieldInput
                          field={measurement}
                          requiredIndicator={requiredMeasurements.has(
                            measurement.key,
                          )}
                          value={intakeFields[measurement.key] ?? ""}
                          onValueChange={(value) =>
                            intakeEdited({
                              [measurement.key]: value,
                            })
                          }
                          warning={
                            measurement.key === "bmi"
                              ? registrationBmiWarning
                              : undefined
                          }
                          help={
                            requiredMeasurements.has(measurement.key)
                              ? ar
                                ? "مطلوب للدخول"
                                : "Required for entry"
                              : ar
                                ? "اختياري"
                                : "Optional"
                          }
                        />
                      </MeasurementInputGroup>
                    ))}
                  </>
                )}
              </fieldset>
            ) : guardianRequest?.chiefComplaint ? (
              // The guardian's own words stay readable to the colleague
              // completing the request; editing them needs intake rights.
              <p className="registration-guardian-complaint">
                {guardianRequest.chiefComplaint}
              </p>
            ) : (
              <p className="muted">
                {mode === "booking"
                  ? ar
                    ? "استكمال الشكوى بواسطة حساب مخوّل بالتجهيز"
                    : "An authorized intake colleague can complete the complaint"
                  : ar
                    ? "استكمال الشكوى والقياسات بواسطة حساب مخوّل بالتجهيز"
                    : "An authorized intake colleague can complete complaint and measurements"}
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
                {ar ? "تحديد وقت التسجيل" : "Choose Registration Time"}
              </summary>
              <HolidayDateTimeField
                action="directVisit"
                label={t("time")}
                value={fields.slotAt || ""}
                onChange={(slotAt) => edited({ slotAt })}
              />
              <small>
                {ar
                  ? "يُسجّل وقت الخادم تلقائيًا عند تركه فارغًا"
                  : "Uses the server time automatically when left blank"}
              </small>
              <HolidayNotice
                action="directVisit"
                day={String(fields.slotAt || "").slice(0, 10)}
              />
            </details>
          )}
      </fieldset>
      {registered && mode === "arrival" && (c.intakeRead || c.clinicalRead) && (
        <details className="registration-intake-details">
          <summary>
            {ar ? "الشكوى والقياسات" : "Complaint and Measurements"}
          </summary>
          <VisitIntake visitId={draft.context.visitId} draftKey={key} />
        </details>
      )}
      {pinned &&
        !editingBooking &&
        error &&
        !uncertain &&
        (c.queueManage || (c.booking && (editingBooking || c.visitCreate))) && (
          <button
            disabled={busy || receptionAccessPending}
            onClick={() => void reviewAppointment()}
          >
            {ar ? "مراجعة آخر بيانات الموعد" : "Review Latest Appointment"}
          </button>
        )}
      {review &&
        (c.queueManage || (c.booking && (editingBooking || c.visitCreate))) && (
          <div className="callout" role="status">
            <p>
              {bookingDescription(review)} ·{" "}
              {visitTypeChoiceLabel(
                visitTypeChoicesFor(types, review).find(
                  (type) => type.id === review.visitType,
                ) || {},
                ar,
              )}{" "}
              · · {receptionLabel(review.priority, lang)} · {review.notes}
            </p>
            {review.doctorNote?.trim() && (
              <p className="registration-reviewed-doctor-note">
                {ar ? "ملاحظة للطبيب" : "Note to Doctor"}: {review.doctorNote}
              </p>
            )}
            <button
              onClick={() => {
                draft.sections[editingBooking ? "booking" : "arrival"] = {
                  ...fields,
                  ...(!editingBooking
                    ? {
                        paymentMode: review.paymentMode || "later",
                        transferType: review.transferType || "",
                      }
                    : {}),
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
              {ar ? "راجعت بيانات الموعد" : "Use Reviewed Appointment"}
            </button>
          </div>
        )}
    </Modal>
  );
}

// Approval books the guardian's request with what reception reviewed in the
// form; untouched intake keeps the guardian's complaint without a staff write.
function guardianApprovalBody(request: BookingRequest, booking: Row): Row {
  return {
    version: request.version,
    reason: "",
    day: booking.day,
    visitType: booking.visitType,
    priority: booking.priority,
    notes: booking.notes,
    paymentMode: booking.paymentMode,
    ...(booking.transferType ? { transferType: booking.transferType } : {}),
    ...(booking.doctorNote !== undefined
      ? { doctorNote: booking.doctorNote }
      : {}),
    ...(booking.chiefComplaint !== undefined
      ? { chiefComplaint: booking.chiefComplaint }
      : {}),
  };
}

function bookingRequestAppointment(response: Row, ar: boolean): Row {
  if (response?.outcome === "approved" && response.appointment?.id)
    return response.appointment;
  throw new Error(
    ar
      ? "لم يُحجز الطلب؛ راجع حالته الحالية"
      : "The request was not booked; review its current status",
  );
}
