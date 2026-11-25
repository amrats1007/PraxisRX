import { resourceAccess } from "./permissions";
import type { Actor } from "./api";
import {
  administrationApplications,
  administrationApplicationPermissionIds,
  type AdministrationApplication,
} from "./administration-catalog";
export * from "./administration-catalog";

export function normalizeApplicationSearch(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .trim();
}

export function administrationApplicationAllowed(
  actor: Actor | null,
  application: AdministrationApplication,
) {
  if (actor?.applicationLevels)
    return (
      actor.portal === "staff" &&
      administrationApplicationPermissionIds(application.id).some(
        (id) => (actor.applicationLevels?.[id] || 0) >= 1,
      )
    );
  const has = (permission: string) => resourceAccess(actor, permission);
  return (
    actor?.portal === "staff" &&
    application.permissions.some(has) &&
    (application.allPermissions || []).every(has)
  );
}
export function visibleAdministrationApplications(actor: Actor | null) {
  return administrationApplications.filter((application) =>
    administrationApplicationAllowed(actor, application),
  );
}

// Preserve bookmarks to the former grouped pages without exposing unrelated sections.
export function legacyAdministrationApplication(
  page: string,
  section?: string,
): { page: string; section?: string } | undefined {
  if (page === "daily-capacity")
    return { page: "booking-capacity", section: "daily" };
  if (page === "portal-capacity")
    return { page: "booking-capacity", section: "portal" };
  if (page === "administrators") return { page: "team", section };
  if (["growth-references", "growth-metrics"].includes(page))
    return { page: "vitals" };
  if (page === "reports") return { page: "report-visits" };
  if (page !== "settings") return undefined;
  const settings: Record<string, string> = {
    clinic: "clinic",
    schedule: "hours",
    vitals: "vitals",
    clinicalMasterData: "medications",
    users: "team",
    policies: "policies",
    printing: "print-templates",
    growth: "vitals",
    backup: "backups-local",
  };
  return { page: settings[section || ""] || "administration" };
}
