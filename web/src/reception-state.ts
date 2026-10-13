import type { MutableRefObject } from "react";
import type { Actor, Row } from "./api";
import type { ClinicalDraft } from "./ui";
import {
  receptionCapabilities,
  receptionFinanceAccess,
} from "./reception-model";
export type CommandAttempt = {
  idempotencyKey: string;
  path: string;
  method: string;
  body: Row;
  status: "pending" | "uncertain" | "confirmed";
  result?: any;
};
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
  const allowed: Record<string, boolean> = {
    patient: c.registryWrite,
    registration: c.queueManage || c.booking,
    booking: c.booking,
    intake: c.intake,
    payments: !!receptionFinanceAccess(actor),
    results: c.captureResults || c.uploadAttachments,
  };
  for (const [key, draft] of Object.entries(ref.current)) {
    if (!c.intake) delete draft.legacyIntake;
    for (const section of Object.keys(draft.sections))
      if (!allowed[section]) delete draft.sections[section];
    for (const [stage, attempt] of Object.entries(draft.attempts))
      if (!allowed[stage] && attempt.status !== "confirmed")
        delete draft.attempts[stage];
    if (
      !c.registryRead &&
      !c.queueRead &&
      !c.intake &&
      !c.booking &&
      !receptionFinanceAccess(actor) &&
      !c.captureResults
    )
      delete ref.current[key];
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
