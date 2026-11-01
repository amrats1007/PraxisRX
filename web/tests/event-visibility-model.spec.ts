import { expect, test } from "@playwright/test";
import { eventScopes, resourceScope } from "../src/event-scopes";

test("selected visit timelines refresh on every operational and clinical milestone", () => {
  const scope = resourceScope(
    "/staff/visits/original/timeline?patientId=alias&limit=50",
  );
  expect(scope).toBe("visit-timeline");
  expect(
    resourceScope("/staff/appointments/booking/timeline?patientId=alias"),
  ).toBe("visit-timeline");
  for (const action of [
    "appointment.book",
    "appointment.update",
    "booking_request.approve",
    "visit.arrive",
    "visit.observations",
    "visit.room_entry",
    "visit.room_exit",
    "visit.finish",
    "visit.cancel",
    "workday_rollover",
    "record.create",
    "record.amend",
    "clinical.encounter",
    "test.result",
    "external.capture",
    "attachment.upload",
    "patient.merge",
    "reception.identity.changed",
    "reception.queue.changed",
    "session.changed",
    "chat.save_clinical",
  ])
    expect(eventScopes(action), action).toContain(scope);
  expect(eventScopes("chat.message")).not.toContain(scope);
  expect(resourceScope("/staff/visits?patientId=alias")).toBe("visits");
});

test("clinical visibility changes refresh already loaded guardian records, results and files", () => {
  for (const event of [
    "record.visibility.changed",
    "test.visibility.changed",
    "external.visibility.changed",
  ]) {
    const invalidated = eventScopes(event);
    for (const path of [
      "/guardian/records?patientId=child",
      "/guardian/test-orders?patientId=child",
      "/guardian/attachments?patientId=child",
    ]) {
      expect(invalidated, `${event} must refresh ${path}`).toContain(
        resourceScope(path),
      );
    }
  }
});

test("saving a conversation clinically refreshes the saved patient history", () => {
  const invalidated = eventScopes("chat.save_clinical");
  expect(invalidated).toContain(
    resourceScope("/guardian/records?patientId=child"),
  );
  expect(invalidated).toContain(
    resourceScope("/guardian/chat/threads?patientId=child"),
  );
});
