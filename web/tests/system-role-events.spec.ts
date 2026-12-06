import { expect, test } from "@playwright/test";
import { eventScopes, resourceScope } from "../src/shared/event-scopes";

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
        "attachments",
      ]),
    );
});
