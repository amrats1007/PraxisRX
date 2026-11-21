import type { ClinicalDraft } from "./ui";
import type { ReceptionDraft } from "./reception-state";
import { receptionAppointmentDay } from "./reception-model";

export function hasClinicalDraftWork(draft: ClinicalDraft): boolean {
  // A field may intentionally have been cleared. Its presence still counts as
  // an edit; an empty form cache and an empty medicine row do not.
  return (
    Object.keys(draft.fields).some(
      (name) => name !== "owner" && !name.startsWith("__"),
    ) ||
    draft.medicines.some((medicine) =>
      Object.values(medicine).some(
        (value) => String(value ?? "").trim() !== "",
      ),
    ) ||
    draft.selectedTestOrderIds !== undefined ||
    Object.keys(draft.testPrintOverrides || {}).length > 0
  );
}

const manualStages: Record<string, string[]> = {
  patient: ["patient.create"],
  patientEdit: ["patient.update"],
  mergeFields: ["patient.merge"],
  appointmentCancel: ["appointment.cancel"],
  requestApproval: ["booking_request.approve"],
  requestDisposition: ["booking_request.reject", "booking_request.cancel"],
  arrival: ["visit.arrive"],
  booking: ["appointment.book", "appointment.update"],
  intakeManual: ["visit.intake.manual"],
};

export function hasReceptionDraftWork(draft: ReceptionDraft): boolean {
  if (
    (draft.legacyIntake && hasClinicalDraftWork(draft.legacyIntake)) ||
    Object.entries(draft.versions).some(
      ([name, value]) =>
        !!value &&
        (name.startsWith("reviewRequired:") ||
          (name.startsWith("dirty:") &&
            Object.hasOwn(draft.sections, name.slice(6)))),
    ) ||
    Object.values(draft.attempts).some(
      (attempt) => attempt.status !== "confirmed",
    )
  )
    return true;

  // PreparationForm tracks edits with dirty:<section>. The remaining manual
  // forms retain fields only when edited, apart from the defaults below.
  return Object.entries(draft.sections).some(([section, values]) => {
    const stages = Object.hasOwn(manualStages, section)
      ? manualStages[section]
      : undefined;
    if (
      !stages ||
      stages.some((stage) => draft.attempts[stage]?.status === "confirmed")
    )
      return false;
    if (section === "patientEdit")
      return Object.keys(values.fields || {}).length > 0;
    if (section === "arrival" || section === "booking") {
      const appointment = draft.sections.arrival?.appointment;
      return Object.entries(values).some(([name, value]) => {
        if (name === "appointment") return false;
        if (appointment) {
          const initial =
            name === "slotAt"
              ? appointment.startAt || appointment.slotAt
              : name === "day"
                ? receptionAppointmentDay(appointment)
                : name === "paymentMode"
                  ? appointment.paymentMode || "later"
                  : name === "source"
                    ? appointment.source || "staff"
                    : appointment[name];
          if (String(value ?? "") === String(initial ?? "")) return false;
        } else if (name === "paymentMode" && value === "later") return false;
        return (
          value !== undefined && value !== null && String(value).trim() !== ""
        );
      });
    }
    if (
      section === "intakeManual" &&
      values.chiefComplaint ===
        draft.sections.arrival?.appointment?.chiefComplaint
    )
      return Object.keys(values).some((name) => name !== "chiefComplaint");
    return Object.keys(values).length > 0;
  });
}
