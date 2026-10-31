import { expect, test } from "@playwright/test";
import type { Actor } from "../src/api";
import { hasOperation, projectApplicationActor } from "../src/permissions";
import { systemRolePermissionGroups } from "../src/system-role-permission-groups";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { patientFileAccess } from "../src/reception-model";
import {
  receptionCommandPermissions,
  sanitizeReceptionDrafts,
  type ReceptionDraft,
} from "../src/reception-state";

test.use({ serviceWorkers: "block" });

test("account refresh retains a message draft and its uncertain send without retaining clinical drafts", () => {
  const actor: Actor = {
    id: "member",
    portal: "staff",
    name: "Member",
    permissions: [],
    mustChangePassword: false,
    applicationLevels: {},
  };
  const message: ReceptionDraft = {
    key: "family-message:thread",
    context: {
      patientId: "child",
      threadId: "thread",
      guardianId: "guardian",
      visitId: "visit",
    },
    completedStages: [],
    versions: {},
    sections: {
      messageDraft: { text: "Pending message" },
      intake: { observations: "Clinical data" },
    },
    attempts: {
      "chat.message": {
        idempotencyKey: "uncertain-send",
        path: "/staff/chat/thread/messages",
        method: "POST",
        body: { body: "Pending message" },
        status: "uncertain",
      },
    },
  };
  const drafts = {
    current: {
      [message.key]: message,
      clinical: {
        key: "clinical",
        context: { visitId: "visit" },
        completedStages: [],
        versions: {},
        sections: { intake: { observations: "Clinical data" } },
        attempts: {},
      },
    } as Record<string, ReceptionDraft>,
  };
  sanitizeReceptionDrafts(drafts, actor);
  expect(drafts.current[message.key]).toBe(message);
  expect(message.sections).toEqual({
    messageDraft: { text: "Pending message" },
  });
  expect(message.attempts["chat.message"].idempotencyKey).toBe(
    "uncertain-send",
  );
  expect(message.context).toEqual({
    patientId: "child",
    threadId: "thread",
    guardianId: "guardian",
  });
  expect(drafts.current.clinical).toBeUndefined();
});

test("messaging grants no unrelated operations and has no role editor rows", () => {
  const actor: Actor = {
    id: "member",
    portal: "staff",
    name: "Member",
    permissions: [],
    mustChangePassword: false,
    applicationLevels: {},
    applicationScopesConfigured: true,
    applicationScopes: {
      "doctor/clinical": { clinical: 1 },
      "doctor/chat": { clinical: 5, chat: 0 },
    },
  };
  const projected = projectApplicationActor(actor, "doctor/chat");
  expect(hasOperation(projected, "chat.create")).toBe(true);
  expect(hasOperation(projected, "clinical.create")).toBe(false);
  const reception = receptionCommandPermissions(actor);
  expect(patientFileAccess(actor)).toBe(false);
  expect(reception["chat.message"]).toBe(true);
  expect(reception["chat.create"]).toBe(false); // Family creation still needs patient access.
  const groups = systemRolePermissionGroups(
    [
      { id: "chat", nameAr: "الرسائل", nameEn: "Messages" },
      { id: "guardian-chat", nameAr: "المحادثات", nameEn: "Conversations" },
      { id: "patients", nameAr: "المرضى", nameEn: "Patients" },
    ],
    { ar: false, applicationTitle: (id) => id },
  );
  expect(
    groups
      .flatMap((group) => group.applications)
      .some((app) => app.id === "chat"),
  ).toBe(false);
  expect(
    groups
      .flatMap((group) => [
        ...group.permissions,
        ...group.applications.flatMap((app) => app.permissions),
      ])
      .some((permission) => ["chat", "guardian-chat"].includes(permission.id)),
  ).toBe(false);
});

for (const lang of ["ar", "en"] as const)
  for (const account of ["doctor", "assistant", "guardian"] as const) {
    const portal = account === "guardian" ? "guardian" : "staff";
    test(`${lang} ${account} can open and send messages with no role grants`, async ({
      page,
    }) => {
      await serveRegistrationBuild(page);
      await page.addInitScript(
        (lang) => localStorage.setItem("praxisrx-language", lang),
        lang,
      );
      await page.routeWebSocket("**/api/v1/*/events", () => {});
      const writes: { path: string; body: any }[] = [];
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        let data: any = [];
        if (request.method() !== "GET") {
          writes.push({ path, body: request.postDataJSON() });
          data = { id: "sent-message" };
        } else if (path.endsWith("/setup"))
          data = { required: false, development: true };
        else if (path.endsWith("/auth/me"))
          data = {
            actor: {
              id: "zero-grants",
              portal,
              name: "Member",
              workspaceRole: portal === "staff" ? account : undefined,
              permissions: [],
              applicationLevels: {},
              applicationScopesConfigured: portal === "staff",
              applicationScopes: {},
              mustChangePassword: false,
            },
            csrf: "fixture",
            policiesAcknowledged: true,
          };
        else if (path.endsWith("/public/clinic"))
          data = {
            guardianPortalEnabled: true,
            clinic: { nameAr: "عيادة", nameEn: "Clinic" },
            policies: [],
          };
        else if (path.endsWith("/application-access"))
          data = openApplicationStates(["*"]);
        else if (path.endsWith("/reception/day"))
          data = {
            day: "2026-10-31",
            serverNow: "2026-10-31T09:00:00Z",
            nextDayAt: "2026-10-31T21:00:00Z",
            rows: [],
            counts: {
              expected: 0,
              waiting: 0,
              inRoom: 0,
              postConsultation: 0,
              previous: 0,
            },
          };
        else if (path.endsWith("/dashboard"))
          data = {
            counts: { appointmentsToday: 0, waiting: 0 },
            queue: [],
            room: null,
          };
        else if (path.endsWith("/children"))
          data = { patients: [], requests: [] };
        else if (path.endsWith("/data-access"))
          data = { closed: false, version: 0, canClose: false, canOpen: false };
        else if (path.endsWith("/chat"))
          data = [
            {
              id: "thread",
              title: "Synthetic conversation",
              patient_id: null,
              members: [],
            },
          ];
        await route.fulfill({ json: { data } });
      });
      await page.goto(
        portal === "staff" ? "/staff/dashboard" : "/guardian/home",
      );
      await page.locator("header .system-chat").click();
      const dialog = page.locator("#system-chat-dialog");
      await expect(dialog).toBeVisible();
      await dialog
        .getByRole("button", { name: "Synthetic conversation", exact: false })
        .click();
      await dialog.locator("textarea").fill("Synthetic unrestricted message");
      await dialog
        .getByRole("button", {
          name: lang === "ar" ? "إرسال" : "Send",
          exact: true,
        })
        .click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]).toMatchObject({
        path: `/api/v1/${portal}/chat/thread/messages`,
        body: { body: "Synthetic unrestricted message" },
      });
      await page.screenshot({
        path: test.info().outputPath(`messaging-${portal}-${lang}.png`),
        fullPage: true,
      });
    });
  }
