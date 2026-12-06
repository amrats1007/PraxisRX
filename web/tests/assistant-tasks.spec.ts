import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import {
  applicationMutationPermissions,
  isRetiredPermission,
} from "../src/access/permissions";
import { administrationApplications } from "../src/administration/administration-model";

test.use({ serviceWorkers: "block" });

test("task grants and rules cannot restore the retired feature", () => {
  for (const permission of [
    "tasks.read",
    "tasks.manage",
    "tasks.create",
    "tasks.delete",
  ])
    expect(isRetiredPermission(permission)).toBe(true);
  expect(applicationMutationPermissions).not.toHaveProperty("tasks");
  expect(applicationMutationPermissions).not.toHaveProperty("task-rules");
  expect(
    administrationApplications.some(
      (application) => application.id === "task-rules",
    ),
  ).toBe(false);
});

for (const lang of ["ar", "en"] as const)
  for (const path of ["assistant-tasks", "tasks"])
    test(`${lang} retired ${path} route returns home without task requests`, async ({
      page,
    }) => {
      await serveRegistrationBuild(page);
      const fixture = await receptionFixture(page, {
        permissions: ["patients.read", "queue.read", "tasks.manage"],
        lang,
        path: `/staff/${path}`,
      });
      await expect(page).toHaveURL(/\/staff\/dashboard$/);
      await expect(page.locator(".reception-home")).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "مهام المساعد" : "Assistant tasks",
          exact: true,
        }),
      ).toHaveCount(0);
      expect(
        fixture.requests.filter((request) =>
          /\/tasks(?:\?|\/|$)/.test(request),
        ),
      ).toEqual([]);
      expect(fixture.mutations).toEqual([]);
    });
