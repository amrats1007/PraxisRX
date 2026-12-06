import { expect, test } from "@playwright/test";
import type { Actor } from "../src/shared/api";
import { resourceAccess } from "../src/access/permissions";
import {
  hasPermission,
  resolveWorkspaceLocation,
  workspaceNavigation,
} from "../src/workspaces/workspace-model";

const actor = (permission: string): Actor => ({
  id: "independent",
  name: "Independent colleague",
  portal: "staff",
  workspaceRole: "assistant",
  permissions: [permission],
  mustChangePassword: false,
});

test("independent creation and deletion grants expose their workspace without granting edit actions", () => {
  for (const permission of [
    "patients.create",
    "results.create",
    "visits.create",
    "visits.intake.delete",
  ]) {
    const user = actor(permission);
    expect(
      workspaceNavigation(user, "work").map((item) => item.id),
      permission,
    ).toContain("reception");
    expect(hasPermission(user, "patients.register")).toBe(false);
    expect(hasPermission(user, "results.capture")).toBe(false);
    expect(hasPermission(user, "visits.intake")).toBe(false);
  }
});

test("result creators retain their reception result deep link", () => {
  expect(
    resolveWorkspaceLocation(actor("results.create"), {
      surface: "work",
      page: "reception",
      section: "results",
    }),
  ).toMatchObject({ page: "reception", section: "results" });
});
