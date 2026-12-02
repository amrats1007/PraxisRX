import type { Row } from "./api";

// Settings versions belong to a shared document, not to each application in it.
export function hasSavedSetting(
  values: Row | null,
  key: string,
  applicationId?: string,
  section?: string,
) {
  if (!values || !applicationId || !(values._versions?.[key] > 0)) return false;
  const value = values[key];
  if (applicationId === "hours") {
    if (section === "workday") return !!value?.workday;
    if (section === "holidays") return !!value?.holidayCalendar;
    return (
      Array.isArray(value?.weeklyHours) || !!(value?.opens && value?.closes)
    );
  }
  if (applicationId === "vaccinations")
    return [
      "vaccinationSchedule",
      "vaccinationAdministrationFields",
      "vaccinationHistoryFields",
    ].some((field) => value?.[field] !== undefined);
  if (applicationId === "medical-history") {
    const fields = value?.medicalHistoryFields;
    // An empty owned partition is a saved configuration that disables it.
    return Array.isArray(fields);
  }
  if (applicationId === "booking-capacity")
    return (
      value?.[section === "portal" ? "portalLimits" : "dailyLimits"] !==
      undefined
    );
  const fields: Record<string, string> = {
    "visit-types": "visitTypes",
    medications: "medications",
    "treatment-plans": "treatmentPlans",
    examination: "examinationFields",
    "clinical-tabs": "clinicalTabs",
    diagnoses: "diagnoses",
    investigations: "investigations",
  };
  if (fields[applicationId])
    return value?.[fields[applicationId]] !== undefined;
  if (applicationId === "clinic" && section === "services")
    return value?.services !== undefined;
  return value !== undefined && value !== null;
}
