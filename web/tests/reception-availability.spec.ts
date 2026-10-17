import { test, expect } from "@playwright/test";
import type { Actor } from "../src/api";
import {
  resolveWorkspaceLocation,
  workspaceNavigation,
} from "../src/workspace-model";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

const assistant: Actor = {
  id: "reception-availability",
  name: "Synthetic reception user",
  portal: "staff",
  workspaceRole: "assistant",
  permissions: ["*"],
  mustChangePassword: false,
};
const removedPages = [
  "booking-review",
  "assistant-tasks",
  "family-messages",
  "tasks",
  "chat",
];

test("reception navigation retains only the desk and patient applications", () => {
  expect(workspaceNavigation(assistant, "work").map(({ id }) => id)).toEqual([
    "reception",
    "patient-file",
    "patient-merge",
  ]);
  for (const page of removedPages)
    expect(
      resolveWorkspaceLocation(assistant, { surface: "work", page }),
    ).toEqual({
      surface: "work",
      page: "reception",
    });
});

test("removed app grants retain access to the permitted patient workspace", () => {
  for (const permission of ["tasks.manage", "chat.use"])
    expect(
      resolveWorkspaceLocation(
        { ...assistant, permissions: [permission] },
        {
          surface: "work",
          page: "dashboard",
        },
      ),
    ).toEqual({ surface: "work", page: "patient-file" });
});

for (const [lang, width] of [
  ["ar", 1366],
  ["en", 390],
] as const) {
  test(`${lang} reception hides removed apps and avoids their background list reads`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 900 });
    await serveRegistrationBuild(page);
    const fixture = await receptionFixture(page, { permissions: ["*"], lang });
    const nav = page.getByRole("navigation", {
      name: lang === "ar" ? "تطبيقات الاستقبال" : "Reception applications",
    });
    await expect(nav.getByRole("button")).toHaveCount(3);
    for (const name of lang === "ar"
      ? ["طلبات أولياء الأمور", "مهام المساعدة", "رسائل العائلات"]
      : ["Booking request review", "Assistant tasks", "Family messages"])
      await expect(nav.getByRole("button", { name, exact: true })).toHaveCount(
        0,
      );
    expect(
      fixture.requests.filter((path) =>
        /\/staff\/(booking-requests|tasks|chat)(?:\?|\/|$)/.test(path),
      ),
    ).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await nav.screenshot({
      path: test.info().outputPath(`reception-apps-${lang}.png`),
    });
    for (const pageName of removedPages) {
      await page.goto(`/staff/${pageName}`, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/staff\/reception$/);
      await expect(page.locator(".reception-desk")).toBeVisible();
    }
    expect(
      fixture.requests.filter((path) =>
        /\/staff\/(booking-requests|tasks|chat)(?:\?|\/|$)/.test(path),
      ),
    ).toEqual([]);
  });
}
