import type { Row } from "../shared/api";

// Accounts keep their role when the clinic's workflow mode changes; an active
// account without a workspace of the current mode cannot sign in, so its
// status says so in every account list layout.
export function accountStatus(row: Row, ar: boolean) {
  if (!row.active)
    return { tone: "danger" as const, label: ar ? "موقوف" : "Inactive" };
  if (row.workflowAvailable === false)
    return {
      tone: "warning" as const,
      label: ar ? "غير متاح" : "Unavailable",
      description: ar
        ? "غير متاح في طريقة العمل الحالية: دوره لا يمنحه مساحة عمل هذه الطريقة."
        : "Not available in the current workflow mode: the role grants no workspace of this mode.",
    };
  return { tone: "success" as const, label: ar ? "نشط" : "Active" };
}
