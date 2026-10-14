import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
test.use({ serviceWorkers: "block" });
for (const lang of ["en", "ar"])
  for (const theme of ["light", "dark"])
    for (const width of [320, 390, 736, 1024])
      test(`desk ${lang} ${theme} at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await receptionFixture(page, {
          permissions: ["queue.read", "appointments.manage"],
          lang,
          theme,
        });
        await expect(page.locator(".reception-desk")).toBeVisible();
        expect(
          await page
            .locator(".reception-desk")
            .evaluate((e) => e.getBoundingClientRect().width / innerWidth),
        ).toBeGreaterThan(0.9);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        if (width === 320) {
          await expect(page.locator(".reception-view-buttons")).toBeVisible();
          await expect(page.locator(".reception-panel:visible")).toHaveCount(2);
        }
        await page.screenshot({
          path: `../.local/reception-evidence/desk-${lang}-${theme}-${width}.png`,
          fullPage: true,
        });
      });
test("layout keyboard resize saves preferences and conflict keeps selected view", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  const separator = page.getByRole("separator", {
    name: "Queue width",
    exact: true,
  });
  await expect(separator).toHaveAttribute("aria-valuenow", "55");
  await separator.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "56");
  await page
    .getByRole("button", { name: "Customize desk", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save workspace view", exact: true })
    .click();
  await expect.poll(() => f.mutations.length).toBe(1);
  expect(f.mutations[0].body.queueShare).toBe(56);
  expect(f.mutations[0].key).toBeTruthy();
  f.setConflict(true);
  await page
    .getByRole("combobox", { name: "Layout", exact: true })
    .selectOption("bookings-overlay");
  await page
    .getByRole("button", { name: "Save workspace view", exact: true })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Preferences changed" }),
  ).toBeVisible();
  await expect(page.locator(".reception-desk")).toHaveAttribute(
    "data-layout",
    "bookings-overlay",
  );
});
test("RTL keyboard resize and both overlays restore panels", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
    lang: "ar",
  });
  const separator = page.getByRole("separator");
  await separator.press("ArrowLeft");
  await expect(separator).toHaveAttribute("aria-valuenow", "56");
  await page.getByRole("button", { name: "تخصيص المكتب", exact: true }).click();
  for (const layout of [
    "bookings-overlay",
    "queue-overlay",
    "queue",
    "appointments",
    "split",
  ]) {
    await page
      .getByRole("combobox", { name: "التخطيط", exact: true })
      .selectOption(layout);
    await expect(page.locator(".reception-desk")).toHaveAttribute(
      "data-layout",
      layout,
    );
    await expect(page.locator(".reception-panel:visible")).toHaveCount(
      ["queue", "appointments"].includes(layout) ? 1 : 2,
    );
    if (layout.endsWith("overlay")) {
      const overlay = page.locator(
        layout === "bookings-overlay"
          ? ".reception-booking-panel"
          : ".reception-queue-panel",
      );
      const base = page.locator(
        layout === "bookings-overlay"
          ? ".reception-queue-panel"
          : ".reception-booking-panel",
      );
      const a = (await overlay.boundingBox())!,
        b = (await base.boundingBox())!;
      expect(
        Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
      ).toBeGreaterThan(100);
      expect(a.width).toBeLessThan(b.width);
      const footer = (await page.locator(".attribution").boundingBox())!;
      expect(a.y + a.height).toBeLessThanOrEqual(footer.y);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() =>
      window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
    );
    await page.screenshot({
      path: `../.local/reception-evidence/layout-ar-light-${layout}.png`,
      fullPage: true,
    });
  }
});

test("saved views persist filters columns and density without transient search", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  await page.getByText("Search, status and priority", { exact: true }).click();
  await page.getByLabel("Search queue", { exact: true }).fill("Nour");
  await page
    .getByRole("combobox", { name: "Queue status", exact: true })
    .selectOption("waiting");
  await page
    .getByRole("button", { name: "Customize desk", exact: true })
    .click();
  const custom = page.locator(".reception-customization");
  await custom
    .getByRole("combobox", { name: "Density", exact: true })
    .selectOption("compact");
  await custom.getByLabel("Source", { exact: true }).uncheck();
  await custom
    .getByLabel("View name", { exact: true })
    .fill("Waiting children");
  await custom
    .getByRole("button", { name: "Add saved view", exact: true })
    .click();
  await custom
    .getByRole("button", { name: "Save workspace view", exact: true })
    .click();
  await expect.poll(() => f.mutations.length).toBe(1);
  const saved = f.mutations[0].body;
  expect(saved.density).toBe("compact");
  expect(saved.columns).not.toContain("source");
  expect(saved.views[0].filters.status).toBe("waiting");
  expect(saved.views[0].filters).not.toHaveProperty("search");
  expect(JSON.stringify(saved)).not.toContain("Nour");
  await page.reload();
  await expect(
    page.locator(".reception-queue-panel .reception-queue-table"),
  ).toHaveClass(/compact/);
  await expect(
    page.getByRole("button", { name: "Waiting children", exact: true }),
  ).toBeVisible();
});
test("drag resize remains bounded and collapse restores both panels", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  const separator = page.getByRole("separator", { name: "Queue width" });
  await expect(separator).toBeVisible();
  const box = (await separator.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(page.viewportSize()!.width - 8, box.y + 30, {
    steps: 12,
  });
  await page.mouse.up();
  await expect(separator).toHaveAttribute("aria-valuenow", "65");
  await page
    .getByRole("button", { name: "Collapse queue", exact: true })
    .click();
  await expect(page.locator(".reception-queue-panel")).toBeHidden();
  await page
    .getByRole("button", { name: "Restore queue", exact: true })
    .click();
  await expect(page.locator(".reception-queue-panel")).toBeVisible();
  await page
    .getByRole("button", { name: "Collapse appointments", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Restore appointments", exact: true })
    .click();
  await expect(page.locator(".reception-booking-panel")).toBeVisible();
});

test("mobile single layouts reconcile the opposite tab and saved preferences", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(page.locator(".reception-queue-panel")).toBeVisible();
  await page
    .getByRole("button", { name: "Customize desk", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Layout", exact: true })
    .selectOption("appointments");
  await expect(page.locator(".reception-booking-panel")).toBeVisible();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Save workspace view", exact: true })
    .click();
  await expect.poll(() => f.mutations.length).toBe(1);
  await page.reload();
  await expect(page.locator(".reception-booking-panel")).toBeVisible();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Customize desk", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Layout", exact: true })
    .selectOption("queue");
  await expect(page.locator(".reception-queue-panel")).toBeVisible();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(1);
});

test("appointment source preserves multiword editing and normalizes requests", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["appointments.manage"],
  });
  await page.getByText("More appointment filters", { exact: true }).click();
  const source = page.getByLabel("Appointment source", { exact: true });
  await source.pressSequentially("phone call");
  await expect(source).toHaveValue("phone call");
  await expect
    .poll(() =>
      f.requests.filter((path) => path.includes("/appointments?")).at(-1),
    )
    .toContain("source=phone+call");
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
  await page
    .getByRole("button", { name: "Customize desk", exact: true })
    .click();
  await page
    .locator(".reception-customization")
    .getByLabel("Age", { exact: true })
    .check();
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
    queue.getByRole("cell", { name: "Birth date not recorded", exact: true }),
  ).toBeVisible();
});
