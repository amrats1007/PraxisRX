import { expect, test } from "@playwright/test";
import { eventScopes, resourceScope } from "../src/event-scopes";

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
