import type { Actor } from "./api";

export const isRetiredPermission = (permission: string) =>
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
  "stock.manage": ["stock.create"],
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
  "stock.manage": "stock.read",
  "payments.record": "payments.read",
  "payments.verify": "payments.read",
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
  "daily-capacity",
  "portal-capacity",
  "security",
  "system-health",
  "vitals",
  "growth-standards",
  "medications",
  "examination",
  "medical-history",
  "allergy-conditions",
  "vaccinations",
  "diagnoses",
  "allergens",
  "investigations",
  "policies",
  "notifications",
  "payment-channels",
  "refund-policy",
])
  applicationMutationPermissions[application] = mutations("settings.manage");
for (const application of ["team", "administrators", "roles"])
  applicationMutationPermissions[application] = mutations("users.manage");
for (const application of [
  "products",
  "stock-receipts",
  "containers",
  "stock-reconciliation",
])
  applicationMutationPermissions[application] = mutations("stock.manage");
for (const application of [
  "stock-movements",
  "expiry-alerts",
  "report-visits",
  "report-queue",
  "report-finance",
  "report-clinical",
  "report-stock",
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
applicationMutationPermissions.payments = mutations(
  "payments.record",
  "payments.verify",
);
applicationMutationPermissions.charges = mutations("payments.record");
applicationMutationPermissions.refunds = mutations(
  "refunds.request",
  "refunds.approve",
  "refunds.execute",
);
applicationMutationPermissions.clinical = mutations(
  "clinical.write",
  "clinical.restrict",
  "results.capture",
  "vaccinations.administer",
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
  "payments.verify",
  "refunds.request",
  "chat.create",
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
  "clinical.restrict",
);
applicationMutationPermissions.attachments = ["attachments.upload"];
applicationMutationPermissions.documents = ["records.print"];
applicationMutationPermissions["stock-movements"] = mutations("stock.manage");
applicationMutationPermissions["expiry-alerts"] = mutations("settings.manage");
export function hasOperation(actor: Actor | null, permission: string) {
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
