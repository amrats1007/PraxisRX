import type { Actor } from "./api";
import {
  applicationScopeResources,
  operationalPermissions,
} from "./system-role-permission-groups";

// Keep resource grant projection aligned with core.ProjectApplicationPermissions.
const scopedResourceGrants: Record<string, string[]> = {
  patients: [
    "patients.read",
    "patients.create",
    "patients.register|patients.merge",
    "patients.delete",
  ],
  guardians: [
    "guardians.read",
    "guardians.create",
    "guardians.manage",
    "guardians.delete",
  ],
  appointments: [
    "appointments.read",
    "appointments.create",
    "appointments.manage|appointments.review",
    "appointments.delete",
  ],
  visits: [
    "visits.read|queue.read",
    "visits.create",
    "visits.manage|queue.manage|visits.finish",
    "visits.delete",
  ],
  intake: [
    "visits.intake.read",
    "visits.intake.create",
    "visits.intake",
    "visits.intake.delete",
  ],
  clinical: [
    "clinical.read|records.read",
    "clinical.create",
    "clinical.write",
    "clinical.delete",
  ],
  results: [
    "results.read",
    "results.create",
    "results.capture",
    "results.delete",
  ],
  payments: [
    "payments.read",
    "payments.create",
    "payments.record",
    "payments.delete",
  ],
  charges: [
    "payments.read",
    "payments.create",
    "payments.record",
    "payments.delete",
  ],
  refunds: [
    "refunds.read",
    "refunds.request",
    "refunds.approve|refunds.execute",
    "refunds.delete",
  ],
  chat: ["chat.use", "chat.create", "chat.create", "chat.delete"],
  attachments: [
    "records.read",
    "attachments.upload",
    "attachments.upload",
    "attachments.delete",
  ],
  documents: [
    "records.read",
    "records.print",
    "records.print",
    "documents.delete",
  ],
};
const settingsResources = [
  "clinic",
  "hours",
  "visit-types",
  "registration-sources",
  "payment-methods",
  "daily-capacity",
  "portal-capacity",
  "security",
  "vitals",
  "growth-standards",
  "medications",
  "examination",
  "medical-history",
  "vaccinations",
  "diagnoses",
  "investigations",
  "policies",
  "notifications",
];
const administrationGrants: Record<string, string[]> = Object.fromEntries(
  settingsResources.map((id) => [
    id,
    ["settings.read", "settings.create", "settings.manage", "settings.delete"],
  ]),
);
for (const id of ["team", "administrators", "roles"])
  administrationGrants[id] = [
    "users.read",
    "users.create",
    "users.manage",
    "users.delete",
  ];
for (const id of ["backups-local", "backups-cloud", "recovery-package"])
  administrationGrants[id] = [
    "backup.read",
    "backup.create",
    "backup.manage",
    "backup.delete",
  ];
for (const id of [
  "report-visits",
  "report-queue",
  "report-finance",
  "report-clinical",
])
  administrationGrants[id] = ["reports.read"];
administrationGrants["print-templates"] = [
  "printing.read",
  "printing.create",
  "printing.manage",
  "printing.delete",
];
administrationGrants["system-health"] = [
  "settings.read",
  "",
  "settings.manage",
];
administrationGrants["backup-export"] = ["backup.read"];

export function projectApplicationActor(
  actor: Actor | null,
  scope: string | null,
): Actor | null {
  if (
    !actor ||
    actor.portal !== "staff" ||
    !actor.applicationScopesConfigured ||
    !scope
  )
    return actor;
  const levels = { ...actor.applicationLevels };
  const permissionScope =
    scope === "doctor/chat"
      ? "doctor/clinical"
      : scope === "reception/chat"
        ? "reception/reception"
        : scope;
  for (const id of operationalPermissions) levels[id] = 0;
  if (scope.startsWith("administration/")) {
    levels.guardians =
      actor.applicationBaseLevels?.guardians ??
      actor.applicationLevels?.guardians ??
      0;
  } else if (scope.endsWith("/dashboard")) {
    const workspace = scope.split("/")[0];
    for (const [id, grants] of Object.entries(actor.applicationScopes || {}))
      if (id.startsWith(workspace + "/") && !id.endsWith("/chat"))
        for (const resource of applicationScopeResources[id] || [])
          if (grants[resource] > 0) levels[resource] = 1;
  } else {
    for (const id of applicationScopeResources[permissionScope] || [])
      levels[id] = actor.applicationScopes?.[permissionScope]?.[id] || 0;
  }
  if (scope.endsWith("/chat"))
    levels.chat = Math.max(
      2,
      (actor.applicationBaseLevels || actor.applicationLevels)?.chat || 0,
    );
  // Rebuild exact grant strings so wildcard or sibling resource rights cannot leak.
  const grants = new Set<string>();
  for (const [id, level] of Object.entries(levels)) {
    const spec = scopedResourceGrants[id] || administrationGrants[id] || [];
    for (const [index, minimum] of [1, 2, 3, 5].entries())
      if (level >= minimum)
        for (const grant of (spec[index] || "").split("|"))
          if (grant) grants.add(grant);
    if (level >= 4) grants.add(`applications.${id}.open`);
  }
  return {
    ...actor,
    applicationLevels: levels,
    permissions: [...grants].sort(),
  };
}

export const isRetiredPermission = (permission: string) =>
  permission.startsWith("stock.") ||
  permission === "payments.verify" ||
  permission === "vaccinations.administer" ||
  [
    "clinical.sign",
    "growth.read",
    "growth.manage",
    "growth.create",
    "growth.delete",
    "tasks.read",
    "tasks.manage",
    "tasks.delete",
    "tasks.create",
  ].includes(permission);

