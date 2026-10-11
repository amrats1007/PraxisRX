import { test, expect, type Page } from "@playwright/test";

// Keep page.route fixtures authoritative when exercising the production shell.
test.use({ serviceWorkers: "block" });

const clinic = {
  nameAr: "عيادة اصطناعية",
  nameEn: "Synthetic clinic",
  specialtyAr: "طب الأطفال\nصحة الطفل",
  specialtyEn: "Pediatrics\nChild health",
  address: "First street\nSecond floor",
  phone: "+201000000001",
  phones: [
    { number: "+201000000001", kind: "mobile", label: "Reception" },
    { number: "02 2000 0002", kind: "landline", label: "Office" },
    { number: "+201000000003", kind: "whatsapp", label: "Messages" },
  ],
  mapsUrl: "https://maps.google.com/?q=synthetic-clinic",
};

async function publicShell(
  page: Page,
  data: Record<string, unknown>,
  failed = false,
) {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  await page.route("**/api/v1/setup", (route) =>
    route.fulfill({
      status: failed ? 503 : 200,
      json: failed
        ? {
            error: {
              code: "unavailable",
              message: "Synthetic startup failure",
            },
          }
        : { data: { required: false, development: true } },
    }),
  );
  await page.route("**/api/v1/public/clinic", (route) =>
    route.fulfill({
      json: { data: { clinic, policies: [], visitTypes: [], ...data } },
    }),
  );
  await page.goto("/");
}

test("public clinic preserves entered lines and shows every typed phone and safe map link", async ({
  page,
}) => {
  await publicShell(page, {
    schedule: {
      weeklyHours: [
        { day: 0, opens: "09:00", closes: "13:00" },
        { day: 2, opens: "15:00", closes: "20:00" },
      ],
    },
  });
  await expect(
    page.getByRole("heading", { name: "Synthetic clinic", exact: true }),
  ).toBeVisible();
  for (const [selector, first, second] of [
    [".clinic-specialty", "Pediatrics", "Child health"],
    [".clinic-address", "First street", "Second floor"],
  ]) {
    const layout = await page.locator(selector).evaluate(
      (element, words) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const boxes: number[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
          for (const word of words) {
            const at = node.textContent?.indexOf(word) ?? -1;
            if (at < 0) continue;
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + word.length);
            boxes.push(range.getBoundingClientRect().y);
          }
        }
        return boxes;
      },
      [first, second],
    );
    expect(layout).toHaveLength(2);
    expect(layout[1]).toBeGreaterThan(layout[0]);
  }
  await expect(page.locator('a[href="tel:+201000000001"]')).toHaveText(
    /Reception.*\+201000000001/,
  );
  await expect(page.locator('a[href="tel:0220000002"]')).toHaveText(
    /Office.*02 2000 0002/,
  );
  await expect(page.locator('a[href="https://wa.me/201000000003"]')).toHaveText(
    /Messages.*\+201000000003/,
  );
  const maps = page.getByRole("link", { name: "View clinic location" });
  await expect(maps).toHaveAttribute("href", clinic.mapsUrl);
  await expect(maps).toHaveAttribute("rel", /noopener/);
  await expect(maps).toHaveAttribute("rel", /noreferrer/);
  await expect(page.locator(".clinic-weekly-hours")).toContainText("Sunday");
  await expect(page.locator(".clinic-weekly-hours")).toContainText("09:00");
  await expect(page.locator(".clinic-weekly-hours")).toContainText("Tuesday");
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("legacy contacts and hours still display while unsafe optional links remain plain text", async ({
  page,
}) => {
  await publicShell(page, {
    clinic: { ...clinic, phones: undefined, mapsUrl: "javascript:alert(1)" },
    schedule: { days: [1], opens: "10:00", closes: "18:00" },
  });
  await expect(page.locator('a[href="tel:+201000000001"]')).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View clinic location" }),
  ).toHaveCount(0);
  await expect(page.locator(".clinic-weekly-hours")).toContainText("Monday");
  await expect(page.locator(".clinic-weekly-hours")).toContainText("10:00");
  await expect(page.locator(".clinic-weekly-hours")).toContainText("18:00");
});

test("Arabic phone digits normalize safely while unknown numbers and non-HTTPS maps stay unlinked", async ({
  page,
}) => {
  await publicShell(page, {
    clinic: {
      ...clinic,
      mapsUrl: "http://maps.example.test/clinic",
      phones: [
        { number: "+٢٠١٠٠٠٠٠٠٠٠٤", kind: "whatsapp", label: "Arabic WhatsApp" },
        { number: "۰۲ ۳۳۳۳ ۴۴۴۴", kind: "landline", label: "Eastern digits" },
        { number: "01000000005", kind: "whatsapp", label: "Local WhatsApp" },
        { number: "123;ext=456", kind: "other", label: "Legacy format" },
      ],
    },
  });
  await expect(
    page.locator('a[href="https://wa.me/201000000004"]'),
  ).toContainText("+٢٠١٠٠٠٠٠٠٠٠٤");
  await expect(page.locator('a[href="tel:0233334444"]')).toContainText(
    "۰۲ ۳۳۳۳ ۴۴۴۴",
  );
  await expect(page.locator('a[href="tel:01000000005"]')).toContainText(
    "Local WhatsApp",
  );
  const unrecognized = page
    .locator(".clinic-phones li")
    .filter({ hasText: "Legacy format" });
  await expect(unrecognized).toContainText("123;ext=456");
  await expect(unrecognized.locator("a")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "View clinic location" }),
  ).toHaveCount(0);
});

test("startup error attribution sits at the bottom of a short viewport in normal flow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await publicShell(page, {}, true);
  await expect(page.getByText("Synthetic startup failure")).toBeVisible();
  const footer = await page.locator("footer.attribution").boundingBox();
  expect(footer).not.toBeNull();
  expect(footer!.y + footer!.height).toBeGreaterThanOrEqual(898);
  expect(footer!.y + footer!.height).toBeLessThanOrEqual(902);
  expect(
    await page
      .locator("footer.attribution")
      .evaluate((element) => getComputedStyle(element).position),
  ).toBe("static");
});

test("long public content ends before attribution without footer overlap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await publicShell(page, {
    clinic: {
      ...clinic,
      phones: [{ ...clinic.phones[0], label: "Reception-" + "A".repeat(80) }],
    },
    schedule: { weeklyHours: [{ day: 0, opens: "09:00", closes: "13:00" }] },
  });
  await expect(
    page.getByRole("heading", { name: "Synthetic clinic", exact: true }),
  ).toBeVisible();
  const main = await page.locator("main.public-main").boundingBox();
  const footer = await page.locator("footer.attribution").boundingBox();
  expect(footer!.y).toBeGreaterThan(500);
  expect(footer!.y).toBeGreaterThanOrEqual(main!.y + main!.height);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const contacts = await page.locator(".clinic-contact-details").boundingBox();
  const hours = await page.locator(".clinic-weekly-hours").boundingBox();
  expect(contacts!.x + contacts!.width).toBeLessThanOrEqual(390);
  expect(hours!.x + hours!.width).toBeLessThanOrEqual(390);
});
