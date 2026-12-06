import type { Row } from "../shared/api";

/** Layout purpose of a template that prints treatment plans, not prescriptions. */
export const treatmentPlanPurpose = "treatment_plan";

/** True for a template that prints treatment plans instead of prescriptions. */
export function isTreatmentPlanLayout(layout: Row | null | undefined) {
  return layout?.purpose === treatmentPlanPurpose;
}
