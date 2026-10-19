import type { MutableRefObject } from "react";
import type { Actor, Row } from "./api";
import type { ClinicalDraft } from "./ui";
import { receptionCapabilities, patientFileAccess } from "./reception-model";
export type CommandAttempt = {
  idempotencyKey: string;
  path: string;
  method: string;
  body: Row;
  status: "pending" | "uncertain" | "confirmed";
  result?: any;
  headers?: Record<string, string>;
};
export type ReceptionCommandStage =
  | "patient.create"
  | "patient.update"
  | "patient.merge"
  | "chat.create"
  | "chat.message"
  | "appointment.book"
  | "appointment.update"
  | "appointment.cancel"
  | "appointment.swap"
  | "appointment.reorder"
  | "appointment.restore"
  | "task.book"
  | "booking_request.approve"
  | "booking_request.reject"
  | "booking_request.cancel"
  | "visit.arrive"
  | "visit.registration.financial"
  | "visit.payment-choice"
  | "visit.registration"
  | "visit.carry"
  | "visit.exit"
  | "visit.queue"
  | "visit.cancel"
  | "visit.restore"
  | "visit.room"
  | "register.manage"
  | "payment.allocate"
  | "transfer.report"
  | "result.restrict"
  | "result.review.visibility"
  | "result.review"
  | "result.correct"
  | "result.upload"
  | "external.upload"
  | "visit.intake.manual"
  | "visit.intake"
  | "payment.record"
  | "payment.verify"
  | "refund.request"
  | "result.capture"
  | "attachment.upload";
