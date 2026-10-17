import { expect, test, type Locator, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(page: Page, lang: "ar" | "en" = "en") {
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, { permissions: ["*"], lang });
  const patients = [
    {
      id: "switch-patient-a",
      patientNumber: "3101",
      name: "Synthetic Patient A",
      dob: "2022-05-01",
      gender: "female",
      phone: "01000000301",
      address: "Synthetic home A",
      version: 1,
    },
    {
      id: "switch-patient-b",
      patientNumber: "3102",
      name: "Synthetic Patient B",
      dob: "2023-06-02",
      gender: "male",
      phone: "01000000302",
      address: "Synthetic home B",
      version: 1,
    },
  ];
  await page.route("**/api/v1/staff/patients?**", (route) => {
    const q = new URL(route.request().url()).searchParams.get("search") || "";
    return route.fulfill({
      json: {
        data: patients.filter(
          (patient) => patient.patientNumber === q || patient.name.includes(q),
        ),
      },
    });
  });
  await page.route("**/api/v1/staff/patients/switch-patient-*", (route) =>
    route.fulfill({
      json: {
        data: patients.find((patient) =>
          new URL(route.request().url()).pathname.endsWith(patient.id),
        ),
      },
    }),
  );
  const writes: { path: string; body: any; key?: string }[] = [];
  await page.route("**/api/v1/staff/appointments", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const request = route.request(),
      body = request.postDataJSON();
    writes.push({
      path: new URL(request.url()).pathname,
      body,
      key: request.headers()["idempotency-key"],
    });
    return route.fulfill({
      json: {
        data: {
          ...body,
          id: "switch-booking",
          bookingDay: body.day,
          bookingOrder: body.bookingOrder || 3,
          startAt: "",
          status: "scheduled",
          version: 1,
        },
      },
    });
  });
  await page
    .locator(".reception-heading-actions")
    .getByRole("button", {
      name: lang === "ar" ? "تسجيل/حجز زيارة" : "Register / book visit",
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog"),
    search = dialog.getByRole("combobox", {
      name: lang === "ar" ? "البحث عن المريض" : "Search patient",
      exact: true,
    }),
    identity = dialog.locator(".reception-registration-identity");
  const choose = async (index: number) => {
    await search.fill(patients[index].patientNumber);
    await dialog
      .locator(".registration-search-section")
      .getByRole("option")
      .filter({ hasText: patients[index].name })
      .click();
  };
  return { ...f, patients, writes, dialog, search, identity, choose };
}

async function addClinicalDetails(dialog: Locator, ar: boolean) {
  await dialog.locator(".registration-complaint-details > summary").click();
  await dialog
    .getByLabel(ar ? "الشكوى الرئيسية" : "Chief complaint", { exact: true })
    .fill("Synthetic complaint for patient A");
  await dialog.locator(".registration-measurements-details > summary").click();
  await dialog.getByLabel(ar ? "الوزن" : "Weight", { exact: true }).fill("12");
}

test("clean patient selection can change while neutral booking options stay intact", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.choose(0);
  await f.dialog
    .getByRole("button", { name: "Book visit", exact: true })
    .click();
  await f.dialog.getByLabel("Date", { exact: true }).fill("2026-10-20");
  await f.dialog.getByLabel("Booking position", { exact: true }).fill("2");
  await f.dialog
    .getByLabel("Organizational notes", { exact: true })
    .fill("Neutral booking options");
  await f.choose(1);
  await expect(f.identity).toContainText(f.patients[1].name);
  await expect(f.dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    f.dialog.getByLabel("Organizational notes", { exact: true }),
  ).toHaveValue("Neutral booking options");
  await f.dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body).toMatchObject({
    patientId: f.patients[1].id,
    notes: "Neutral booking options",
  });
});

test("Arabic patient switch preserves complaint and measurements while same-patient selection stays safe", async ({
  page,
}) => {
  const f = await fixture(page, "ar");
  await f.choose(0);
  await addClinicalDetails(f.dialog, true);
  await f.choose(1);
  await expect(f.identity).toContainText(f.patients[0].name);
  await expect(f.identity).not.toContainText(f.patients[1].name);
  await expect(f.dialog.getByRole("alert")).toContainText(
    "توجد بيانات مرتبطة بالمريض المختار",
  );
  await expect(
    f.dialog.getByLabel("الشكوى الرئيسية", { exact: true }),
  ).toHaveValue("Synthetic complaint for patient A");
  await expect(f.dialog.getByLabel("الوزن", { exact: true })).toHaveValue("12");
  await expect(f.dialog.locator('input[type="file"]')).toHaveCount(0);
  await f.choose(0);
  await expect(f.dialog.getByRole("alert")).toHaveCount(0);
  await expect(f.identity).toContainText(f.patients[0].name);
  expect(f.writes).toEqual([]);
  expect(f.mutations).toEqual([]);
});

