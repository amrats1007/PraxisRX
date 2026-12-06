import {
  hasOperation,
  projectApplicationActor,
  resourceAccess,
} from "../access/permissions";
import {
  CalendarPlus,
  CalendarDays,
  ClipboardList,
  ClipboardPlus,
  ContactRound,
  FileText,
  GitMerge,
  House,
  MessagesSquare,
  Settings,
  ShieldCheck,
  UsersRound,
  Stethoscope,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Actor } from "../shared/api";
import { messagingLevel } from "../messages/messages-access";
import { applicationScopeLevel } from "../access/system-role-permission-groups";
import { guardianPageAccess } from "../guardian/guardian-permissions";
import {
  receptionAliases,
  receptionCapabilities,
  receptionFinanceAccess,
  receptionTitles,
  patientFileAccess,
} from "../reception/reception-model";
import {
  administrationApplication,
  administrationApplicationPermissionId,
  legacyAdministrationApplication,
  visibleAdministrationApplications,
} from "../administration/administration-model";

// "clinician" is the combined clinic workspace. It is a workspace, not an
// account role: accounts keep their doctor or reception role.
export type StaffWorkspaceRole = "doctor" | "assistant" | "clinician" | "admin";
export type WorkRole = "doctor" | "assistant" | "clinician";
export type AccountWorkspaceRole = "doctor" | "assistant" | "admin";
export type WorkspaceSurface = "work" | "admin" | "guardian";
export type WorkspaceLocation = {
  surface: WorkspaceSurface;
  page: string;
  section?: string;
  workspace?: WorkRole;
};
export type WorkspaceItem = {
  id: string;
  icon: LucideIcon;
  permissions?: string[];
};