export function receptionCommandPermissions(
  actor: Actor,
): Record<ReceptionCommandStage, boolean> {
  const c = receptionCapabilities(actor);
  const can = (permission: string) =>
    actor.portal === "staff" &&
    actor.permissions.some((value) => value === "*" || value === permission);
  return {
    "patient.create": c.registryCreate,
    "patient.update": c.registryWrite && c.registryRead,
    "patient.merge": c.merge && c.registryRead,
    "chat.create": can("chat.create") && c.registryRead,
    "chat.message": can("chat.create"),
    "appointment.book": c.bookingCreate,
    "appointment.update": can("appointments.manage"),
    "appointment.cancel": c.bookingDelete,
    "appointment.swap": can("appointments.manage"),
    "appointment.reorder": can("appointments.manage"),
    "appointment.restore": can("appointments.manage"),
    "task.book": can("tasks.manage") && c.bookingCreate,
    "booking_request.approve": c.review && c.bookingCreate,
    "booking_request.reject": c.review,
    "booking_request.cancel": c.bookingDelete,
    "visit.arrive": c.visitCreate,
    "visit.registration.financial": c.queueManage && c.recordPayment,
    "visit.registration": c.queueManage,
    "visit.payment-choice": c.queueManage,
    "visit.carry": c.queueManage,
    "visit.room": c.queueManage,
    "visit.exit": c.queueManage,
    "visit.queue": c.queueManage,
    "visit.cancel": c.visitDelete,
    "visit.restore": c.queueManage,
    "register.manage": c.recordPayment,
    "payment.allocate": c.recordPayment,
    "transfer.report": c.paymentCreate,
    "result.restrict":
      can("clinical.restrict") &&
      (can("clinical.read") || can("clinical.sign") || c.captureResults),
    "result.review.visibility":
      can("clinical.sign") && can("clinical.restrict"),
    "result.review": can("clinical.sign"),
    "result.correct": c.captureResults,
    "result.upload":
      c.uploadAttachments &&
      (c.captureResults ||
        c.resultsCreate ||
        can("clinical.write") ||
        can("clinical.create")),
    "external.upload":
      (c.captureResults || c.resultsCreate) && c.uploadAttachments,
    "visit.intake":
      (c.intake || can("clinical.read")) &&
      (c.intake ||
        can("clinical.create") ||
        can("clinical.write") ||
        can("clinical.delete")),
    "visit.intake.manual":
      c.intake ||
      can("clinical.create") ||
      can("clinical.write") ||
      can("clinical.delete"),
    "payment.record": c.paymentCreate,
    "payment.verify": c.verifyPayment,
    "refund.request": can("refunds.request"),
    "result.capture": c.resultsCreate,
    "attachment.upload": c.uploadAttachments,
  };
}
export type ReceptionDraft = {
  key: string;
  context: Row;
  completedStages: string[];
  versions: Record<string, number>;
  sections: Record<string, Row>;
  attempts: Record<string, CommandAttempt>;
  legacyIntake?: ClinicalDraft;
};
export function commandAttempt(
  previous: CommandAttempt | undefined,
  path: string,
  method: string,
  body: Row,
  headers?: Record<string, string>,
): CommandAttempt {
  const frozen = structuredClone(body);
  return previous &&
    previous.path === path &&
    previous.method === method &&
    JSON.stringify(previous.body) === JSON.stringify(frozen) &&
    JSON.stringify(previous.headers) === JSON.stringify(headers)
    ? previous
    : {
        idempotencyKey: crypto.randomUUID(),
        path,
        method,
        body: frozen,
        ...(headers ? { headers: structuredClone(headers) } : {}),
        status: "pending",
      };
}
export function sanitizeReceptionDrafts(
  ref: MutableRefObject<Record<string, ReceptionDraft>>,
  actor: Actor,
) {
  const c = receptionCapabilities(actor);
  const commands = receptionCommandPermissions(actor);
  const sections: Record<string, boolean> = {
    patient: commands["patient.create"],
    patientEdit: commands["patient.update"],
    booking: commands["appointment.book"],
    appointmentCancel: commands["appointment.cancel"],
    appointmentSwap: commands["appointment.swap"],
    appointmentReorder: commands["appointment.reorder"],
    appointmentRestore: commands["appointment.restore"],
    requestReview: c.review || c.bookingDelete,
    taskReview: c.tasks,
    taskFilters: c.tasks,
    taskCompletion: c.tasks,
    fileContext: patientFileAccess(actor),
    mergeSelection: commands["patient.merge"],
    mergeFields: commands["patient.merge"],
    mergeReview: commands["patient.merge"],
    familySelection: c.messaging && c.registryRead,
    familyThread: c.messaging,
    messageCreate: commands["chat.create"],
    messageDraft: c.messaging,
    taskBooking: commands["task.book"],
    requestApproval: commands["booking_request.approve"],
    requestDisposition: c.review || c.bookingDelete,
    arrival: commands["visit.arrive"],
    registrationFinancial: commands["visit.registration.financial"],
    registration: commands["visit.registration"],
    paymentChoice: commands["visit.payment-choice"],
    carry: commands["visit.carry"],
    room: commands["visit.room"],
    exit: commands["visit.exit"],
    queue: commands["visit.queue"],
    cancel: commands["visit.cancel"],
    restore: commands["visit.restore"],
    register: commands["register.manage"],
    allocation: commands["payment.allocate"],
    transferReport: commands["transfer.report"],
    resultRestriction: commands["result.restrict"],
    resultReviewVisibility: commands["result.review.visibility"],
    resultReview: commands["result.review"],
    externalUpload: commands["external.upload"],
    intake: commands["visit.intake"],
    intakeManual: commands["visit.intake.manual"],
    paymentRecord: commands["payment.record"],
    paymentVerify: commands["payment.verify"],
    refundRequest: commands["refund.request"],
    results: commands["result.capture"],
    attachments: commands["attachment.upload"],
  };
  const retainContext =
    patientFileAccess(actor) ||
    canRetainClinical(actor) ||
    c.registryRead ||
    c.queueRead ||
    c.intake ||
    c.booking ||
    c.review ||
    c.tasks ||
    c.registryWrite ||
    c.recordPayment ||
    c.verifyPayment ||
    commands["refund.request"] ||
    c.captureResults ||
    c.uploadAttachments;
  for (const [key, draft] of Object.entries(ref.current)) {
    if (!retainContext) {
      delete ref.current[key];
      continue;
    }
    if (!c.intake) delete draft.legacyIntake;
    for (const section of Object.keys(draft.sections))
      if (!Object.hasOwn(sections, section) || !sections[section])
        delete draft.sections[section];
    // Unknown/combined stages fail closed; completion never grants payload rights.
    for (const stage of Object.keys(draft.attempts))
      if (
        !Object.hasOwn(commands, stage) ||
        !commands[stage as ReceptionCommandStage] ||
        (!(c.intake || c.clinicalRead) &&
          stage !== "visit.intake.manual" &&
          /^visit\./.test(stage) &&
          [draft.attempts[stage].body, draft.attempts[stage].result].some(
            (payload) =>
              payload &&
              [
                "chiefComplaint",
                "chief_complaint",
                "observations",
                "observationHistory",
                "observation_history",
                "requirements",
              ].some((field) => Object.hasOwn(payload, field)),
          ))
      ) {
        // Keep only a payload-free review marker; regrant cannot safely infer the outcome.
        if (Object.hasOwn(commands, stage))
          draft.versions["reviewRequired:" + stage] = 1;
        delete draft.attempts[stage];
      }
    draft.context = Object.fromEntries(
      Object.entries(draft.context).filter(([name]) =>
        [
          "patientId",
          "canonicalPatientId",
          "patientName",
          "visitId",
          "appointmentId",
          "requestId",
          "taskId",
          "threadId",
          "guardianId",
        ].includes(name),
      ),
    );
    // completedStages/versions contain only completion identifiers/version numbers,
    // not command bodies/results; callers must review authoritative state on regrant.
  }
}
// Only the retained legacy intake component sees this ClinicalDraft adapter.
// The actual storage remains in receptionDrafts, separate from doctor drafts.
export function receptionIntakeDrafts(
  ref: MutableRefObject<Record<string, ReceptionDraft>>,
): MutableRefObject<Record<string, ClinicalDraft>> {
  const adapter = new Proxy({} as Record<string, ClinicalDraft>, {
    get: (_target, key: string) => ref.current[key]?.legacyIntake,
    set: (_target, key: string, value: ClinicalDraft) => {
      const [patientId, visitId] = key.split("|");
      const draft = ref.current[key] || {
        key,
        context: { patientId, visitId },
        completedStages: [],
        versions: {},
        sections: {},
        attempts: {},
      };
      draft.legacyIntake = value;
      ref.current[key] = draft;
      return true;
    },
    deleteProperty: (_target, key: string) => {
      if (ref.current[key]) delete ref.current[key].legacyIntake;
      return true;
    },
  });
  return { current: adapter };
}

function canRetainClinical(actor: Actor) {
  return (
    actor.portal === "staff" &&
    ["clinical.sign", "clinical.read", "clinical.write"].some(
      (p) => actor.permissions.includes(p) || actor.permissions.includes("*"),
    )
  );
}