test("removed new-child action cannot discard an existing patient's clinical draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.choose(0);
  await addClinicalDetails(f.dialog, false);
  await expect(
    f.dialog.getByRole("button", {
      name: "New child",
      exact: true,
    }),
  ).toHaveCount(0);
  await f.dialog.press("Escape");
  await page
    .locator(".reception-heading-actions")
    .getByRole("button", {
      name: "Register / book visit",
      exact: true,
    })
    .click();
  await expect(f.identity).toContainText(f.patients[0].name);
  await expect(
    f.dialog.locator("#registration-new-patient-fields"),
  ).toHaveCount(0);
  await f.dialog.locator(".registration-complaint-details > summary").click();
  await expect(
    f.dialog.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Synthetic complaint for patient A");
  await f.dialog
    .locator(".registration-measurements-details > summary")
    .click();
  await expect(f.dialog.getByLabel("Weight", { exact: true })).toHaveValue(
    "12",
  );
  expect(f.writes).toEqual([]);
  expect(f.mutations).toEqual([]);
});

test("confirmed patient creation followed by rejected booking cannot change patient or discard its command state", async ({
  page,
}) => {
  const f = await fixture(page),
    created = {
      ...f.patients[0],
      id: "switch-created",
      name: "Synthetic Created",
    };
  await page.route("**/api/v1/staff/patients", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    f.writes.push({
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    return route.fulfill({ json: { data: created } });
  });
  await page.route("**/api/v1/staff/patients/switch-created", (route) =>
    route.fulfill({ json: { data: created } }),
  );
  let rejected = false;
  await page.route("**/api/v1/staff/appointments", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const request = route.request(),
      body = request.postDataJSON();
    f.writes.push({
      path: new URL(request.url()).pathname,
      body,
      key: request.headers()["idempotency-key"],
    });
    if (!rejected) {
      rejected = true;
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "slot_unavailable",
            message: "Synthetic rejected booking",
          },
        },
      });
    }
    return route.fulfill({
      json: { data: { ...body, id: "switch-retried-booking", version: 1 } },
    });
  });
  await f.dialog.press("Escape");
  const search = page.locator(".reception-patient-search");
  await search.getByRole("combobox").fill(created.name);
  await search
    .getByRole("option", {
      name: "Register new patient",
      exact: true,
    })
    .click();
  const fields = f.dialog.locator("#registration-new-patient-fields");
  await fields.getByLabel("Name", { exact: true }).fill(created.name);
  await fields.getByLabel("Date of birth", { exact: true }).fill(created.dob);
  await fields.getByLabel("Phone", { exact: true }).fill(created.phone);
  await fields
    .getByLabel("Gender", { exact: true })
    .selectOption(created.gender);
  await f.dialog
    .getByRole("button", { name: "Book visit", exact: true })
    .click();
  await f.dialog.getByLabel("Date", { exact: true }).fill("2026-10-20");
  await f.dialog.getByLabel("Booking position", { exact: true }).fill("2");
  await f.dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(f.dialog.getByRole("alert")).toContainText(
    "Synthetic rejected booking",
  );
  await f.choose(1);
  await expect(f.identity).toContainText(created.name);
  await expect(f.dialog.getByRole("alert")).toContainText(
    "There is data linked to the selected patient",
  );
  await expect(
    f.dialog.getByRole("button", {
      name: "New child",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(f.identity).toContainText(created.name);
  await expect(fields).toHaveCount(0);
  await f.dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes.map((write) => write.path)).toEqual([
    "/api/v1/staff/patients",
    "/api/v1/staff/appointments",
    "/api/v1/staff/appointments",
  ]);
  expect(f.writes[1]).toEqual(f.writes[2]);
  expect(f.writes[2].body.patientId).toBe(created.id);
});
