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

test("reception navigation has home, the desk and patient applications", () => {
  expect(workspaceNavigation(assistant, "work").map(({ id }) => id)).toEqual([
    "dashboard",
    "reception",
    "patient-file",
    "patient-merge",
  ]);
  for (const page of removedPages)
    expect(
      resolveWorkspaceLocation(assistant, { surface: "work", page }),
    ).toEqual({
      surface: "work",
      page: ["tasks", "chat"].includes(page) ? "reception" : "dashboard",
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
    ).toEqual({ surface: "work", page: "dashboard" });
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
    const fixture = await receptionFixture(page, {
      permissions: ["*"],
      lang,
      path: "/staff/dashboard",
    });
    const nav = page.getByRole("navigation", {
      name: lang === "ar" ? "تطبيقات الاستقبال" : "Reception applications",
    });
    await expect(nav.getByRole("button")).toHaveCount(4);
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
      const legacyDesk = ["tasks", "chat"].includes(pageName);
      await expect(page).toHaveURL(
        legacyDesk ? /\/staff\/reception$/ : /\/staff\/dashboard$/,
      );
      await expect(
        page.locator(legacyDesk ? ".reception-desk" : ".reception-home"),
      ).toBeVisible();
    }
    expect(
      fixture.requests.filter((path) =>
        /\/staff\/(booking-requests|tasks|chat)(?:\?|\/|$)/.test(path),
      ),
    ).toEqual([]);
  });
}
