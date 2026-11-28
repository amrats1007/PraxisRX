import { expect, test, type Page } from "@playwright/test";
import {
  registrationDesignFixture,
  serveRegistrationBuild,
} from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

for (const width of [1440, 390])
  test(`Arabic ${width}px combined registration keeps birth tabs above date and age inputs`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1080 });
    const f = await registrationDesignFixture(page, { lang: "ar" }),
      deskSearch = page.locator(".reception-patient-search .patient-search");
    await deskSearch
      .getByRole("combobox")
      .fill("Synthetic unmatched child for layout");
    await deskSearch
      .getByRole("option", { name: "تسجيل مريض جديد", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
        name: "حجز وتسجيل",
        exact: true,
      }),
      birth = dialog.locator(".patient-birth-fields"),
      choice = birth.getByRole("radiogroup", {
        name: "إدخال السن أو تاريخ الميلاد",
        exact: true,
      }),
      dob = birth.getByLabel("تاريخ الميلاد", { exact: true });
    const gaps: { mode: string; gap: number[]; rightDelta: number }[] = [];
    const expectTabsBeforeInputs = async (mode: string) => {
      const tabs = (await choice.boundingBox())!,
        fields = await birth
          .locator('.numeric-date-control, input[type="number"]')
          .evaluateAll((inputs) =>
            inputs.map((input) => {
              const box = input.getBoundingClientRect();
              return {
                y: box.top,
                bottom: box.bottom,
                width: box.width,
                right: box.right,
              };
            }),
          );
      const rightDelta =
        tabs.x + tabs.width - Math.max(...fields.map((field) => field.right));
      gaps.push({
        mode,
        gap: fields.map((field) => field.y - tabs.y - tabs.height),
        rightDelta,
      });
      expect(fields.length).toBeGreaterThan(0);
      expect(
        Math.abs(rightDelta),
        "RTL birth-mode tabs must align with the date or age row's right edge",
      ).toBeLessThanOrEqual(2);
      for (const field of fields) {
        expect(field.width).toBeGreaterThan(40);
        expect(
          tabs.y + tabs.height,
          "Birth-mode tabs must not overlap a date or age input",
        ).toBeLessThanOrEqual(field.y + 1);
      }
    };
    await expect(dialog).toBeVisible();
    await expect(dob).toBeVisible();
    await expect(
      choice.locator("label").filter({ hasText: "تاريخ الميلاد" }),
    ).toHaveCount(1);
    await expect(
      birth.locator(
        ":scope > label.field > span:not(.numeric-date-control):visible",
      ),
    ).toHaveCount(0);
    await expectTabsBeforeInputs("dob");
    await dob.fill("2023/05/01");
    await page.screenshot({
      path: test.info().outputPath(`combined-birth-dob-${width}.png`),
      fullPage: true,
    });
    if (width === 1440)
      await birth.screenshot({
        path: test.info().outputPath("combined-birth-dob-closeup-1440.png"),
      });
    await birth.getByRole("radio", { name: "إدخال السن", exact: true }).check();
    const units = ["السنوات", "الشهور", "الأيام"];
    for (const [index, unit] of units.entries()) {
      const input = birth.getByRole("spinbutton", { name: unit, exact: true });
      await expect(input).toBeVisible();
      await input.fill(String([3, 2, 1][index]));
    }
    await expectTabsBeforeInputs("age");
    await expect(birth.locator('input[type="date"]')).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath(`combined-birth-age-${width}.png`),
      fullPage: true,
    });
    if (width === 1440)
      await birth.screenshot({
        path: test.info().outputPath("combined-birth-age-closeup-1440.png"),
      });
    await birth
      .getByRole("radio", { name: "استخدام تاريخ الميلاد", exact: true })
      .check();
    await expect(dob).toHaveValue("2023/05/01");
    await expectTabsBeforeInputs("dob-return");
    await test.info().attach("birth-input-gaps.json", {
      body: JSON.stringify(gaps, null, 2),
      contentType: "application/json",
    });
    await noOverflow(page);
    expect(f.mutations).toEqual([]);
  });

