import type { MutableRefObject } from "react";
import type { Actor, Row } from "./api";
import type { ClinicalDraft } from "./ui";
import { receptionCapabilities, patientFileAccess } from "./reception-model";
import { hasOperation } from "./permissions";
import {
  sameCommandAttempt,
  sealCommandAttempt,
  unresolvedCommandError,
  commandAttemptUnresolved,
} from "./command-attempt";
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
  | "appointment.book"
  | "appointment.update"
  | "appointment.cancel"
  | "appointment.swap"
  | "appointment.reorder"
  | "appointment.restore"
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
  | "visit.unarrive"
  | "visit.room"
  | "register.manage"
  | "payment.allocate"
  | "result.correct"
  | "result.upload"
  | "external.upload"
  | "visit.intake.manual"
  | "visit.intake"
  | "payment.record"
  | "refund.request"
  | "refund.execute"
  | "result.capture"
  | "attachment.upload";
export function receptionCommandPermissions(
  actor: Actor,
): Record<ReceptionCommandStage, boolean> {
  const c = receptionCapabilities(actor);
  const can = (permission: string) =>
    actor.portal === "staff" && hasOperation(actor, permission);
  return {
    "patient.create": c.registryCreate,
    "patient.update": c.registryWrite && c.registryRead,
    "patient.merge": c.merge && c.registryRead,
    "appointment.book": c.bookingCreate,
    "appointment.update": can("appointments.manage"),
    "appointment.cancel": c.bookingDelete,
    "appointment.swap": can("appointments.manage"),
    "appointment.reorder": can("appointments.manage"),
    "appointment.restore": can("appointments.manage"),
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
    "visit.unarrive": c.visitDelete,
    "register.manage": c.recordPayment,
    "payment.allocate": c.recordPayment,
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
    "refund.request": can("refunds.request"),
    "refund.execute": can("refunds.execute"),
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
  if (previous && sameCommandAttempt(previous, path, method, frozen, headers))
    return previous;
  if (previous && commandAttemptUnresolved(previous))
    throw unresolvedCommandError();
  const attempt: CommandAttempt = {
    idempotencyKey: crypto.randomUUID(),
    path,
    method,
    body: frozen,
    ...(headers ? { headers: structuredClone(headers) } : {}),
    status: "pending",
  };
  sealCommandAttempt(attempt);
  return attempt;
}
export function sanitizeReceptionDrafts(
  ref: MutableRefObject<Record<string, ReceptionDraft>>,
  actor: Actor,
) {
  if (actor.mustChangePassword) {
    ref.current = {};
    return;
  }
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
    fileContext: patientFileAccess(actor),
    mergeSelection: commands["patient.merge"],
    mergeFields: commands["patient.merge"],
    mergeReview: commands["patient.merge"],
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
    unarrive: commands["visit.unarrive"],
    register: commands["register.manage"],
    allocation: commands["payment.allocate"],
    externalUpload: commands["external.upload"],
    intake: commands["visit.intake"],
    intakeManual: commands["visit.intake.manual"],
    paymentRecord: commands["payment.record"],
    refundRequest: commands["refund.request"],
    refundExecution: commands["refund.execute"],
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
    c.registryWrite ||
    c.recordPayment ||
    commands["refund.request"] ||
    commands["refund.execute"] ||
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
    ["clinical.read", "clinical.write", "clinical.create"].some(
      (p) => actor.permissions.includes(p) || actor.permissions.includes("*"),
    )
  );
}
