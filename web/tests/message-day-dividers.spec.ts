import { expect, test } from "@playwright/test";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";

test("chat date dividers stay sticky within their own day and never overlap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await guardianWorkspaceFixture(page, { lang: "ar" });
  const messages = Array.from({ length: 24 }, (_, index) => ({
    id: `test-message-${index}`,
    seq: index + 1,
    authorId: "synthetic-guardian",
    authorPortal: "guardian",
    body: `Message ${index + 1}`,
    createdAt: index < 10 ? "2026-10-09T10:00:00Z" : "2026-10-12T08:00:00Z",
    own: true,
  }));
  await page.route(/\/api\/v1\/guardian\/messages(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: {
          conversation: { id: "test-thread", lastSeq: 24 },
          children: [],
          messages,
          hasMore: false,
          readSeq: 24,
          counterpartReadSeq: 0,
          unread: 0,
        },
      },
    }),
  );
  await page.goto("/guardian/messages");

  const scroll = page.locator(".message-scroll");
  const dates = scroll.getByRole("separator");
  await expect(dates).toHaveCount(2);
  await expect(dates.last()).toHaveText("اليوم");
  const positions = () =>
    scroll.evaluate((element) => {
      const [earlier, today] = element.querySelectorAll(".message-day");
      return {
        earlierTop: earlier.getBoundingClientRect().top,
        earlierBottom: earlier.getBoundingClientRect().bottom,
        todayTop: today.getBoundingClientRect().top,
        scrollTop: element.getBoundingClientRect().top,
        scrolled: element.scrollTop,
      };
    });

  await expect
    .poll(async () => (await positions()).scrolled)
    .toBeGreaterThan(100);
  await expect
    .poll(async () => {
      const { earlierBottom, todayTop } = await positions();
      return todayTop - earlierBottom;
    })
    .toBeGreaterThanOrEqual(0);

  await scroll.evaluate((element) => {
    element.scrollTop = 100;
  });
  const { earlierTop, scrollTop } = await positions();
  expect(earlierTop).toBeGreaterThanOrEqual(scrollTop);
  expect(earlierTop - scrollTop).toBeLessThan(24);
  await scroll.evaluate((element) => {
    element.scrollTop = 180;
  });
  expect((await positions()).earlierTop).toBeCloseTo(earlierTop, 0);
});
