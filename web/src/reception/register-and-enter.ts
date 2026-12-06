import { api, field, type Actor, type Row } from "../shared/api";
import { workflowMode } from "../workspaces/workspace-model";

// The combined clinic workspace registers patients straight into the exam
// room; the separate workspaces keep the waiting list in between.
export function canRegisterIntoRoom(actor: Actor | null) {
  return workflowMode(actor) === "combined";
}

/** Enters a waiting visit into the exam room, skipping the pre-examination
 * intake requirements that the combined workflow records in the room. */
export function enterRoomDirectly(visit: Row) {
  return api<Row>(
    "/staff/visits/" + encodeURIComponent(visit.id) + "/room-entry",
    "POST",
    { version: Number(field(visit, "version")), direct: true },
  );
}

/** Records attendance for a visit booked for today and enters the room. */
export function attendIntoRoom(appointment: Row, patientId: string) {
  return api<Row>("/staff/visits", "POST", {
    patientId,
    appointmentId: appointment.id,
    appointmentVersion: Number(field(appointment, "version")) || undefined,
    enterRoom: true,
  });
}

/** The examination tab's context for a visit now in the room. */
export function examinationContext(visit: Row, patientName?: string) {
  return {
    patientId: field(visit, "patientId"),
    patientName: patientName || field(visit, "patientName"),
    visitId: visit.id,
  };
}

export function registerAndEnterLabel(ar: boolean) {
  return ar ? "تسجيل حضور ودخول الغرفة" : "Register and Enter Room";
}
