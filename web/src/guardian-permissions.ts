import type { Actor } from "./api";

export type GuardianFeature =
  | "guardian-children"
  | "guardian-appointments"
  | "guardian-records"
  | "guardian-documents"
  | "guardian-payments";

export function guardianFeatureAccess(
  actor: Actor | null,
  feature: GuardianFeature,
) {
  return (
    actor?.portal === "guardian" &&
    (!actor.applicationLevels || actor.applicationLevels[feature] === 1)
  );
}

const pageFeatures: Record<string, GuardianFeature> = {
  children: "guardian-children",
  appointments: "guardian-appointments",
  records: "guardian-records",
  documents: "guardian-documents",
  finance: "guardian-payments",
};

export function guardianPageAccess(actor: Actor | null, page: string) {
  return (
    actor?.portal === "guardian" &&
    (page === "home" ||
      page === "profile" ||
      (!!pageFeatures[page] &&
        guardianFeatureAccess(actor, pageFeatures[page])))
  );
}
