import { test, expect } from "@playwright/test";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));
for (const lang of ["en", "ar"])
  for (const theme of ["light", "dark"])
    for (const width of [320, 390, 736, 1024, 1920])
      test(`desk ${lang} ${theme} at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await receptionFixture(page, {
          permissions: ["queue.read", "appointments.manage"],
          lang,
          theme,
        });
        await expect(page.locator(".reception-desk")).toBeVisible();
        const alignment = await page
          .locator(".system-header")
          .evaluate((bar) => {
            const bounds = bar.getBoundingClientRect(),
              style = getComputedStyle(bar),
              content = document
                .querySelector(".reception-desk")!
                .getBoundingClientRect();
            return {
              barLeft: bounds.left,
              barRight: bounds.right,
              contentLeft: content.left,
              contentRight: content.right,
              headerLeft: bounds.left + parseFloat(style.paddingLeft),
              headerRight: bounds.right - parseFloat(style.paddingRight),
            };
          });
        expect(
          Math.abs(alignment.headerLeft - alignment.contentLeft),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(alignment.headerRight - alignment.contentRight),
        ).toBeLessThanOrEqual(1);
        expect(alignment.barLeft).toBe(0);
        expect(alignment.barRight).toBe(width);
        if (width <= 1600)
          expect(
            await page
              .locator(".reception-desk")
              .evaluate((e) => e.getBoundingClientRect().width / innerWidth),
          ).toBeGreaterThanOrEqual(0.9);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        if (width === 320) {
          await expect(
            page.getByLabel(lang === "ar" ? "عرض المكتب" : "Desk View", {
              exact: true,
            }),
          ).toBeVisible();
          await expect(page.locator(".reception-panel:visible")).toHaveCount(2);
        }
        await page.screenshot({
          path: `../.local/reception-evidence/desk-${lang}-${theme}-${width}.png`,
          fullPage: true,
        });
      });
test("saved queue width loads and keyboard resize stays local without customization controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  f.setPreferences({ ...f.preferences(), queueShare: 60 });
  await page.reload();
  const separator = page.getByRole("separator", {
    name: "Queue Width",
    exact: true,
  });
  await expect(separator).toHaveAttribute("aria-valuenow", "60");
  await separator.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "61");
  for (const name of [
    "Customize desk",
    "Save workspace view",
    "Bookings over queue",
  ])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  await expect(page.locator(".reception-customization")).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
  await page.reload();
  await expect(separator).toHaveAttribute("aria-valuenow", "60");
});

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  for (const width of [320, 736, 901, 1440])
    test(`${lang} list filters start closed and retain independent selections at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const f = await receptionFixture(page, {
        permissions: ["queue.read", "appointments.manage"],
        lang,
      });
      if (width === 901) {
        f.setPreferences({ ...f.preferences(), queueShare: 65 });
        await page.reload();
      }
      const queue = page.locator(".reception-queue-panel"),
        bookings = page.locator(".reception-booking-panel"),
        queueToggle = queue.getByRole("button", {
          name: ar ? "تصفية" : "Filters",
          exact: true,
        }),
        bookingToggle = bookings.getByRole("button", {
          name: ar ? "تصفية" : "Filters",
          exact: true,
        }),
        priority = queue.getByRole("combobox", {
          name: ar ? "أولوية الزيارة" : "Visit Priority",
          exact: true,
        }),
        source = bookings.getByRole("combobox", {
          name: ar ? "مصدر الحجز" : "Booking Source",
          exact: true,
        });
      await expect(
        queue.getByRole("heading", {
          name: ar ? "قائمة الانتظار" : "Waiting List",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        bookings.getByRole("heading", {
          name: ar ? "قائمة الحجز" : "Booking List",
          exact: true,
        }),
      ).toBeVisible();
      for (const [panel, toggle] of [
        [queue, queueToggle],
        [bookings, bookingToggle],
      ] as const) {
        const collapse = (await panel
            .locator(":scope > header .reception-panel-header-actions > button")
            .last()
            .boundingBox())!,
          button = (await toggle.boundingBox())!,
          gap =
            Math.max(button.x, collapse.x) -
            Math.min(button.x + button.width, collapse.x + collapse.width);
        expect(
          Math.abs(
            button.y + button.height / 2 - collapse.y - collapse.height / 2,
          ),
        ).toBeLessThanOrEqual(2);
        expect(gap).toBeGreaterThanOrEqual(-1);
        expect(gap).toBeLessThanOrEqual(12);
        const controls = await panel
          .locator(":scope > header > *")
          .evaluateAll((items) =>
            items.map((item) => {
              const { x, y, width, height } = item.getBoundingClientRect();
              return { x, y, width, height };
            }),
          );
        for (let index = 1; index < controls.length; index++)
          for (let before = 0; before < index; before++)
            expect(
              Math.min(
                Math.min(
                  controls[index].x + controls[index].width,
                  controls[before].x + controls[before].width,
                ) - Math.max(controls[index].x, controls[before].x),
                Math.min(
                  controls[index].y + controls[index].height,
                  controls[before].y + controls[before].height,
                ) - Math.max(controls[index].y, controls[before].y),
              ),
            ).toBeLessThanOrEqual(1);
      }
      for (const toggle of [queueToggle, bookingToggle]) {
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        const id = await toggle.getAttribute("aria-controls");
        expect(id).toBeTruthy();
        await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
        await expect(page.locator(`[id="${id}"]`)).toBeHidden();
      }
      await expect(priority).toBeHidden();
      await expect(source).toBeHidden();
      await expect(page.locator(".reception-legacy-bookings")).toHaveCount(0);
      await expect(
        page.getByText(
          ar ? "الحجز وإدارة المواعيد" : "Book and manage appointments",
          { exact: true },
        ),
      ).toHaveCount(0);

      await queueToggle.click();
      await expect(priority).toBeVisible();
      await expect(bookingToggle).toHaveAttribute("aria-expanded", "false");
      await priority.selectOption("urgent");
      await queueToggle.click();
      await expect(priority).toBeHidden();
      await bookingToggle.click();
      await expect(source).toBeVisible();
      await expect(queueToggle).toHaveAttribute("aria-expanded", "false");
      await source.selectOption("phone");
      await queueToggle.click();
      await expect(priority).toHaveValue("urgent");
      await bookingToggle.click();
      await expect(source).toBeHidden();
      await expect(queueToggle).toHaveAttribute("aria-expanded", "true");
      await bookingToggle.click();
      await expect(source).toHaveValue("phone");
      await expect
        .poll(() =>
          f.requests.filter((path) => path.includes("/reception/day?")).at(-1),
        )
        .toContain("priority=urgent");
      await expect
        .poll(() =>
          f.requests.filter((path) => path.includes("/appointments?")).at(-1),
        )
        .toContain("source=phone");

      const before = f.requests.filter((path) =>
        path.includes("/reception/day?"),
      ).length;
      f.pushEvent("reception.queue.changed");
      await expect
        .poll(
          () =>
            f.requests.filter((path) => path.includes("/reception/day?"))
              .length,
        )
        .toBeGreaterThan(before);
      await expect(queueToggle).toHaveAttribute("aria-expanded", "true");
      await expect(bookingToggle).toHaveAttribute("aria-expanded", "true");
      await expect(priority).toHaveValue("urgent");
      await expect(source).toHaveValue("phone");
      expect(f.mutations).toEqual([]);
    });

  test(`${lang} compact list pagination keeps accessible names and independent pages`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const f = await receptionFixture(page, {
      permissions: ["queue.read", "appointments.manage"],
      lang,
    });
    f.setDay({ ...f.day(), hasMore: true });
    f.setAppointmentHasMore(true);
    await page.reload();
    const queue = page.locator(".reception-queue-panel"),
      bookings = page.locator(".reception-booking-panel"),
      pagers = [queue, bookings].map((panel) =>
        panel.getByRole("navigation", {
          name: ar ? "ترقيم الصفحات" : "Pagination",
          exact: true,
        }),
      ),
      previousNames = ar
        ? ["الصفحة السابقة للدور", "الصفحة السابقة"]
        : ["Previous Queue Page", "Previous Page"],
      nextNames = ar
        ? ["الصفحة التالية للدور", "الصفحة التالية"]
        : ["Next Queue Page", "Next Page"],
      numbers = pagers.map((pager) => pager.locator("[aria-live='polite']")),
      first = ar ? "١" : "1",
      second = ar ? "٢" : "2";
    for (let index = 0; index < pagers.length; index++) {
      const pager = pagers[index],
        previous = pager.getByRole("button", {
          name: previousNames[index],
          exact: true,
        }),
        next = pager.getByRole("button", {
          name: nextNames[index],
          exact: true,
        });
      await expect(previous).toBeDisabled();
      await expect(next).toBeEnabled();
      await expect(numbers[index]).toHaveText(first);
      await expect(numbers[index]).toHaveAttribute(
        "aria-label",
        `${ar ? "الصفحة" : "Page"} ${first}`,
      );
      for (const button of [previous, next]) {
        await expect(button).toHaveText("");
        await expect(button.locator("svg")).toHaveAttribute(
          "aria-hidden",
          "true",
        );
        const box = (await button.boundingBox())!;
        expect(box.width).toBeLessThanOrEqual(48);
        expect(box.height).toBeLessThanOrEqual(48);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
      }
      await next.click();
      await expect(numbers[index]).toHaveText(second);
      await expect(previous).toBeEnabled();
      if (index === 0) await expect(numbers[1]).toHaveText(first);
      await expect
        .poll(() =>
          f.requests
            .filter((path) =>
              path.includes(index === 0 ? "/reception/day?" : "/appointments?"),
            )
            .at(-1),
        )
        .toContain("offset=200");
      await previous.click();
      await expect(numbers[index]).toHaveText(first);
      await expect(previous).toBeDisabled();
    }
    expect(f.mutations).toEqual([]);
  });
}