export function hasPermission(actor: Actor | null, permission: string) {
  return hasOperation(actor, permission);
}
export function workflowMode(actor: Actor | null) {
  return actor?.workflowMode === "combined" ? "combined" : "separate";
}
// Pages of the combined clinic workspace that come from the reception
// workspace keep reception behaviour.
const receptionScopedPages = new Set([
  "booking-requests",
  "guardian-portal",
  "patients",
  "patient-file",
  "patient-merge",
  "messages",
]);
// The combined clinical page shows the reception desk on its "desk" tab.
export function clinicianDeskSection(location: WorkspaceLocation) {
  return location.page === "clinical" && location.section === "desk";
}
// Existing doctor and reception components keep their own behaviour inside the
// combined workspace: each page runs as the workspace it comes from.
export function clinicianPageRole(
  location: WorkspaceLocation,
): "doctor" | "assistant" {
  return receptionScopedPages.has(location.page) ||
    clinicianDeskSection(location)
    ? "assistant"
    : "doctor";
}
export function staffWorkspaceRole(actor: Actor | null): AccountWorkspaceRole {
  if (actor?.workspaceRole) return actor.workspaceRole;
  if (
    actor?.permissions.includes("*") ||
    (hasPermission(actor, "users.manage") &&
      hasPermission(actor, "settings.manage"))
  )
    return "admin";
  return ["clinical.read", "clinical.write", "clinical.create"].some(
    (permission) => hasPermission(actor, permission),
  )
    ? "doctor"
    : "assistant";
}
const administrativePermissions = [
  "settings.manage",
  "users.manage",
  "reports.read",
  "printing.manage",
  "backup.manage",
];
export function canUseAdministration(actor: Actor | null) {
  if (actor?.applicationLevels)
    return visibleAdministrationApplications(actor).length > 0;
  return (
    actor?.portal === "staff" &&
    administrativePermissions.some((p) => resourceAccess(actor, p))
  );
}
const clinical: WorkspaceItem[] = [
  {
    id: "clinical",
    icon: ClipboardPlus,
    permissions: ["clinical.read", "clinical.write"],
  },
];
const guardian: WorkspaceItem[] = [
  { id: "home", icon: House },
  { id: "children", icon: Users },
  { id: "appointments", icon: CalendarDays },
  { id: "visits", icon: ClipboardList },
  { id: "records", icon: Stethoscope },
  { id: "messages", icon: MessagesSquare },
  { id: "documents", icon: FileText },
  { id: "finance", icon: Wallet },
  { id: "profile", icon: Settings },
];
function receptionNavigation(
  actor: Actor | null,
  workspace: "reception" | "clinic" = "reception",
): WorkspaceItem[] {
  const scoped = (page: string) =>
    projectApplicationActor(actor, `${workspace}/${page}`);
  // In the clinic workspace the clinical application hosts the desk.
  const deskActor = scoped(workspace === "clinic" ? "clinical" : "reception");
  const c = receptionCapabilities(deskActor);
  const booking = receptionCapabilities(scoped("booking-requests"));
  const registry = receptionCapabilities(scoped("patients"));
  const merge = receptionCapabilities(scoped("patient-merge"));
  const guardianPortal = scoped("guardian-portal");
  const portalBooking = receptionCapabilities(guardianPortal);
  const desk =
    c.queueRead ||
    c.booking ||
    c.intakeRead ||
    c.resultsRead ||
    c.resultsCreate ||
    c.registryWrite ||
    c.registryCreate ||
    receptionFinanceAccess(deskActor);
  const items: WorkspaceItem[] = [
    ...(desk ? [{ id: "reception", icon: CalendarPlus }] : []),
    ...(booking.booking || booking.review
      ? [{ id: "booking-requests", icon: ClipboardList }]
      : []),
    ...(resourceAccess(guardianPortal, "guardians.manage") ||
    portalBooking.booking ||
    portalBooking.review
      ? [{ id: "guardian-portal", icon: UsersRound }]
      : []),
    ...(registry.registryRead ? [{ id: "patients", icon: Users }] : []),
    ...(patientFileAccess(scoped("patient-file"))
      ? [{ id: "patient-file", icon: ContactRound }]
      : []),
    ...(merge.registryRead && merge.merge
      ? [{ id: "patient-merge", icon: GitMerge }]
      : []),
    ...(messagingLevel(actor, `${workspace}/messages`) > 0
      ? [{ id: "messages", icon: MessagesSquare }]
      : []),
  ];
  return [{ id: "dashboard", icon: House }, ...items];
}
// The clinic workspace's applications come from the role's clinic workspace
// grants, independent of its doctor and reception workspaces.
function clinicianNavigation(actor: Actor | null): WorkspaceItem[] {
  const navigation = receptionNavigation(actor, "clinic");
  const reception = navigation.filter(
    (item) => item.id !== "dashboard" && item.id !== "reception",
  );
  // The clinical application hosts the desk and the examination.
  const examination =
    granted(projectApplicationActor(actor, "clinic/clinical"), clinical)
      .length > 0;
  const desk = navigation.some((item) => item.id === "reception");
  return [
    { id: "dashboard", icon: House },
    ...(examination || desk ? clinical : []),
    ...reception,
  ];
}
function granted(actor: Actor | null, items: WorkspaceItem[]) {
  return items.filter(
    (item) =>
      !item.permissions ||
      item.permissions.some((p) => resourceAccess(actor, p)),
  );
}
export function administratorWorkspaces(actor: Actor | null): WorkRole[] {
  if (actor?.portal !== "staff" || staffWorkspaceRole(actor) !== "admin")
    return [];
  if (workflowMode(actor) === "combined")
    return clinicianNavigation(actor).length > 1 ? ["clinician"] : [];
  const result: WorkRole[] = [];
  if (workspaceNavigation(actor, "work", "doctor").length > 1)
    result.push("doctor");
  if (receptionNavigation(actor).length > 1) result.push("assistant");
  return result;
}
// In the separate workflow, a scoped role may only grant applications in the
// other workspace. Follow those grants if its preferred workspace is empty.
export function defaultWorkspaceRole(actor: Actor | null): StaffWorkspaceRole {
  const role = staffWorkspaceRole(actor);
  if (role === "admin" || actor?.portal !== "staff") return role;
  if (workflowMode(actor) === "combined") return "clinician";
  if (!actor.applicationScopesConfigured) return role;

  const granted = new Set(
    Object.entries(actor.applicationScopes || {})
      .filter(([, levels]) => applicationScopeLevel(levels) > 0)
      .map(([scope]) => scope.split("/")[0]),
  );
  if (role === "doctor" && !granted.has("doctor") && granted.has("reception"))
    return "assistant";
  if (role === "assistant" && !granted.has("reception") && granted.has("doctor"))
    return "doctor";
  return role;
}
export function activeWorkspaceRole(
  actor: Actor | null,
  location: WorkspaceLocation,
): StaffWorkspaceRole {
  return location.surface === "work" &&
    location.workspace &&
    administratorWorkspaces(actor).includes(location.workspace)
    ? location.workspace
    : defaultWorkspaceRole(actor);
}
export function workspaceNavigation(
  actor: Actor | null,
  surface: WorkspaceSurface,
  workRole = defaultWorkspaceRole(actor),
): WorkspaceItem[] {
  if (actor?.portal === "guardian")
    return guardian.filter((item) => guardianPageAccess(actor, item.id));
  if (surface === "admin")
    return canUseAdministration(actor) || staffWorkspaceRole(actor) === "admin"
      ? [
          { id: "administration", icon: ShieldCheck },
          ...visibleAdministrationApplications(actor).map((application) => ({
            id: application.id,
            icon: application.icon,
          })),
        ]
      : [];
  if (workRole === "admin") return [];
  if (workRole === "clinician") return clinicianNavigation(actor);
  if (workRole === "assistant") return receptionNavigation(actor);
  return [
    { id: "dashboard", icon: House },
    ...granted(projectApplicationActor(actor, "doctor/clinical"), clinical),
    ...(receptionCapabilities(projectApplicationActor(actor, "doctor/patients"))
      .registryRead
      ? [{ id: "patients", icon: Users }]
      : []),
    ...(patientFileAccess(projectApplicationActor(actor, "doctor/patient-file"))
      ? [{ id: "patient-file", icon: ContactRound }]
      : []),
    ...(messagingLevel(actor, "doctor/messages") > 0
      ? [{ id: "messages", icon: MessagesSquare }]
      : []),
  ];
}
export function readWorkspaceLocation(): WorkspaceLocation {
  const path = window.location.pathname.split("/").filter(Boolean);
  const query = new URLSearchParams(window.location.search);
  const section = query.get("section") || undefined;
  const requested = query.get("workspace");
  const workspace: WorkRole | undefined =
    requested === "doctor"
      ? "doctor"
      : requested === "reception"
        ? "assistant"
        : requested === "clinic"
          ? "clinician"
          : undefined;
  if (path[0] === "guardian")
    return { surface: "guardian", page: path[1] || "home" };
  if (path[1] === "admin")
    return { surface: "admin", page: path[2] || "administration", section };
  if (["settings", "reports", "collections"].includes(path[1]))
    return { surface: "admin", page: path[1], section };
  return {
    surface: "work",
    page: path[1] || "dashboard",
    section,
    ...(workspace ? { workspace } : {}),
  };
}
export function resolveWorkspaceLocation(
  actor: Actor,
  location: WorkspaceLocation,
): WorkspaceLocation {
  const available = administratorWorkspaces(actor);
  const preferred = workflowMode(actor) === "combined" ? "clinician" : "doctor";
  const workspace =
    location.surface !== "work"
      ? undefined
      : location.workspace && available.includes(location.workspace)
        ? location.workspace
        : !location.workspace && available.includes(preferred)
          ? preferred
          : undefined;
  const workRole = workspace || defaultWorkspaceRole(actor);
  const surface: WorkspaceSurface =
    actor.portal === "guardian"
      ? "guardian"
      : staffWorkspaceRole(actor) === "admin" && !workspace
        ? "admin"
        : location.surface === "admin" && canUseAdministration(actor)
          ? "admin"
          : "work";
  const nav = workspaceNavigation(actor, surface, workRole);
  const legacy =
    surface === "admin"
      ? legacyAdministrationApplication(location.page, location.section)
      : undefined;
  const reception = surface === "work" && workRole === "assistant";
  const caps = receptionCapabilities(
    projectApplicationActor(actor, "reception/reception"),
  );
  const alias = reception ? receptionAliases[location.page] : undefined;
  const requested =
    location.page === "settings" && !location.section && surface === "admin"
      ? visibleAdministrationApplications(actor).find(
          (application) => application.group !== "reports",
        )?.id || "administration"
      : legacy?.page || alias?.page || location.page;
  const page = nav.some((item) => item.id === requested)
    ? requested
    : nav[0]?.id || "dashboard";
  const application =
    surface === "admin" ? administrationApplication(page) : undefined;
  const requestedSection = legacy ? legacy.section : location.section;
  const section = application?.sections.some(
    (item) => item.id === requestedSection,
  )
    ? requestedSection
    : undefined;
  let receptionSection =
    reception && page === "reception"
      ? alias?.section || location.section
      : undefined;
  if (reception && page === "reception" && !receptionSection) {
    if (location.page === "queue" && caps.intakeRead && caps.registryRead)
      receptionSection = "intake";
    else if (!caps.queueRead && !caps.booking)
      receptionSection = caps.intakeRead
        ? "intake"
        : caps.resultsRead
          ? "results"
          : undefined;
  }
  if (
    (receptionSection === "intake" && !caps.intakeRead) ||
    (receptionSection === "results" &&
      !caps.resultsRead &&
      !caps.resultsCreate) ||
    (receptionSection && !["intake", "results"].includes(receptionSection))
  )
    receptionSection = undefined;
  // The combined clinical page keeps its tab; other work pages have none.
  const clinicianSection =
    surface === "work" &&
    workRole === "clinician" &&
    page === "clinical" &&
    location.section === "desk"
      ? "desk"
      : undefined;
  const resolvedSection = reception
    ? receptionSection
    : clinicianSection || section;
  return {
    surface,
    page,
    ...(surface === "work" && workspace ? { workspace } : {}),
    ...(resolvedSection ? { section: resolvedSection } : {}),
  };
}
export function workspacePath(location: WorkspaceLocation) {
  const base =
    location.surface === "guardian"
      ? "/guardian/"
      : location.surface === "admin"
        ? "/staff/admin/"
        : "/staff/";
  const path =
    location.page === "administration" ? "/staff/admin" : base + location.page;
  const query = new URLSearchParams();
  if (location.section) query.set("section", location.section);
  if (location.surface === "work" && location.workspace)
    query.set(
      "workspace",
      location.workspace === "doctor"
        ? "doctor"
        : location.workspace === "clinician"
          ? "clinic"
          : "reception",
    );
  return path + (query.size ? "?" + query.toString() : "");
}
export function workspaceApplicationScope(
  actor: Actor | null,
  location: WorkspaceLocation,
  workRole = activeWorkspaceRole(actor, location),
): string | null {
  if (actor?.portal !== "staff" || !actor.applicationScopesConfigured)
    return null;
  if (location.surface === "admin") {
    const application = administrationApplication(location.page);
    const section = application?.sections.find(
      (item) => item.id === location.section,
    );
    return application
      ? `administration/${section?.applicationId || administrationApplicationPermissionId(location.page)}`
      : null;
  }
  if (location.surface !== "work") return null;
  if (workRole === "clinician")
    // One clinic application covers the clinical page's desk and examination.
    return `clinic/${location.page}`;
  return `${workRole === "assistant" ? "reception" : "doctor"}/${location.page}`;
}
export function workspaceTitle(
  actor: Actor | null,
  surface: WorkspaceSurface,
  lang: "ar" | "en",
  workRole = defaultWorkspaceRole(actor),
) {
  if (surface === "guardian")
    return lang === "ar" ? "مساحة ولي الأمر" : "Guardian Workspace";
  if (surface === "admin")
    return lang === "ar" ? "مساحة الإدارة" : "Administration Workspace";
  if (workRole === "clinician")
    return lang === "ar" ? "مساحة العيادة" : "Clinic Workspace";
  return workRole === "doctor"
    ? lang === "ar"
      ? "مساحة الطبيب"
      : "Doctor Workspace"
    : lang === "ar"
      ? "مساحة الاستقبال"
      : "Reception Workspace";
}
export function workspacePageTitle(
  page: string,
  lang: "ar" | "en",
  translate: (key: string) => string,
  surface?: WorkspaceSurface,
) {
  if (surface === "guardian" && page === "appointments")
    return lang === "ar" ? "حجز زيارة" : "Book a Visit";
  if (receptionTitles[page])
    return receptionTitles[page][lang === "ar" ? 0 : 1];
  const application = administrationApplication(page);
  if (application) return application.title[lang === "ar" ? 0 : 1];
  const titles: Record<string, [string, string]> = {
    dashboard: ["الرئيسية", "Home"],
    home: ["الرئيسية", "Home"],
    administration: ["مساحة الإدارة", "Administration"],
    clinical: ["الكشف على المرضى", "Clinical Workspace"],
    collections: ["التحصيل والزيارات", "Collections and Visits"],
    documents: ["المستندات والتصدير", "Documents and Export"],
    messages: ["الرسائل", "Messages"],
  };
  return titles[page]?.[lang === "ar" ? 0 : 1] || translate(page);
}
