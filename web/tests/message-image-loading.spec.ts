import { expect, test } from "@playwright/test";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";

// One transparent PNG pixel, served for every synthetic attachment.
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test("thread images download only near the viewport, each once", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await guardianWorkspaceFixture(page, { lang: "en" });
  const messages = Array.from({ length: 30 }, (_, index) => ({
    id: `image-message-${index}`,
    seq: index + 1,
    authorId: "synthetic-guardian",
    authorPortal: "guardian",
    body: "",
    file: {
      id: `image-file-${index}`,
      name: `photo-${index}.png`,
      mediaType: "image/png",
      size: pixel.length,
    },
    createdAt: "2026-10-12T08:00:00Z",
    own: true,
  }));
  await page.route(/\/api\/v1\/guardian\/messages(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: {
          conversation: { id: "image-thread", lastSeq: messages.length },
          children: [],
          messages,
          hasMore: false,
          readSeq: messages.length,
          counterpartReadSeq: 0,
          unread: 0,
        },
      },
    }),
  );
  const downloads: string[] = [];
  await page.route(/\/api\/v1\/guardian\/messages\/files\//, (route) => {
    downloads.push(new URL(route.request().url()).pathname);
    return route.fulfill({ body: pixel, contentType: "image/png" });
  });

  await page.goto("/guardian/messages");
  const images = page.locator(".message-scroll .message-image img");
  await expect(images.first()).toBeVisible();
  // The newest messages are in view; the oldest stay unloaded until scrolled to.
  await expect(
    page
      .getByRole("button", { name: "View image photo-29.png" })
      .locator("img"),
  ).toBeVisible();
  const initial = new Set(downloads).size;
  expect(initial).toBeGreaterThan(0);
  expect(initial).toBeLessThan(messages.length);
  expect(downloads).not.toContain(
    "/api/v1/guardian/messages/files/image-file-0",
  );

  await page.locator(".message-scroll").evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(
    page.getByRole("button", { name: "View image photo-0.png" }).locator("img"),
  ).toBeVisible();
  // Every image was fetched exactly once, even after scrolling back and forth.
  await page.locator(".message-scroll").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(
    page
      .getByRole("button", { name: "View image photo-29.png" })
      .locator("img"),
  ).toBeVisible();
  expect(new Set(downloads).size).toBe(downloads.length);
});
