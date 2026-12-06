import type { ApplicationDefinition } from "./application-levels";
import {
  administrationApplications,
  administrationApplicationPermissionIds,
} from "../administration/administration-catalog";
import definitions from "../../../internal/core/application_manifest.json" with { type: "json" };

type WorkspaceApplication = { id: string; permissions: readonly string[] };
type WorkspaceDefinition = {
  id: string;
  nameAr: string;
  nameEn: string;
  applications?: WorkspaceApplication[];
};

const patientRegistry: WorkspaceApplication = {
  id: "patients",
  permissions: ["patients", "guardians", "visits"],
};
const patientFiles: WorkspaceApplication = {
  id: "patient-file",
  permissions: [
    "patients",
    "guardians",
    "appointments",
    "visits",
    "intake",
    "clinical",
    "results",
    "attachments",
    "documents",
    "payments",
    "charges",
    "refunds",
  ],
};

const workspaces: WorkspaceDefinition[] = [
  {
    id: "doctor",
    nameAr: "مساحة الطبيب",
    nameEn: "Doctor Workspace",
    applications: [
      {
        id: "clinical",
        permissions: [
          "patients",
          "guardians",
          "appointments",
          "visits",
          "intake",
          "clinical",
          "results",
          "attachments",
          "documents",
        ],
      },
      patientRegistry,
      patientFiles,
      { id: "messages", permissions: ["messages"] },
    ],
  },
  {
    id: "reception",
    nameAr: "مساحة الاستقبال",
    nameEn: "Reception Workspace",
    applications: [
      {
        id: "reception",
        permissions: [
          "patients",
          "guardians",
          "appointments",
          "visits",
          "intake",
          "results",
          "clinical",
          "attachments",
          "payments",
          "charges",
          "refunds",
        ],
      },
      {
        id: "booking-requests",
        permissions: [
          "appointments",
          "patients",
          "guardians",
          "visits",
          "intake",
        ],
      },
      {
        id: "guardian-portal",
        permissions: [
          "patients",
          "guardians",
          "visits",
          "appointments",
          "intake",
        ],
      },
      patientRegistry,
      patientFiles,
      { id: "patient-merge", permissions: ["patients", "guardians"] },
      { id: "messages", permissions: ["messages"] },
    ],
  },
  {
    // The combined clinic workspace. Its clinical application hosts both the
    // reception desk and the examination.
    id: "clinic",
    nameAr: "مساحة العيادة",
    nameEn: "Clinic Workspace",
    applications: [
      { id: "clinical", permissions: patientFiles.permissions },
      {
        id: "booking-requests",
        permissions: [
          "appointments",
          "patients",
          "guardians",
          "visits",
          "intake",
        ],
      },
      {
        id: "guardian-portal",
        permissions: [
          "patients",
          "guardians",
          "visits",
          "appointments",
          "intake",
        ],
      },
      patientRegistry,
      patientFiles,
      { id: "patient-merge", permissions: ["patients", "guardians"] },
      { id: "messages", permissions: ["messages"] },
    ],
  },
  {
    id: "administration",
    nameAr: "مساحة الإدارة",
    nameEn: "Administration Workspace",
  },
  { id: "family", nameAr: "مساحة ولي الأمر", nameEn: "Guardian Workspace" },
];

export const operationalPermissions = new Set(
  workspaces.flatMap(
    (workspace) =>
      workspace.applications?.flatMap((app) => app.permissions) || [],
  ),
);

export const applicationScopeResources: Record<string, readonly string[]> =
  Object.fromEntries(
    workspaces.flatMap((workspace) =>
      (workspace.applications || []).map((app) => [
        `${workspace.id}/${app.id}`,
        app.permissions,
      ]),
    ),
  );

/** An application's single level; older per-resource grants keep the highest. */
export function applicationScopeLevel(
  levels: Record<string, number> | undefined,
) {
  return Math.max(0, ...Object.values(levels || {}));
}

/** Grants one level to every resource the application uses. */
export function uniformApplicationScope(scope: string, level: number) {
  return Object.fromEntries(
    (applicationScopeResources[scope] || []).map((id) => [id, level]),
  );
}

export function seedApplicationScopes(
  levels: Record<string, number>,
  saved?: Record<string, Record<string, number>>,
  configured = false,
) {
  return Object.fromEntries(
    Object.entries(applicationScopeResources).map(([scope, resources]) => [
      scope,
      uniformApplicationScope(
        scope,
        saved?.[scope]
          ? applicationScopeLevel(saved[scope])
          : // The clinic workspace is an explicit choice, never seeded.
            configured || scope.startsWith("clinic/")
            ? 0
            : applicationScopeLevel(
                Object.fromEntries(
                  resources.map((id) => [id, levels[id] || 0]),
                ),
              ),
      ),
    ]),
  );
}

export function systemRolePermissionGroups(
  catalog: ApplicationDefinition[],
  {
    ar,
    applicationTitle,
  }: { ar: boolean; applicationTitle: (id: string) => string },
) {
  const current = new Set(definitions.map((app) => app.id));
  const administration = new Set(
    administrationApplications.flatMap((app) =>
      administrationApplicationPermissionIds(app.id),
    ),
  );
  catalog = catalog.filter(
    (permission) =>
      permission.id.startsWith("guardian-") || current.has(permission.id),
  );
  return workspaces
    .map((workspace) => {
      const title = ar ? workspace.nameAr : workspace.nameEn;
      const applications = (workspace.applications || [])
        .map((app) => {
          const title = applicationTitle(app.id);
          return {
            id: app.id,
            title,
            permissions: catalog.filter((permission) =>
              app.permissions.includes(permission.id),
            ),
          };
        })
        .filter((app) => app.permissions.length > 0);
      const permissions = workspace.applications
        ? []
        : catalog.filter((permission) => {
            const family = permission.id.startsWith("guardian-");
            return workspace.id === "family"
              ? family
              : !family && administration.has(permission.id);
          });
      return { id: workspace.id, title, applications, permissions };
    })
    .filter(
      (workspace) =>
        workspace.applications.length > 0 || workspace.permissions.length > 0,
    );
}