test("RTL keyboard resize and old overlay preferences retain reachable list layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
    lang: "ar",
  });
  const separator = page.getByRole("separator");
  await separator.press("ArrowLeft");
  await expect(separator).toHaveAttribute("aria-valuenow", "56");
  for (const layout of [
    "bookings-overlay",
    "queue-overlay",
    "queue",
    "appointments",
    "split",
  ]) {
    f.setPreferences({ ...f.preferences(), layout });
    await page.reload();
    await expect(page.locator(".reception-desk")).toHaveAttribute(
      "data-layout",
      layout.endsWith("overlay") ? "split" : layout,
    );
    await expect(page.locator(".reception-panel:visible")).toHaveCount(
      ["queue", "appointments"].includes(layout) ? 1 : 2,
    );
    if (layout.endsWith("overlay")) {
      const a = (await page.locator(".reception-booking-panel").boundingBox())!,
        b = (await page.locator(".reception-queue-panel").boundingBox())!;
      expect(
        Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
      ).toBeLessThanOrEqual(1);
      await expect(
        page.getByRole("button", { name: "الانتظار والحجز", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `../.local/reception-evidence/layout-ar-light-${layout}.png`,
      fullPage: true,
    });
  }
  await expect(
    page.getByRole("button", { name: "تخصيص المكتب", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "الحجوزات فوق الانتظار", exact: true }),
  ).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
});

