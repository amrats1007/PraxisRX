import { expect, test, type Page } from "@playwright/test";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

type Policy = {
  mode: "enabled" | "readOnly" | "disabled";
  canSend: boolean;
  reason?: string;
  photos: boolean;
  files: boolean;
  voice: boolean;
  workingHoursOnly: boolean;
  changesAt?: string;
};
const allowed: Policy = {
  mode: "enabled",
  canSend: true,
  photos: true,
  files: true,
  voice: true,
  workingHoursOnly: false,
};

async function guardianConversation(page: Page, policy: Policy) {
  await guardianWorkspaceFixture(page, { lang: "ar" });
  await page.route(/\/api\/v1\/guardian\/messages(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: {
          conversation: null,
          children: [],
          messages: [],
          hasMore: false,
          readSeq: 0,
          counterpartReadSeq: 0,
          unread: 0,
          policy,
        },
      },
    }),
  );
  await page.goto("/guardian/messages");
}

test("guardian composer closes when administration makes messaging read-only", async ({
  page,
}) => {
  await guardianConversation(page, {
    ...allowed,
    mode: "readOnly",
    canSend: false,
    reason: "readOnly",
  });
  await expect(page.locator(".message-readonly")).toHaveText(
    "المراسلة متاحة للقراءة فقط حاليًا. للتواصل العاجل اتصل بالعيادة.",
  );
  await expect(page.getByRole("textbox", { name: "نص الرسالة" })).toHaveCount(
    0,
  );
});

test("guardian composer offers only the allowed attachment types", async ({
  page,
}) => {
  await guardianConversation(page, {
    ...allowed,
    photos: false,
    files: false,
    voice: false,
  });
  await expect(page.getByRole("textbox", { name: "نص الرسالة" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "إرفاق صورة أو ملف PDF" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "تسجيل رسالة صوتية" }),
  ).toHaveCount(0);
  await expect(page.locator(".message-empty")).not.toContainText("PDF");
});

test("guardian composer names the photo-only attachment and accepts images only", async ({
  page,
}) => {
  await guardianConversation(page, { ...allowed, files: false });
  const attach = page.getByRole("button", { name: "إرفاق صورة", exact: true });
  await expect(attach).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveAttribute(
    "accept",
    "image/jpeg,image/png,image/webp",
  );
  await expect(
    page.getByRole("button", { name: "تسجيل رسالة صوتية" }),
  ).toBeVisible();
});

test("guardian sees when sending opens again outside working hours", async ({
  page,
}) => {
  await guardianConversation(page, {
    ...allowed,
    canSend: false,
    reason: "outsideHours",
    workingHoursOnly: true,
    changesAt: "2026-10-13T07:00:00Z",
  });
  const note = page.locator(".message-readonly");
  await expect(note).toContainText(
    "يمكنك إرسال الرسائل خلال ساعات عمل العيادة فقط.",
  );
  await expect(note).toContainText("يمكنك الإرسال بدءًا من");
});

for (const mode of ["disabled", "readOnly"] as const) {
  test(`staff conversation explains the guardian ${mode} messaging policy`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang: "ar",
      permissions: ["patients.read"],
    });
    const guardian = {
      id: "guardian-chat",
      name: "ولي أمر تجريبي",
      nameEn: "Synthetic Guardian",
      phone: "01021012001",
      active: true,
      hasAvatar: false,
      children: [{ id: "patient-1", name: "المريض التجريبي" }],
    };
    await page.route(/\/api\/v1\/staff\/messages(?:\?|$)/, (route) =>
      route.fulfill({
        json: { data: [{ id: "thread", guardian, unread: 0 }] },
      }),
    );
    await page.route(
      /\/api\/v1\/staff\/messages\/guardian-chat(?:\?|$)/,
      (route) =>
        route.fulfill({
          json: {
            data: {
              conversation: null,
              guardian,
              children: guardian.children,
              messages: [
                {
                  id: "m1",
                  seq: 1,
                  authorId: "g",
                  authorPortal: "guardian",
                  authorName: "x",
                  authorNameEn: "x",
                  body: "PROBE-BODY",
                  createdAt: "2026-10-11T08:00:00Z",
                  own: false,
                },
              ],
              unread: 0,
              policy: {
                ...allowed,
                mode,
                canSend: mode !== "disabled",
                reason:
                  mode === "disabled" ? "guardianMessagesDisabled" : undefined,
              },
            },
          },
        }),
    );
    await page.goto("/staff/messages");
    await page.locator(".message-inbox-item").click();
    const input = page.getByRole("textbox", { name: "نص الرسالة" });
    if (mode === "disabled") {
      await expect(page.locator(".message-readonly")).toHaveText(
        "رسائل بوابة ولي الأمر متوقفة من الإدارة؛ يمكنك قراءة الرسائل السابقة فقط.",
      );
      await expect(input).toHaveCount(0);
    } else {
      await expect(page.locator(".message-policy-note")).toContainText(
        "ولي الأمر لا يستطيع الرد حاليًا",
      );
      await expect(input).toBeVisible();
    }
  });
}
