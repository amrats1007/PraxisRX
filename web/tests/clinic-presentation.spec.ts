import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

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
  lang: "ar" | "en" = "en",
) {
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    lang,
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

test("public contact descriptions follow language switches with legacy and kind fallbacks", async ({
  page,
}) => {
  await publicShell(page, {
    clinic: {
      ...clinic,
      phones: [
        {
          number: "+201000000001",
          kind: "mobile",
          label: "Original reception",
          labelAr: "استقبال العيادة",
          labelEn: "Clinic reception",
        },
        {
          number: "+201000000002",
          kind: "landline",
          label: "Original office",
          labelAr: "مكتب العيادة",
        },
        {
          number: "+201000000003",
          kind: "whatsapp",
          labelEn: "Appointment messages",
        },
        {
          number: "+201000000004",
          kind: "other",
          label: "Legacy description",
        },
        { number: "+201000000005", kind: "mobile", labelAr: "اتصال الطبيب" },
        {
          number: "+201000000006",
          kind: "telegram",
          labelEn: "Clinic chat",
        },
      ],
    },
  });
  const descriptions = page.locator(".clinic-phone-label");
  await expect(descriptions).toHaveText([
    "Mobile · Clinic reception",
    "Landline · Original office",
    "WhatsApp · Appointment messages",
    "Phone · Legacy description",
    "Mobile",
    "Telegram · Clinic chat",
  ]);
  await page.locator(".public-header .lucide-globe").locator("..").click();
  await expect(descriptions).toHaveText([
    "محمول · استقبال العيادة",
    "أرضي · مكتب العيادة",
    "واتساب",
    "هاتف · Legacy description",
    "محمول · اتصال الطبيب",
    "تليجرام",
  ]);
  await expect(
    page.locator('a[href="https://wa.me/201000000003"] bdi'),
  ).toHaveText("+201000000003");
  await expect(
    page.locator('a[href="https://t.me/+201000000006"] bdi'),
  ).toHaveText("+201000000006");
  await page.locator(".public-header .lucide-globe").locator("..").click();
  await expect(descriptions).toHaveText([
    "Mobile · Clinic reception",
    "Landline · Original office",
    "WhatsApp · Appointment messages",
    "Phone · Legacy description",
    "Mobile",
    "Telegram · Clinic chat",
  ]);
});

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
  const maps = page.getByRole("link", { name: "View Clinic Location" });
  await expect(maps).toHaveAttribute("href", clinic.mapsUrl);
  await expect(maps).toHaveAttribute("rel", /noopener/);
  await expect(maps).toHaveAttribute("rel", /noreferrer/);
  await expect(page.locator(".clinic-weekly-hours")).toContainText("Sunday");
  await expect(page.locator(".clinic-weekly-hours bdi")).toHaveText([
    "9:00 AM – 1:00 PM",
    "3:00 PM – 8:00 PM",
  ]);
  await expect(page.locator(".clinic-weekly-hours")).toContainText("Tuesday");
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("legacy contacts and hours still display while unsafe optional links remain plain text", async ({
  page,
}) => {
  await publicShell(page, {
    clinic: { ...clinic, phones: undefined, mapsUrl: "javascript:alert(1)" },
    schedule: { days: [1], opens: "9:00", closes: "18:00" },
  });
  await expect(page.locator('a[href="tel:+201000000001"]')).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View Clinic Location" }),
  ).toHaveCount(0);
  await expect(page.locator(".clinic-weekly-hours")).toContainText("Monday");
  await expect(page.locator(".clinic-weekly-hours bdi")).toHaveText(
    "9:00 AM – 6:00 PM",
  );
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} weekly hours distinguish midnight, noon, and the change to afternoon`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await serveRegistrationBuild(page);
    await publicShell(
      page,
      {
        schedule: {
          days: [1],
          opens: "08:00",
          closes: "18:00",
          weeklyHours: [
            { day: 0, opens: "00:00", closes: "12:00" },
            { day: 0, opens: "13:00", closes: "18:00" },
            { day: 2, opens: "11:59", closes: "12:01" },
            { day: 3, opens: "12:01", closes: "23:59" },
            { day: 4, opens: "06:05", closes: "18:45" },
            { day: 5, opens: "9:00", closes: "18:00" },
          ],
        },
      },
      false,
      lang,
    );
    await expect(page.locator(".clinic-weekly-hours bdi")).toHaveText(
      lang === "ar"
        ? [
            "12:00 ص – 12:00 م",
            "01:00 م – 06:00 م",
            "11:59 ص – 12:01 م",
            "12:01 م – 11:59 م",
            "06:05 ص – 06:45 م",
            "09:00 ص – 06:00 م",
          ]
        : [
            "12:00 AM – 12:00 PM",
            "1:00 PM – 6:00 PM",
            "11:59 AM – 12:01 PM",
            "12:01 PM – 11:59 PM",
            "6:05 AM – 6:45 PM",
            "9:00 AM – 6:00 PM",
          ],
    );
    const periods = page.locator(".clinic-weekly-hours bdi");
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page
        .locator(".clinic-weekly-hours")
        .evaluate((card) => card.scrollWidth - card.clientWidth);
      expect(overflow).toBe(0);
      const bounds = await periods.evaluateAll((items) =>
        items.map((period) => {
          const { left, right, top } = period.getBoundingClientRect();
          return { left, right, top };
        }),
      );
      for (const period of bounds) {
        expect(period.left).toBeCloseTo(bounds[0].left, 0);
        expect(period.right).toBeCloseTo(bounds[0].right, 0);
      }
      expect(bounds[1].top).toBeGreaterThan(bounds[0].top);
    }
    for (const hours of await periods.all()) {
      const positions = await hours.evaluate((element) => {
        const positions: number[] = [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          for (const match of (node.textContent || "").matchAll(
            /\d{1,2}:\d{2}|[صم]|AM|PM|–/gu,
          )) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            positions.push(range.getBoundingClientRect().x);
          }
        }
        return positions;
      });
      expect(positions).toHaveLength(5);
      const physicalOrder = lang === "ar" ? [4, 3, 2, 1, 0] : [0, 1, 2, 3, 4];
      for (let index = 1; index < physicalOrder.length; index++)
        expect(positions[physicalOrder[index - 1]]).toBeLessThan(
          positions[physicalOrder[index]],
        );
    }
    const monday = page.locator(".clinic-weekly-hours dl > div").filter({
      has: page.getByText(lang === "ar" ? "الاثنين" : "Monday", {
        exact: true,
      }),
    });
    await expect(monday.locator("dd")).toHaveText(
      lang === "ar" ? "مغلق" : "Closed",
    );
  });
}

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
        { number: "01000000006", kind: "telegram", label: "Local Telegram" },
        { number: "123;ext=456", kind: "other", label: "Legacy format" },
      ],
    },
  });
  await expect(page.locator('a[href="tel:01000000006"]')).toContainText(
    "Local Telegram",
  );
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
    page.getByRole("link", { name: "View Clinic Location" }),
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
