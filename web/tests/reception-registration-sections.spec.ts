import { expect, test, type Locator, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { fillRegistrationTime } from "./helpers/holiday-availability-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function fixture(page: Page, lang: "ar" | "en", combined = false) {
  const f = await receptionFixture(page, {
    permissions: combined
      ? [
          "queue.read",
          "queue.manage",
          "appointments.manage",
          "patients.read",
          "patients.register",
          "visits.intake",
          "results.capture",
        ]
      : ["patients.register"],
    lang,
  });
  await page.route("**/api/v1/staff/visits", (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const body = request.postDataJSON();
    writes.push({
      path: new URL(request.url()).pathname,
      key: request.headers()["idempotency-key"],
      body,
    });
    return route.fulfill({
      json: {
        data: { ...body, id: "sections-new-visit", version: 1, queueOrder: 2 },
      },
    });
  });
  const writes: { path: string; key?: string; body: any }[] = [];
  await page.route("**/api/v1/staff/patients", (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const body = request.postDataJSON();
    writes.push({
      path: new URL(request.url()).pathname,
      key: request.headers()["idempotency-key"],
      body,
    });
    return route.fulfill({
      json: { data: { ...body, id: "sections-new-patient", version: 1 } },
    });
  });
  const ar = lang === "ar";
  if (combined) {
    const search = page.locator(".reception-patient-search");
    await search.getByRole("combobox").fill("No match for sections patient");
    await search
      .getByRole("option", {
        name: ar ? "تسجيل مريض جديد" : "Register New Patient",
        exact: true,
      })
      .click();
  } else {
    await page
      .locator(".reception-heading-actions")
      .getByRole("button", {
        name: ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
  }
  const dialog = page.getByRole("dialog", {
      name: combined
        ? ar
          ? "حجز وتسجيل"
          : "Booking and Registration"
        : ar
          ? "تسجيل مريض"
          : "Register Patient",
      exact: true,
    }),
    contacts = dialog.locator(".registration-contact-details");
  await expect(dialog).toBeVisible();
  return { ...f, ar, writes, dialog, contacts };
}

async function fillPatient(dialog: Locator) {
  const fields = dialog.locator("#registration-new-patient-fields");
  await fields.locator('[name="name"]').fill("Synthetic sections patient");
  await fields.locator('[name="dob"]').fill("2023-05-01");
  const gender = fields.locator('select[name="gender"]');
  if (await gender.count()) await gender.selectOption("female");
  else
    await fields
      .locator('input[type="radio"][name="gender"][value="female"]')
      .check();
  await fields.locator('[data-phone-name="phone"]').fill("01099999999");
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} default-open contact section displays its optional first row`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await expect(f.contacts).toHaveAttribute("open", "");
    await expect(f.contacts.locator("input")).toHaveCount(4);
    for (const label of f.ar
      ? ["الاسم 1", "الهاتف 1", "صلة القرابة 1", "العنوان 1"]
      : ["Name 1", "Phone 1", "Relationship 1", "Address 1"])
      await expect(f.contacts.getByLabel(label, { exact: true })).toBeVisible();
    await f.contacts.locator("summary").click();
    await f.contacts.locator("summary").click();
    await expect(f.contacts.locator("input")).toHaveCount(4);
    await f.contacts
      .getByRole("button", {
        name: f.ar ? "حذف جهة اتصال 1" : "Remove Contact Person 1",
        exact: true,
      })
      .click();
    await expect(f.contacts.locator("input")).toHaveCount(0);
    await f.contacts.locator("summary").click();
    await f.contacts.locator("summary").click();
    await expect(f.contacts.locator("input")).toHaveCount(0);
    expect(f.writes).toEqual([]);
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} reopening registration preserves one entered draft contact`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await expect(f.contacts).toHaveAttribute("open", "");
    await f.contacts
      .getByLabel(f.ar ? "الاسم 1" : "Name 1", { exact: true })
      .fill("Synthetic relative");
    await f.contacts
      .getByLabel(f.ar ? "صلة القرابة 1" : "Relationship 1", { exact: true })
      .fill("aunt");
    await f.contacts
      .getByLabel(f.ar ? "العنوان 1" : "Address 1", { exact: true })
      .fill("Saved contact draft address");
    await f.dialog.press("Escape");
    await page
      .locator(".reception-heading-actions")
      .getByRole("button", {
        name: f.ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
    await expect(f.contacts).toHaveAttribute("open", "");
    await expect(f.contacts.locator("input")).toHaveCount(4);
    await expect(
      f.contacts.getByLabel(f.ar ? "الاسم 1" : "Name 1", { exact: true }),
    ).toHaveValue("Synthetic relative");
    await expect(
      f.contacts.getByLabel(f.ar ? "العنوان 1" : "Address 1", { exact: true }),
    ).toHaveValue("Saved contact draft address");
    expect(f.writes).toEqual([]);
  });

  test(`${lang} an untouched automatic contact does not block saving or enter the payload`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await expect(f.contacts).toHaveAttribute("open", "");
    await expect(f.contacts.locator("input")).toHaveCount(4);
    await fillPatient(f.dialog);
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].path).toBe("/api/v1/staff/patients");
    expect(f.writes[0].body.contacts).toEqual([]);
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} a partially entered automatic contact requires name and relationship`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await expect(f.contacts).toHaveAttribute("open", "");
    await fillPatient(f.dialog);
    const name = f.contacts.getByLabel(f.ar ? "الاسم 1" : "Name 1", {
        exact: true,
      }),
      relationship = f.contacts.getByLabel(
        f.ar ? "صلة القرابة 1" : "Relationship 1",
        { exact: true },
      ),
      save = f.dialog.getByRole("button", {
        name: f.ar ? "حفظ" : "Save",
        exact: true,
      });
    await f.contacts
      .getByLabel(f.ar ? "الهاتف 1" : "Phone 1", { exact: true })
      .fill("01011111111");
    await save.click();
    await expect(name).toBeFocused();
    expect(f.writes).toEqual([]);
    await name.fill("Synthetic aunt");
    await save.click();
    await expect(relationship).toBeFocused();
    expect(f.writes).toEqual([]);
    await relationship.fill("aunt");
    await save.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body.contacts).toEqual([
      {
        name: "Synthetic aunt",
        phone: "01011111111",
        relationship: "aunt",
        address: "",
      },
    ]);
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} arrival time is the last editable section and preserves the chosen slot`, async ({
    page,
  }) => {
    const f = await fixture(page, lang, true),
      time = f.dialog.locator(".registration-arrival-time");
    await expect(time).toBeVisible();
    const order = await f.dialog.evaluate((dialog) => {
      const time = dialog.querySelector(".registration-arrival-time")!,
        complaint = dialog.querySelector(".registration-intake-details")!,
        measurements = dialog.querySelector(".registration-intake-details")!,
        footer = dialog.querySelector(".reception-dialog-footer")!,
        before = (a: Node, b: Node) =>
          !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return {
        afterComplaint: before(complaint, time),
        afterMeasurements: before(measurements, time),
        beforeFooter: before(time, footer),
        laterEditableFields: Array.from(
          dialog.querySelectorAll("input, select, textarea"),
        )
          .filter((field) => !time.contains(field) && before(time, field))
          .map((field) => field.getAttribute("aria-label") || field.tagName),
      };
    });
    expect(order).toEqual({
      afterComplaint: true,
      afterMeasurements: true,
      beforeFooter: true,
      laterEditableFields: [],
    });
    await fillPatient(f.dialog);
    await time.locator("summary").click();
    const chosen = "2026-10-13T10:25",
      expected = await page.evaluate(
        (value) => new Date(value).toISOString(),
        chosen,
      );
    await fillRegistrationTime(time, chosen);
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.writes.map((write) => write.path)).toEqual([
      "/api/v1/staff/patients",
      "/api/v1/staff/visits",
    ]);
    expect(f.writes[1].body).toMatchObject({
      patientId: "sections-new-patient",
      slotAt: expected,
    });
    expect(f.mutations).toEqual([]);
  });
}
