import { expect, test } from "@playwright/test";
import type { Actor } from "../src/shared/api";
import {
  applicationMutationPermissions,
  hasOperation,
} from "../src/access/permissions";
import { applicationScopeResources } from "../src/access/system-role-permission-groups";
import { eventScopes } from "../src/shared/event-scopes";
import { sanitizeReceptionDrafts } from "../src/reception/reception-state";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

test("retired messaging grants and events cannot enable applications or operations", () => {
  for (const permissions of [
    ["chat.use", "chat.create", "chat.delete", "applications.chat.open"],
    ["*"],
  ]) {
    const actor: Actor = {
      id: "legacy-user",
      name: "Legacy user",
      portal: "staff",
      permissions,
      mustChangePassword: false,
    };
    for (const permission of [
      "chat.use",
      "chat.create",
      "chat.delete",
      "applications.chat.open",
    ])
      expect(hasOperation(actor, permission), permission).toBe(false);
  }
  expect(applicationMutationPermissions).not.toHaveProperty("chat");
  expect(
    Object.keys(applicationScopeResources).some((scope) =>
      scope.endsWith("/chat"),
    ),
  ).toBe(false);
  for (const action of ["chat.read", "chat.message", "chat.save_clinical"])
    expect(eventScopes(action)).toEqual([]);
});

test("shared draft sanitization discards legacy messaging payloads", () => {
  const drafts = {
    current: {
      legacy: {
        key: "legacy",
        context: { patientId: "patient", threadId: "retired-thread" },
        completedStages: [],
        versions: {},
        sections: { messageDraft: { body: "Retired private draft" } },
        attempts: {
          "chat.message": {
            idempotencyKey: "old-attempt",
            path: "/staff/chat/retired-thread/messages",
            method: "POST",
            body: { body: "Retired private draft" },
            status: "uncertain" as const,
          },
        },
      },
    },
  };
  sanitizeReceptionDrafts(drafts, {
    id: "legacy-user",
    name: "Legacy user",
    portal: "staff",
    permissions: ["*"],
    mustChangePassword: false,
  });
  expect(drafts.current.legacy.sections).toEqual({});
  expect(drafts.current.legacy.attempts).toEqual({});
  expect(drafts.current.legacy.context).toEqual({ patientId: "patient" });
  expect(JSON.stringify(drafts.current)).not.toContain("Retired private draft");
});

for (const lang of ["ar", "en"] as const)
  for (const role of ["doctor", "assistant", "admin", "guardian"] as const)
    test(`${lang} ${role} has no messaging entry points, requests or polling`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: lang === "ar" ? 390 : 1440,
        height: 960,
      });
      await page.clock.install();
      await serveRegistrationBuild(page);
      await page.addInitScript((language) => {
        localStorage.setItem("praxisrx-language", language);
        window.EventSource = class extends EventTarget {
          close() {}
        } as unknown as typeof EventSource;
      }, lang);
      const portal = role === "guardian" ? "guardian" : "staff";
      const reads: string[] = [];
      await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname.replace(
          "/api/v1",
          "",
        );
        reads.push(path);
        let data: unknown = [];
        if (path === "/setup") data = { required: false, development: true };
        else if (path.endsWith("/auth/me"))
          data = {
            actor: {
              id: "retirement-user",
              name: "Synthetic user",
              portal,
              ...(role === "guardian" ? {} : { workspaceRole: role }),
              permissions: ["*"],
              mustChangePassword: false,
            },
            csrf: "retirement-fixture",
            policiesAcknowledged: true,
          };
        else if (path === "/public/clinic")
          data = {
            guardianPortalEnabled: true,
            clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
            policies: [],
          };
        else if (path.endsWith("/application-access"))
          data = openApplicationStates(["*"]);
        else if (path === "/staff/dashboard")
          data = { counts: {}, room: null, queue: [], waiting: [] };
        else if (path === "/staff/reception/day")
          data = { day: "2026-11-06", counts: {}, rows: [] };
        else if (path === "/staff/settings") data = { clinic: {}, hours: [] };
        else if (path === "/guardian/children")
          data = { children: [], requests: [] };
        await route.fulfill({ json: { data } });
      });
      const home =
        role === "guardian"
          ? "/guardian/home"
          : role === "admin"
            ? "/staff/admin"
            : "/staff/dashboard";
      await page.goto(home);
      await expect(page.locator(".account-button")).toBeVisible();
      await expect(
        page.locator(".system-chat, .chat-unread-badge, #system-chat-dialog"),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "الرسائل" : "Messages",
          exact: true,
        }),
      ).toHaveCount(0);
      await page.clock.fastForward(120_000);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      for (const retired of ["chat", "family-messages"]) {
        await page.goto(`/${portal}/${retired}`);
        await expect(page).toHaveURL(new URL(home, page.url()).href);
        await expect(
          page.locator(".system-chat, #system-chat-dialog"),
        ).toHaveCount(0);
      }
      expect(
        reads.filter((path) =>
          /\/(chat|threads|messages)(?:[/?]|$)/.test(path),
        ),
      ).toEqual([]);
    });