test("Arabic outside-click dismisses desk and modal suggestions without clearing query, selected patient or draft", async ({
  page,
}) => {
  const f = await registrationDesignFixture(page, { lang: "ar" }),
    deskSearch = page.locator(".reception-patient-search .patient-search"),
    input = deskSearch.getByRole("combobox"),
    results = deskSearch.getByRole("listbox");
  await input.fill("Nour");
  await expect(
    results.getByRole("option").filter({ hasText: f.patient.name }),
  ).toBeVisible();
  await input.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
  await page.locator(".reception-queue-panel > header h2").click();
  await expect(results).toHaveCount(0);
  await expect(input).toHaveValue("Nour");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).not.toHaveAttribute("aria-activedescendant", /.+/);
  expect(f.mutations).toEqual([]);
  await input.focus();
  await expect(results).toBeVisible();
  await results.getByRole("option").filter({ hasText: f.patient.name }).click();
  const dialog = page.getByRole("dialog"),
    identity = dialog.getByRole("region", {
      name: "بيانات المريض المختار",
      exact: true,
    }),
    notes = dialog.getByLabel("ملاحظات", { exact: true }),
    modalInput = dialog.getByRole("combobox", {
      name: "البحث عن المريض",
      exact: true,
    });
  await expect(identity).toContainText(f.patient.name);
  await notes.fill("Synthetic draft preserved after dismissing search");
  await modalInput.fill("Nour");
  await expect(dialog.getByRole("listbox")).toBeVisible();
  await dialog.getByRole("heading").first().click();
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await expect(modalInput).toHaveValue("Nour");
  await expect(identity).toContainText(f.patient.name);
  await expect(notes).toHaveValue(
    "Synthetic draft preserved after dismissing search",
  );
  await modalInput.focus();
  await expect(dialog.getByRole("listbox")).toBeVisible();
  await modalInput.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(notes).toHaveValue(
    "Synthetic draft preserved after dismissing search",
  );
  expect(f.mutations).toEqual([]);
});

test("English dismissed pending patient search stays closed when its response arrives and can reopen for selection", async ({
  page,
}) => {
  const f = await registrationDesignFixture(page, { lang: "en" });
  let release!: () => void, requested!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve)),
    started = new Promise<void>((resolve) => (requested = resolve));
  await page.route("**/api/v1/staff/patients?**", async (route) => {
    requested();
    await held;
    await route.fulfill({ json: { data: [f.patient] } });
  });
  const area = page.locator(".reception-patient-search .patient-search"),
    input = area.getByRole("combobox"),
    results = area.getByRole("listbox"),
    response = page.waitForResponse((reply) =>
      new URL(reply.url()).pathname.endsWith("/staff/patients"),
    );
  await input.fill("Nour");
  await started;
  await page.locator(".reception-queue-panel > header h2").click();
  await expect(input).toHaveAttribute("aria-expanded", "false");
  release();
  await (await response).finished();
  await expect(results).toHaveCount(0);
  await expect(input).toHaveValue("Nour");
  expect(f.mutations).toEqual([]);
  await input.focus();
  await expect(results).toBeVisible();
  await results.getByRole("option").filter({ hasText: f.patient.name }).click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("region", { name: "Selected Patient Details", exact: true }),
  ).toContainText(f.patient.name);
  expect(f.mutations).toEqual([]);
});

for (const width of [1440, 390])
  test(`Arabic ${width}px list header controls stay adjacent and waiting counts stay centered`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1080 });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, {
      lang: "ar",
      permissions: ["queue.read", "appointments.manage"],
    });
    const queue = page.locator(".reception-queue-panel"),
      booking = page.locator(".reception-booking-panel");
    await expect(booking).toHaveAccessibleName("قائمة الحجز");
    await expect(
      booking.getByRole("heading", { name: "قائمة الحجز", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "الحجوزات تظهر في قائمتها · يبدأ الدور بعد الضغط على أيقونة الحضور",
        { exact: true },
      ),
    ).toHaveCount(0);
    for (const [panel, collapseLabel] of [
      [queue, "طي الدور"],
      [booking, "طي المواعيد"],
    ] as const) {
      const filter = panel.getByRole("button", { name: "تصفية", exact: true }),
        collapse = panel.getByRole("button", {
          name: collapseLabel,
          exact: true,
        });
      await expect(filter).toBeVisible();
      await expect(
        panel.getByRole("button", { name: "الفلاتر", exact: true }),
      ).toHaveCount(0);
      const a = (await filter.boundingBox())!,
        b = (await collapse.boundingBox())!;
      expect(
        Math.abs(a.y + a.height / 2 - b.y - b.height / 2),
      ).toBeLessThanOrEqual(2);
      const gap = Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width);
      expect(gap).toBeGreaterThanOrEqual(-1);
      expect(gap).toBeLessThanOrEqual(12);
      await expect(filter).toHaveAttribute("aria-expanded", "false");
      await filter.click();
      await expect(filter).toHaveAttribute("aria-expanded", "true");
      await filter.click();
      await expect(filter).toHaveAttribute("aria-expanded", "false");
    }
    const header = (await queue.locator(":scope > header").boundingBox())!,
      counts = (await queue
        .locator(":scope > header > .reception-queue-counts")
        .boundingBox())!;
    expect(
      Math.abs(counts.x + counts.width / 2 - header.x - header.width / 2),
    ).toBeLessThanOrEqual(2);
    await expect(queue.locator(".reception-queue-counts")).toContainText(
      "منتظر",
    );
    await expect(queue.locator(".reception-queue-counts")).toContainText(
      "بالغرفة",
    );
    await noOverflow(page);
    await page.screenshot({
      path: test.info().outputPath(`list-headers-${width}.png`),
      fullPage: true,
    });
    expect(f.mutations).toEqual([]);
  });

