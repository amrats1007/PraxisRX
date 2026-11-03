import { expect, test } from "@playwright/test";
import { eventScopes, resourceScope } from "../src/event-scopes";

test("shared role updates refresh role catalogs, account identity and access state", () => {
  expect(resourceScope("/staff/system-roles")).toBe("settings");
  for (const action of [
    "system_role.create",
    "system_role.update",
    "system_role.delete",
  ])
    expect(eventScopes(action)).toEqual(
      expect.arrayContaining([
        "settings",
        "identity",
        "data-access",
        "application-access",
        "chat",
        "attachments",
      ]),
    );
});

test("personal conversation reads refresh messaging resources", () => {
  expect(eventScopes("chat.read")).toContain("chat");
  expect(resourceScope("/staff/chat/summary")).toBe("chat");
});
