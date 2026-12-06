import type { Actor } from "../shared/api";
import { hasOperation, projectApplicationActor } from "../access/permissions";

/**
 * Staff accounts without managed application levels keep the shared guardian
 * inbox through their patient-facing grants (mirrors the server's
 * core.LegacyMessagingPermissions).
 */
const legacyMessagingPermissions = [
  "patients.read",
  "patients.register",
  "guardians.manage",
  "guardians.read",
  "clinical.read",
  "clinical.write",
  "appointments.manage",
  "appointments.read",
];

export function messagesScope(workRole: string | undefined) {
  return workRole === "clinician"
    ? "clinic/messages"
    : workRole === "assistant"
      ? "reception/messages"
      : "doctor/messages";
}

/** 0 none, 1 read the inbox, 2 and above reply. */
export function messagingLevel(actor: Actor | null, scope: string): number {
  if (!actor || actor.portal !== "staff") return 0;
  const projected = projectApplicationActor(actor, scope);
  if (projected?.applicationLevels)
    return projected.applicationLevels.messages || 0;
  if (
    hasOperation(projected, "messages.send") ||
    legacyMessagingPermissions.some((p) => hasOperation(projected, p))
  )
    return 2;
  return hasOperation(projected, "messages.read") ? 1 : 0;
}