export const permissionOperations: Record<string, string[]> = {
  "patients.register": ["patients.create"],
  "guardians.manage": ["guardians.create", "guardians.delete"],
  "appointments.manage": ["appointments.create", "appointments.delete"],
  "queue.manage": ["visits.create", "visits.delete"],
  "visits.manage": ["visits.create", "visits.delete"],
  "visits.intake": ["visits.intake.create", "visits.intake.delete"],
  "clinical.write": ["clinical.create", "clinical.delete"],
  "results.capture": ["results.create"],
  "settings.manage": ["settings.create", "settings.delete"],
  "users.manage": ["users.create", "users.delete"],
  "printing.manage": ["printing.create"],
  "backup.manage": ["backup.create"],
  "payments.record": ["payments.create"],
  "chat.use": ["chat.create"],
};
export const permissionReads: Record<string, string> = {
  "settings.manage": "settings.read",
  "users.manage": "users.read",
  "guardians.manage": "guardians.read",
  "appointments.manage": "appointments.read",
  "appointments.review": "appointments.read",
  "queue.read": "visits.read",
  "queue.manage": "visits.read",
  "visits.manage": "visits.read",
  "visits.intake": "visits.intake.read",
  "results.capture": "results.read",
  "payments.record": "payments.read",
  "refunds.request": "refunds.read",
  "refunds.approve": "refunds.read",
  "refunds.execute": "refunds.read",
  "printing.manage": "printing.read",
  "backup.manage": "backup.read",
};
const mutations = (...permissions: string[]) =>
  [
    ...new Set(
      permissions.flatMap((permission) => [
        permission,
        ...(permissionOperations[permission] || []),
      ]),
    ),
  ].filter(
    (permission) => !permission.endsWith(".read") && permission !== "chat.use",
  );
export const applicationMutationPermissions: Record<string, string[]> = {};
for (const application of [
  "clinic",
  "hours",
  "visit-types",
  "registration-sources",
  "payment-methods",
  "daily-capacity",
  "portal-capacity",
  "security",
  "system-health",
  "vitals",
  "growth-standards",
  "medications",
  "examination",
  "medical-history",
  "vaccinations",
  "diagnoses",
  "investigations",
  "policies",
  "notifications",
])
  applicationMutationPermissions[application] = mutations("settings.manage");
for (const application of ["team", "administrators", "roles"])
  applicationMutationPermissions[application] = mutations("users.manage");
for (const application of [
  "report-visits",
  "collections",
  "report-queue",
  "report-finance",
  "report-clinical",
  "reports",
])
  applicationMutationPermissions[application] = [];
applicationMutationPermissions["print-templates"] =
  mutations("printing.manage");
for (const application of [
  "backups-local",
  "backups-cloud",
  "recovery-package",
  "backup-export",
])
  applicationMutationPermissions[application] = mutations("backup.manage");
applicationMutationPermissions.payments = mutations("payments.record");
applicationMutationPermissions.charges = mutations("payments.record");
applicationMutationPermissions.refunds = mutations(
  "refunds.request",
  "refunds.approve",
  "refunds.execute",
);
applicationMutationPermissions.clinical = mutations(
  "clinical.write",
  "results.capture",
  "attachments.upload",
);
applicationMutationPermissions.patients = mutations(
  "patients.register",
  "patients.merge",
  "guardians.manage",
);
applicationMutationPermissions["patient-file"] = mutations(
  "patients.register",
  "guardians.manage",
  "clinical.write",
  "results.capture",
);
applicationMutationPermissions["patient-merge"] = mutations("patients.merge");
applicationMutationPermissions.reception = mutations(
  "patients.register",
  "guardians.manage",
  "appointments.manage",
  "appointments.review",
  "visits.manage",
  "visits.intake",
  "clinical.write",
  "results.capture",
  "payments.record",
  "refunds.request",
);
applicationMutationPermissions.chat = ["chat.create", "clinical.create"];
applicationMutationPermissions.guardians = mutations("guardians.manage");
applicationMutationPermissions.appointments = mutations(
  "appointments.manage",
  "appointments.review",
);
applicationMutationPermissions.visits = mutations(
  "visits.finish",
  "visits.manage",
  "queue.manage",
);
applicationMutationPermissions.intake = mutations(
  "visits.intake",
  "clinical.write",
);
applicationMutationPermissions.results = mutations(
  "results.capture",
  "clinical.write",
);
applicationMutationPermissions.attachments = ["attachments.upload"];
applicationMutationPermissions.documents = ["records.print"];
export function hasOperation(actor: Actor | null, permission: string) {
  if (isRetiredPermission(permission)) return false;
  if (
    actor?.id &&
    !actor.mustChangePassword &&
    (permission === "chat.use" || permission === "chat.create")
  )
    return true;
  return !!actor?.permissions.some((p) => p === "*" || p === permission);
}
// Resource visibility admits each independent operation; action gates remain exact.
export function resourceAccess(actor: Actor | null, permission: string) {
  return [
    permission,
    ...(permissionOperations[permission] || []),
    permissionReads[permission],
  ]
    .filter(Boolean)
    .some((p) => hasOperation(actor, p));
}
export function expandedPreset(permissions: string[]) {
  return [
    ...new Set(
      permissions.flatMap((p) => [
        p,
        ...(permissionOperations[p] || []),
        ...(permissionReads[p] ? [permissionReads[p]] : []),
      ]),
    ),
  ].filter((permission) => permission !== "clinical.sign");
}
