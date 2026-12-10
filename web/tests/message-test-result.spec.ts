import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

const legacyArabicBody =
  "نتيجة الفحص المطلوب «سى بى سى»\n\n55555555\n55555555 55555555\n55555555\n55555555 55555555\n\nالمرفقات: 2";
const updatedEnglishBody =
  "Updated result for the requested test “CBC”\n\nResult:\nHemoglobin: 12.4 g/dL\n\nAttachments: 1";
const mixedLinesBody =
  "نتيجة الفحص المطلوب «تحليل دم»\n\nالنتيجة:\nالنتيجة طبيعية\nHemoglobin: 12.1 g/dL";
const attachmentsOnlyBody = "نتيجة الفحص المطلوب «أشعة»\n\nالمرفقات: 2";

for (const lang of ["ar", "en"] as const) {
  test(`${lang} guardian test-result messages localize labels and align Arabic, English, and numeric text`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 900 });
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang,
      permissions: ["patients.read"],
    });

    const guardian = {
      id: "guardian-chat",
      name: "تاتا باتا",
      nameEn: "Tata Bata",
      phone: "01021012001",
      active: true,
      hasAvatar: false,
      children: [{ id: "patient-1", name: "علياء بطه بطاطا" }],
    };

    const messages = [
      {
        id: "msg-legacy",
        seq: 1,
        authorId: guardian.id,
        authorPortal: "guardian",
        authorName: guardian.name,
        authorNameEn: guardian.nameEn,
        body: legacyArabicBody,
        patientId: "patient-1",
        patientName: "علياء بطه بطاطا",
        createdAt: "2026-10-12T08:00:00Z",
        own: false,
      },
      {
        id: "msg-updated-en",
        seq: 2,
        authorId: guardian.id,
        authorPortal: "guardian",
        authorName: guardian.name,
        authorNameEn: guardian.nameEn,
        body: updatedEnglishBody,
        patientId: "patient-1",
        patientName: "علياء بطه بطاطا",
        createdAt: "2026-10-12T08:05:00Z",
        own: false,
      },
      {
        id: "msg-mixed",
        seq: 3,
        authorId: guardian.id,
        authorPortal: "guardian",
        authorName: guardian.name,
        authorNameEn: guardian.nameEn,
        body: mixedLinesBody,
        createdAt: "2026-10-12T08:10:00Z",
        own: false,
      },
      {
        id: "msg-files-only",
        seq: 4,
        authorId: guardian.id,
        authorPortal: "guardian",
        authorName: guardian.name,
        authorNameEn: guardian.nameEn,
        body: attachmentsOnlyBody,
        createdAt: "2026-10-12T08:15:00Z",
        own: false,
      },
    ];

    await page.route(/\/api\/v1\/staff\/messages(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "thread-1",
              guardian,
              lastSeq: 4,
              lastMessageAt: "2026-10-12T08:15:00Z",
              lastMessage: {
                body: legacyArabicBody,
                authorPortal: "guardian",
                authorName: guardian.name,
                authorNameEn: guardian.nameEn,
              },
              unread: 0,
              awaitingReply: true,
              counterpartReadSeq: 0,
            },
          ],
        },
      }),
    );

    await page.route(
      /\/api\/v1\/staff\/messages\/guardian-chat(?:\?|$)/,
      (route) =>
        route.fulfill({
          json: {
            data: {
              conversation: {
                id: "thread-1",
                lastSeq: 4,
                lastMessageAt: "2026-10-12T08:15:00Z",
              },
              guardian,
              children: guardian.children,
              messages,
              hasMore: false,
              readSeq: 4,
              counterpartReadSeq: 0,
              unread: 0,
            },
          },
        }),
    );

    await page.goto("/staff/messages");

    const inboxPreview = page.locator(".message-inbox-preview");
    await expect(inboxPreview).toContainText(
      ar
        ? "نتيجة الفحص المطلوب «سى بى سى»"
        : "Result for the requested test “سى بى سى”",
    );
    await expect(inboxPreview).toContainText(ar ? "النتيجة:" : "Result:");
    await expect(inboxPreview).toHaveCSS("direction", ar ? "rtl" : "ltr");
    if (!ar) {
      await expect(inboxPreview).not.toContainText("نتيجة الفحص المطلوب");
      await expect(inboxPreview).not.toContainText("المرفقات");
    }

    await page.locator(".message-inbox-item").click();

    const bubbles = page.locator(".message-bubble");
    await expect(bubbles).toHaveCount(4);

    // 1. Legacy Arabic message with digits-only value + attachments
    const legacy = bubbles.nth(0);
    const legacyHeading = legacy.locator(".message-test-result-heading");
    const legacyLabel = legacy.locator(".message-test-result-label");
    const legacyValue = legacy.locator(".message-test-result-value");
    const legacyAttachments = legacy.locator(".message-test-result-attachments");

    await expect(legacyHeading).toHaveText(
      ar
        ? "نتيجة الفحص المطلوب «سى بى سى»"
        : "Result for the requested test “سى بى سى”",
    );
    await expect(legacyHeading).toHaveCSS("direction", ar ? "rtl" : "ltr");
    await expect(legacyLabel).toHaveText(ar ? "النتيجة:" : "Result:");
    await expect(legacyLabel).toHaveCSS("direction", ar ? "rtl" : "ltr");
    await expect(legacyValue).toContainText("55555555");
    await expect(legacyValue).toHaveCSS("direction", ar ? "rtl" : "ltr");
    await expect(legacyValue).toHaveCSS("text-align", "start");
    await expect(legacyAttachments).toHaveText(
      ar ? "المرفقات: 2" : "Attachments: 2",
    );
    await expect(legacyAttachments).toHaveCSS("direction", ar ? "rtl" : "ltr");

    // 2. English-saved updated message with English result value
    const updated = bubbles.nth(1);
    await expect(updated.locator(".message-test-result-heading")).toHaveText(
      ar
        ? "تحديث نتيجة الفحص المطلوب «CBC»"
        : "Updated result for the requested test “CBC”",
    );
    await expect(updated.locator(".message-test-result-label")).toHaveText(
      ar ? "النتيجة:" : "Result:",
    );
    await expect(updated.locator(".message-test-result-value")).toHaveText(
      "Hemoglobin: 12.4 g/dL",
    );
    await expect(updated.locator(".message-test-result-value")).toHaveCSS(
      "direction",
      "ltr",
    );
    await expect(updated.locator(".message-test-result-value")).toHaveCSS(
      "text-align",
      "start",
    );
    await expect(
      updated.locator(".message-test-result-attachments"),
    ).toHaveText(ar ? "المرفقات: 1" : "Attachments: 1");

    // 3. Mixed Arabic + English multi-line result
    const mixed = bubbles.nth(2);
    const lines = mixed.locator(".message-test-result-value .message-text-line");
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toHaveText("النتيجة طبيعية");
    await expect(lines.nth(0)).toHaveCSS("direction", "rtl");
    await expect(lines.nth(0)).toHaveCSS("text-align", "start");
    await expect(lines.nth(1)).toHaveText("Hemoglobin: 12.1 g/dL");
    await expect(lines.nth(1)).toHaveCSS("direction", "ltr");
    await expect(lines.nth(1)).toHaveCSS("text-align", "start");

    // 4. Attachments-only message omits Result label
    const filesOnly = bubbles.nth(3);
    await expect(filesOnly.locator(".message-test-result-label")).toHaveCount(
      0,
    );
    await expect(
      filesOnly.locator(".message-test-result-attachments"),
    ).toHaveText(ar ? "المرفقات: 2" : "Attachments: 2");

    await legacy.scrollIntoViewIfNeeded();
    await page.locator(".messages-app").screenshot({
      path: info.outputPath(`test-result-messages-${lang}.png`),
    });
  });
}
