import type { MutableRefObject } from "react";
import type { Actor, Row } from "./api";
import type { ClinicalDraft } from "./ui";
import { receptionCapabilities } from "./reception-model";
export type CommandAttempt = {
  idempotencyKey: string;
  path: string;
  method: string;
  body: Row;
  status: "pending" | "uncertain" | "confirmed";
  result?: any;
};
export type ReceptionCommandStage =
  | "patient.create"
  | "patient.update"
  | "appointment.book"
  | "visit.arrive"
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
    "patient.create": c.registryWrite,
    "patient.update": c.registryWrite && c.registryRead,
    "appointment.book": c.booking,
    "visit.arrive": c.queueManage,
    "visit.intake": c.intake || can("clinical.write"),
    "payment.record": c.recordPayment,
    "payment.verify": c.verifyPayment,
    "refund.request": can("refunds.request"),
    "result.capture": c.captureResults,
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
): CommandAttempt {
  const frozen = structuredClone(body);
  return previous &&
    previous.path === path &&
    previous.method === method &&
    JSON.stringify(previous.body) === JSON.stringify(frozen)
    ? previous
    : {
        idempotencyKey: crypto.randomUUID(),
        path,
        method,
        body: frozen,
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
    arrival: commands["visit.arrive"],
    intake: commands["visit.intake"],
    paymentRecord: commands["payment.record"],
    paymentVerify: commands["payment.verify"],
    refundRequest: commands["refund.request"],
    results: commands["result.capture"],
    attachments: commands["attachment.upload"],
  };
  const retainContext =
    c.registryRead ||
    c.queueRead ||
    c.intake ||
    c.booking ||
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
        !commands[stage as ReceptionCommandStage]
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