test("stored queue view restores filters columns and density without transient search", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  f.setPreferences({
    ...f.preferences(),
    density: "compact",
    columns: ["name", "status"],
    views: [
      {
        id: "waiting",
        name: "Waiting children",
        panel: "queue",
        filters: { status: "waiting" },
        sort: "name",
      },
    ],
  });
  await page.reload();
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  await openReceptionFilters(page, "queue");
  await page.getByLabel("Search", { exact: true }).fill("Nour");
  await page
    .getByRole("button", { name: "Waiting children", exact: true })
    .click();
  await expect(page.getByLabel("Search", { exact: true })).toHaveValue("");
  await expect(
    page.locator('.reception-queue-counts [data-status="waiting"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() =>
      f.requests.filter((path) => path.includes("/reception/day?")).at(-1),
    )
    .toContain("status=waiting");
  const query = new URL(
    f.requests.filter((path) => path.includes("/reception/day?")).at(-1)!,
    "http://fixture.invalid",
  ).searchParams;
  expect(query.get("sort")).toBe("name");
  expect(query.get("search") || "").toBe("");
  await page.reload();
  await expect(
    page.locator(".reception-queue-panel .reception-queue-table"),
  ).toHaveClass(/compact/);
  await expect(
    page.getByRole("button", { name: "Waiting children", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".reception-queue-table th").filter({ hasText: "Source" }),
  ).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
});

test("drag resize remains bounded and hiding a list selects the other list until Both lists restores it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  const separator = page.getByRole("separator", { name: "Queue Width" });
  await expect(separator).toBeVisible();
  const box = (await separator.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(page.viewportSize()!.width - 8, box.y + 30, {
    steps: 12,
  });
  await page.mouse.up();
  await expect(separator).toHaveAttribute(
    "aria-valuenow",
    (await separator.getAttribute("aria-valuemax"))!,
  );
  await page
    .getByRole("button", { name: "Collapse Queue", exact: true })
    .click();
  await expect(page.locator(".reception-queue-panel")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Bookings Only", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Both Lists", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: /^Restore / })).toHaveCount(0);
  await page.locator(".reception-desk").screenshot({
    path: test.info().outputPath("bookings-only-after-hiding-queue.png"),
  });
  await page.getByRole("button", { name: "Both Lists", exact: true }).click();
  await expect(page.locator(".reception-queue-panel")).toBeVisible();
  await page
    .getByRole("button", { name: "Collapse Appointments", exact: true })
    .click();
  await expect(page.locator(".reception-booking-panel")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Queue Only", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^Restore / })).toHaveCount(0);
  await page.locator(".reception-desk").screenshot({
    path: test.info().outputPath("queue-only-after-hiding-bookings.png"),
  });
  await page.getByRole("button", { name: "Both Lists", exact: true }).click();
  await expect(page.locator(".reception-booking-panel")).toBeVisible();
});

