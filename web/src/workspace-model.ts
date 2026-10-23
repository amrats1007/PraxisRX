import { resourceAccess } from "./permissions";
import {
  CalendarPlus,
  CalendarDays,
  ClipboardList,
  ContactRound,
  GitMerge,
  House,
  MessageCircle,
  Settings,
  ShieldCheck,
  Stethoscope,
  Users,
  Wallet,
  ChartNoAxesCombined,
  type LucideIcon,
} from "lucide-react";
import type { Actor } from "./api";
import {
  receptionAliases,
  receptionCapabilities,
  receptionFinanceAccess,
  receptionTitles,
  patientFileAccess,
} from "./reception-model";
import {
  administrationApplication,
  legacyAdministrationApplication,
  visibleAdministrationApplications,
} from "./administration-model";

export type StaffWorkspaceRole = "doctor" | "assistant" | "admin";
export type WorkspaceSurface = "work" | "admin" | "guardian";
export type WorkspaceLocation = {
  surface: WorkspaceSurface;
  page: string;
  section?: string;
};
export type WorkspaceItem = {
  id: string;
  icon: LucideIcon;
  permissions?: string[];
};

export function hasPermission(actor: Actor | null, permission: string) {
  return !!actor?.permissions.some(
    (value) => value === "*" || value === permission,
  );
}
export function staffWorkspaceRole(actor: Actor | null): StaffWorkspaceRole {
  return (
    actor?.workspaceRole ||
    (resourceAccess(actor, "clinical.write") ||
    hasPermission(actor, "clinical.read")
      ? "doctor"
      : "assistant")
  );
}
const administrativePermissions = [
  "settings.manage",
  "users.manage",
  "reports.read",
  "printing.manage",
  "backup.manage",
  "refunds.approve",
  "refunds.execute",
  "stock.manage",
];
export function canUseAdministration(actor: Actor | null) {
  if (actor?.applicationLevels) return visibleAdministrationApplications(actor).length > 0;
  return (
    actor?.portal === "staff" &&
    administrativePermissions.some((p) => resourceAccess(actor, p))
  );
}
const clinical: WorkspaceItem[] = [
  {
    id: "clinical",
    icon: Stethoscope,
    permissions: ["clinical.read", "clinical.write"],
  },
];
const guardian: WorkspaceItem[] = [
  { id: "home", icon: House },
  { id: "children", icon: Users },
  { id: "appointments", icon: CalendarDays },
  { id: "records", icon: Stethoscope },
  { id: "finance", icon: Wallet },
  { id: "chat", icon: MessageCircle },
  { id: "profile", icon: Settings },
];
function receptionNavigation(actor: Actor | null): WorkspaceItem[] {
  const c = receptionCapabilities(actor);
  const desk =
    c.queueRead ||
    c.booking ||
    c.intakeRead ||
    c.resultsRead ||
    c.resultsCreate ||
    c.registryWrite ||
    c.registryCreate ||
    receptionFinanceAccess(actor);
  const items: WorkspaceItem[] = [
    ...(desk ? [{ id: "reception", icon: CalendarPlus }] : []),
    ...(c.booking || c.review
      ? [{ id: "booking-requests", icon: ClipboardList }]
      : []),
    ...(c.registryRead ? [{ id: "patients", icon: Users }] : []),
    ...(patientFileAccess(actor)
      ? [{ id: "patient-file", icon: ContactRound }]
      : []),
    ...(c.registryRead && c.merge
      ? [{ id: "patient-merge", icon: GitMerge }]
      : []),
  ];
  return [{ id: "dashboard", icon: House }, ...items];
}
function granted(actor: Actor | null, items: WorkspaceItem[]) {
  return items.filter(
    (item) =>
      !item.permissions ||
      item.permissions.some((p) => resourceAccess(actor, p)),
  );
}
export function workspaceNavigation(
  actor: Actor | null,
  surface: WorkspaceSurface,
): WorkspaceItem[] {
  if (actor?.portal === "guardian") return guardian;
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
  if (staffWorkspaceRole(actor) === "admin") return [];
  if (staffWorkspaceRole(actor) === "assistant")
    return receptionNavigation(actor);
  return [
    { id: "dashboard", icon: House },
    ...granted(actor, clinical),
    ...(patientFileAccess(actor)
      ? [{ id: "patient-file", icon: ContactRound }]
      : []),
    ...(hasPermission(actor, "reports.read")
      ? [{ id: "collections", icon: ChartNoAxesCombined }]
      : []),
  ];
}
export function readWorkspaceLocation(): WorkspaceLocation {
  const path = window.location.pathname.split("/").filter(Boolean);
  const section =
    new URLSearchParams(window.location.search).get("section") || undefined;
  if (path[0] === "guardian")
    return { surface: "guardian", page: path[1] || "home" };
  if (path[1] === "admin")
    return { surface: "admin", page: path[2] || "administration", section };
  if (["settings", "reports"].includes(path[1]))
    return { surface: "admin", page: path[1], section };
  return { surface: "work", page: path[1] || "dashboard", section };
}
export function resolveWorkspaceLocation(
  actor: Actor,
  location: WorkspaceLocation,
): WorkspaceLocation {
  const surface: WorkspaceSurface =
    actor.portal === "guardian"
      ? "guardian"
      : staffWorkspaceRole(actor) === "admin"
        ? "admin"
        : location.surface === "admin" && canUseAdministration(actor)
          ? "admin"
          : "work";
  const nav = workspaceNavigation(actor, surface);
  const legacy =
    surface === "admin"
      ? legacyAdministrationApplication(location.page, location.section)
      : undefined;
  const reception =
    surface === "work" && staffWorkspaceRole(actor) === "assistant";
  const caps = receptionCapabilities(actor);
  const alias = reception ? receptionAliases[location.page] : undefined;
  const requested =
    location.page === "settings" && !location.section && surface === "admin"
      ? visibleAdministrationApplications(actor).find(
          (application) =>
            !["finance", "stock", "reports"].includes(application.group),
        )?.id || "administration"
      : legacy?.page || alias?.page || location.page;
  const page = nav.some((item) => item.id === requested)
    ? requested
    : nav[0]?.id || "dashboard";
  const application =
    surface === "admin" ? administrationApplication(page) : undefined;
  const section =
    !legacy &&
    application?.sections.some((item) => item.id === location.section)
      ? location.section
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
  const resolvedSection = reception ? receptionSection : section;
  return {
    surface,
    page,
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
  return (
    path +
    (location.section ? "?section=" + encodeURIComponent(location.section) : "")
  );
}
export function workspaceTitle(
  actor: Actor | null,
  surface: WorkspaceSurface,
  lang: "ar" | "en",
) {
  if (surface === "guardian")
    return lang === "ar" ? "مساحة العائلة" : "Family workspace";
  if (surface === "admin")
    return lang === "ar" ? "مساحة الإدارة" : "Administration workspace";
  return staffWorkspaceRole(actor) === "doctor"
    ? lang === "ar"
      ? "مساحة الطبيب"
      : "Doctor workspace"
    : lang === "ar"
      ? "مساحة الاستقبال"
      : "Reception workspace";
}
export function workspacePageTitle(
  page: string,
  lang: "ar" | "en",
  translate: (key: string) => string,
) {
  if (receptionTitles[page])
    return receptionTitles[page][lang === "ar" ? 0 : 1];
  const application = administrationApplication(page);
  if (application) return application.title[lang === "ar" ? 0 : 1];
  const titles: Record<string, [string, string]> = {
    dashboard: ["الرئيسية", "Home"],
    home: ["الرئيسية", "Home"],
    administration: ["الإدارة", "Administration"],
    clinical: ["الكشف على المرضى", "Clinical workspace"],
    collections: ["التحصيل والزيارات", "Collections and visits"],
  };
  return titles[page]?.[lang === "ar" ? 0 : 1] || translate(page);
}
