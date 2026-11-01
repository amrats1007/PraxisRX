import type { ApplicationDefinition } from "./application-levels";
import {
  administrationApplications,
  administrationApplicationPermissionId,
} from "./administration-catalog";
import definitions from "../../internal/core/application_manifest.json" with { type: "json" };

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
    "chat",
    "payments",
    "charges",
    "refunds",
  ],
};
const conversations: WorkspaceApplication = {
  id: "chat",
  permissions: [
    "patients",
    "guardians",
    "chat",
    "attachments",
    "clinical",
    "visits",
  ],
};

const workspaces: WorkspaceDefinition[] = [
  {
    id: "doctor",
    nameAr: "مساحة الطبيب",
    nameEn: "Doctor workspace",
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
      conversations,
    ],
  },
  {
    id: "reception",
    nameAr: "مساحة الاستقبال",
    nameEn: "Reception workspace",
    applications: [
      {
        id: "reception",
        permissions: [
          "patients",
          "guardians",
          "chat",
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
        permissions: ["patients", "guardians", "visits"],
      },
      patientRegistry,
      patientFiles,
      { id: "patient-merge", permissions: ["patients", "guardians"] },
      conversations,
    ],
  },
  {
    id: "administration",
    nameAr: "مساحة الإدارة",
    nameEn: "Administration workspace",
  },
  { id: "family", nameAr: "مساحة العائلة", nameEn: "Family workspace" },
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

export function seedApplicationScopes(
  levels: Record<string, number>,
  saved?: Record<string, Record<string, number>>,
  configured = false,
) {
  return Object.fromEntries(
    Object.entries(applicationScopeResources).map(([scope, resources]) => [
      scope,
      Object.fromEntries(
        resources.map((id) => [
          id,
          saved?.[scope]?.[id] ?? (configured ? 0 : levels[id] || 0),
        ]),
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
    administrationApplications.map((app) =>
      administrationApplicationPermissionId(app.id),
    ),
  );
  catalog = catalog.filter(
    (permission) =>
      permission.id !== "chat" &&
      permission.id !== "guardian-chat" &&
      (permission.id.startsWith("guardian-") || current.has(permission.id)),
  );
  return workspaces
    .map((workspace) => {
      const title = ar ? workspace.nameAr : workspace.nameEn;
      const applications = (workspace.applications || [])
        .filter((app) => app.id !== "chat")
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