test("mobile saved single layout and list controls restore either panel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  f.setPreferences({ ...f.preferences(), layout: "appointments" });
  await page.reload();
  await expect(page.locator(".reception-booking-panel")).toBeVisible();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(1);
  await page.getByRole("button", { name: "Queue Only", exact: true }).click();
  await expect(page.locator(".reception-queue-panel")).toBeVisible();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(1);
  await page.getByRole("button", { name: "Both Lists", exact: true }).click();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(2);
  expect(f.mutations).toHaveLength(0);
});

test("booking source preserves a saved custom multiword source in its dropdown", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["appointments.manage"],
  });
  f.setPreferences({
    ...f.preferences(),
    views: [
      {
        id: "custom-source",
        name: "Custom bookings",
        panel: "appointments",
        sort: "queue",
        filters: { source: "phone call" },
      },
    ],
  });
  await page.reload();
  await page
    .getByRole("button", { name: "Custom bookings", exact: true })
    .click();
  await openReceptionFilters(page, "appointments");
  const source = page.getByRole("combobox", {
    name: "Booking Source",
    exact: true,
  });
  await expect(source).toHaveValue("phone call");
  await expect
    .poll(() =>
      f.requests.filter((path) => path.includes("/appointments?")).at(-1),
    )
    .toContain("source=phone+call");
  await source.selectOption("phone");
  await expect
    .poll(() =>
      f.requests.filter((path) => path.includes("/appointments?")).at(-1),
    )
    .toContain("source=phone");
});

test("Arabic desk rows localize built-ins and use configured visit types", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
    lang: "ar",
  });
  const queue = page.locator(".reception-queue-panel tbody");
  await expect(queue).toContainText("كشف");
  await expect(queue).toContainText("عادية");
  await expect(queue).toContainText("الاستقبال");
  await expect(queue).not.toContainText("exam");
});

test("Arabic appointment source localizes built-ins and preserves configured custom text", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: ["appointments.manage"],
    lang: "ar",
  });
  await page.route("**/api/v1/staff/appointments?**", async (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "one",
            patientName: "Synthetic One",
            source: "staff",
            startAt: "2030-01-14T09:00:00Z",
            status: "scheduled",
            visitType: "exam",
          },
          {
            id: "two",
            patientName: "Synthetic Two",
            source: "phone call",
            startAt: "2030-01-14T09:15:00Z",
            status: "scheduled",
            visitType: "exam",
          },
        ],
      },
    }),
  );
  await page.reload();
  const rows = page.locator(".reception-appointments-table tbody");
  await expect(rows).toContainText("الاستقبال");
  await expect(rows).toContainText("phone call");
  await expect(rows).not.toContainText("staff");
});

test("queue age displays elapsed age and survives missing birth dates", async ({
  page,
}) => {
  const fixture = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  fixture.setPreferences({
    ...fixture.preferences(),
    columns: [...fixture.preferences().columns, "age"],
  });
  await page.reload();
  const queue = page.locator(".reception-queue-panel");
  await expect(
    queue.getByRole("cell", { name: "3 years 5 months", exact: true }),
  ).toBeVisible();
  fixture.setDay({
    ...fixture.day(),
    rows: fixture.day().rows.map((row: any) => ({ ...row, dob: "" })),
  });
  fixture.pushEvent("reception.queue.changed");
  await expect(
    queue.getByRole("cell", { name: "Date of Birth Not Recorded", exact: true }),
  ).toBeVisible();
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} patient actions remain reachable beside search at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const f = await receptionFixture(page, {
        permissions: [
          "queue.read",
          "queue.manage",
          "appointments.manage",
          "patients.read",
          "patients.register",
          "patients.create",
          "visits.create",
        ],
        lang,
      });
      const search = page.getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First",
        exact: true,
      });
      const newPatient = page.getByRole("button", {
        name: lang === "ar" ? "مريض جديد" : "New Patient",
        exact: true,
      });
      await search.fill("Synthetic");
      await search.press("Escape");
      await expect(newPatient).toBeVisible();
      const searchBox = (await search.boundingBox())!,
        actions = (await page
          .locator(".reception-heading-actions")
          .boundingBox())!;
      if (width === 1440) {
        expect(
          Math.abs(searchBox.y + searchBox.height - actions.y - actions.height),
        ).toBeLessThanOrEqual(2);
        if (lang === "ar")
          expect(actions.x + actions.width).toBeLessThan(searchBox.x);
        else expect(actions.x).toBeGreaterThan(searchBox.x + searchBox.width);
      }
      for (const control of [search, newPatient]) {
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (lang === "ar")
        await page.locator(".reception-patient-search").screenshot({
          path: test.info().outputPath(`patient-search-alignment-${width}.png`),
        });
      await newPatient.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(f.mutations).toHaveLength(0);
    });