for (const [lang, width] of [
  ["ar", 1440],
  ["ar", 390],
  ["en", 1440],
] as const)
  test(`${lang} ${width}px patient-only date label stays accessible and empty contacts stay compact before Save`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1080 });
    const f = await registrationDesignFixture(page, {
      lang,
      patientOnly: true,
    });
    await page
      .locator(".reception-heading-actions")
      .getByRole("button", {
        name: f.ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog"),
      birth = dialog.locator(".patient-birth-fields"),
      dobLabel = f.ar ? "تاريخ الميلاد" : "Date of Birth",
      dob = dialog.getByLabel(dobLabel, { exact: true }),
      contacts = dialog.locator(".registration-contact-details"),
      save = dialog.getByRole("button", {
        name: f.ar ? "حفظ" : "Save",
        exact: true,
      });
    // Age is the default; switch to the date entry before checking its label.
    await birth
      .getByRole("radio", {
        name: f.ar ? "استخدام تاريخ الميلاد" : "Use Date of Birth",
        exact: true,
      })
      .check();
    await expect(dob).toHaveCount(1);
    await expect(dob).toBeVisible();
    await expect(dob).toHaveAttribute("type", "text");
    await expect(birth.getByText(dobLabel, { exact: true })).toHaveCount(1);
    await expect(
      birth.locator(
        ":scope > label.field > span:not(.numeric-date-control):visible",
      ),
    ).toHaveCount(0);
    await dob.fill(f.ar ? "2023/05/01" : "01/05/2023");
    await birth
      .getByRole("radio", {
        name: f.ar ? "إدخال السن" : "Enter Age",
        exact: true,
      })
      .check();
    await expect(
      birth.getByRole("spinbutton", {
        name: f.ar ? "السنوات" : "Years",
        exact: true,
      }),
    ).toBeVisible();
    await birth
      .getByRole("radio", {
        name: f.ar ? "استخدام تاريخ الميلاد" : "Use Date of Birth",
        exact: true,
      })
      .check();
    await expect(dob).toHaveValue(f.ar ? "2023/05/01" : "01/05/2023");
    await expect(contacts).toHaveAttribute("open", "");
    await contacts
      .getByRole("button", {
        name: f.ar ? "حذف جهة اتصال 1" : "Remove Contact Person 1",
        exact: true,
      })
      .click();
    await expect(contacts.locator("input")).toHaveCount(0);
    const summary = (await contacts.locator(":scope > summary").boundingBox())!,
      add = (await contacts
        .getByRole("button", {
          name: f.ar ? "إضافة جهة اتصال" : "Add Contact Person",
          exact: true,
        })
        .boundingBox())!;
    expect(
      add.y - summary.y - summary.height,
      "Empty contact section should keep its add action close to the summary",
    ).toBeLessThanOrEqual(24);
    await expect(save).toBeVisible();
    await expect(
      dialog.getByRole("button", {
        name: f.ar ? "حفظ المريض" : "Save Patient",
        exact: true,
      }),
    ).toHaveCount(0);
    await noOverflow(page);
    await page.screenshot({
      path: test.info().outputPath(`patient-only-${lang}-${width}.png`),
      fullPage: true,
    });
    const writes: { path: string; body: any }[] = [];
    await page.route("**/api/v1/staff/patients", async (route) => {
      const req = route.request();
      if (req.method() !== "POST") return route.fallback();
      writes.push({
        path: new URL(req.url()).pathname,
        body: req.postDataJSON(),
      });
      await route.fulfill({
        json: {
          data: { ...req.postDataJSON(), id: "polish-patient", version: 1 },
        },
      });
    });
    await dialog.locator('[name="name"]').fill("Synthetic polish patient");
    await dialog.locator('[data-phone-name="phone"]').fill("01044444444");
    await dialog.locator('input[name="gender"][value="female"]').check();
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([
      {
        path: "/api/v1/staff/patients",
        body: expect.objectContaining({
          name: "Synthetic polish patient",
          dob: "2023-05-01",
          contacts: [],
        }),
      },
    ]);
    expect(f.mutations).toEqual([]);
  });
