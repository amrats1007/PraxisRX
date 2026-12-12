import { administrationApplications } from "../../src/administration/administration-model";

const edit: Record<string, string[]> = {};
for (const id of [
  "clinic",
  "hours",
  "visit-types",
  "registration-sources",
  "registration-policy",
  "payment-methods",
  "booking-capacity",
  "security",
  "portal-messages",
  "vitals",
  "growth-standards",
  "medications",
  "treatment-plans",
  "examination",
  "clinical-tabs",
  "medical-history",
  "vaccinations",
  "diagnoses",
  "investigations",
  "policies",
  "notifications",
])
  edit[id] = ["settings.manage"];
for (const id of ["team", "administrators", "roles"])
  edit[id] = ["users.manage"];
for (const id of ["backups-local", "backups-cloud", "recovery-package"])
  edit[id] = ["backup.manage"];
Object.assign(edit, {
  "internet-access": ["settings.manage"],
  "print-templates": ["printing.manage"],
  patients: ["patients.register"],
  guardians: ["guardians.manage"],
  appointments: ["appointments.manage"],
  visits: ["visits.manage", "queue.manage", "visits.finish"],
  intake: ["visits.intake", "clinical.write"],
  clinical: ["clinical.write"],
  results: ["results.capture", "clinical.write"],
  payments: ["payments.record"],
  charges: ["payments.record"],
  refunds: ["refunds.approve", "refunds.execute"],
  attachments: ["attachments.upload"],
  documents: ["records.print"],
});
const deletePermission = (id: string) =>
  id === "intake"
    ? ["visits.intake.delete", "clinical.delete"]
    : edit[id][0] === "settings.manage"
      ? ["settings.delete"]
      : id === "charges"
        ? ["payments.delete"]
        : ["team", "administrators", "roles"].includes(id)
          ? ["users.delete"]
          : id.startsWith("backups-") || id === "recovery-package"
            ? ["backup.delete"]
            : id === "print-templates"
              ? ["printing.delete"]
              : [id + ".delete"];

/** Explicit open-state API fixture; it never broadens the actor's action grants. */
export function openApplicationStates(permissions: string[]) {
  const has = (grants: string[]) =>
    permissions.includes("*") || grants.some((p) => permissions.includes(p));
  return Object.keys(edit).map((id) => {
    const app = administrationApplications.find((item) => item.id === id);
    return {
      id,
      nameAr: app?.title[0] || id,
      nameEn: app?.title[1] || id,
      closed: false,
      version: 0,
      canClose: has(edit[id]),
      canOpen: has([`applications.${id}.open`]) && has(deletePermission(id)),
    };
  });
}
