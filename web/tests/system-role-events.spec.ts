import { expect, test } from "@playwright/test";
import { eventScopes, resourceScope } from "../src/shared/event-scopes";

test("shared role updates refresh role catalogs, account identity and attachments", () => {
  expect(resourceScope("/staff/system-roles")).toBe("settings");
  for (const action of [
    "system_role.create",
    "system_role.update",
    "system_role.delete",
  ]) {
    const scopes = eventScopes(action);
    expect(scopes).toEqual(
      expect.arrayContaining(["settings", "identity", "attachments"]),
    );
    // Application and data closing were retired with their access screens.
    expect(scopes).not.toContain("data-access");
    expect(scopes).not.toContain("application-access");
  }
});
