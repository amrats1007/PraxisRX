import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

for (const path of ["assistant-tasks", "tasks"])
  for (const permissions of [["tasks.manage"], ["tasks.manage", "queue.read"]])
    test(`${path} redirects task staff to their available workspace with ${permissions.join(" and ")}`, async ({
      page,
    }) => {
      const fixture = await receptionFixture(page, {
        permissions,
        path: `/staff/${path}`,
      });
      const destination = permissions.includes("queue.read")
        ? "reception"
        : "patient-file";
      await expect(page).toHaveURL(new RegExp(`/staff/${destination}$`));
      await expect(page.locator(".assistant-tasks")).toHaveCount(0);
      await expect(
        page.locator(".reception-app-cards").getByRole("button", {
          name: "Assistant tasks",
          exact: true,
        }),
      ).toHaveCount(0);
      expect(
        fixture.requests.filter((request) =>
          /\/tasks(?:\?|\/|$)/.test(request),
        ),
      ).toEqual([]);
      expect(fixture.mutations).toEqual([]);
      await page
        .getByRole("button", { name: "Workspace home", exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`/staff/${destination}$`));
    });
