import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function directory(
  page: Page,
  lang: "ar" | "en",
  width = 1440,
  permissions = ["*"],
) {
  await page.setViewportSize({ width, height: 1000 });
  await receptionFixture(page, {
    lang,
    permissions,
    path: "/staff/patients",
  });
  let patient = {
    id: "directory-patient",
    patientNumber: "2046",
    name: "Directory patient",
    nationalId: "",
    dob: "2023-05-01",
    gender: "female",
    phone: "01000000001",
    address: "Alexandria",
    version: 3,
    contacts: [
      {
        name: "Patient mother",
        relationship: "Mother",
        phone: "01000000002",
        address: "Family address",
      },
    ],
    guardians: [
      { name: "Patient father", relationship: "Father", phone: "01000000003" },
    ],
  };
  const reads: URL[] = [],
    writes: any[] = [];
  await page.route("**/api/v1/staff/patients?**", (route) => {
    const url = new URL(route.request().url());
    reads.push(url);
    const offset = Number(url.searchParams.get("offset") || 0);
    const search = (url.searchParams.get("search") || "").toLowerCase();
    const matches = [
      patient.name,
      patient.patientNumber,
      patient.phone,
      patient.address,
    ].some((value) => value.toLowerCase().includes(search));
    return route.fulfill({
      json: {
        data: offset
          ? [{ ...patient, id: "second", name: "Second page patient" }]
          : matches
            ? [patient]
            : [],
      },
      headers: {
        "X-Has-More": String(!offset && matches),
        "X-Page-Limit": "10",
      },
    });
  });
  await page.route("**/api/v1/staff/patients/directory-patient", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      writes.push(body);
      patient = { ...patient, ...body, version: patient.version + 1 };
    }
    return route.fulfill({ json: { data: patient } });
  });
  await page.route("**/api/v1/staff/visits?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "previous-visit",
            arrivedAt: "2026-10-01T09:00:00Z",
            status: "completed",
            chiefComplaint: "Previous complaint",
          },
        ],
      },
    }),
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: patient.name, exact: true }),
  ).toBeVisible();
  return { reads, writes };
}

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440]) {
    test(`${lang} compact patient directory filters while typing and paginates at ${width}px`, async ({
      page,
    }) => {
      const f = await directory(page, lang, width);
      const root = page.locator(".patient-directory");
      const search = root.getByPlaceholder(
        lang === "ar"
          ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
          : "Patient name, patient number, phone or address",
      );
      await expect(root.locator("th")).toHaveText(
        lang === "ar"
          ? ["الاسم", "رقم الملف", "الهاتف", "العنوان"]
          : ["Name", "Record ID", "Phone", "Address"],
      );
      await root
        .getByRole("button", {
          name: lang === "ar" ? "الصفحة التالية" : "Next page",
          exact: true,
        })
        .click();
      await expect(root).toContainText("Second page patient");
      await search.fill("A");
      await expect
        .poll(() => f.reads.at(-1)?.searchParams.get("search"))
        .toBe("A");
      expect(f.reads.at(-1)?.searchParams.get("offset") || "0").toBe("0");
      await expect(
        root.getByLabel(lang === "ar" ? "الصفحة 1" : "Page 1", { exact: true }),
      ).toBeVisible();
      const bounds = await root.locator(".toolbar").evaluate((el) => {
        const search = el.querySelector(".search")!.getBoundingClientRect();
        const button = el
          .querySelector(":scope > button")!
          .getBoundingClientRect();
        return {
          center: Math.abs(
            search.y + search.height / 2 - button.y - button.height / 2,
          ),
          height: el.closest(".patient-directory")!.getBoundingClientRect()
            .height,
        };
      });
      if (width > 600) expect(bounds.center).toBeLessThanOrEqual(1);
      expect(bounds.height).toBeLessThan(400);
      await search.fill("no matching patient");
      await expect(root.locator("tbody tr")).toHaveCount(0);
      await search.fill("");
      await expect(
        root.getByRole("button", { name: "Directory patient", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`directory-${lang}-${width}.png`),
        fullPage: true,
      });
    });

    test(`${lang} patient profile combines identity, contacts, edits and previous visits at ${width}px`, async ({
      page,
    }) => {
      const f = await directory(page, lang, width);
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      const profile = page.locator(".patient-profile");
      await expect(profile).toContainText(
        lang === "ar" ? "الرقم القومى" : "National ID",
      );
      await expect(profile).toContainText(lang === "ar" ? "السن" : "Age");
      await expect(profile).toContainText(
        lang === "ar" ? "جهات الاتصال والاسرة" : "Contacts and family",
      );
      await expect(profile).toContainText("Patient mother");
      await expect(profile).toContainText("Patient father");
      await profile
        .getByRole("button", {
          name:
            lang === "ar" ? "تعديل البيانات الأساسية" : "Edit basic details",
          exact: true,
        })
        .click();
      const edit = page.getByRole("dialog", {
        name: lang === "ar" ? "تعديل البيانات الأساسية" : "Edit basic details",
        exact: true,
      });
      await edit.locator('[name="address"]').fill("Updated patient address");
      await edit.locator('[name="reason"]').fill("Verified with family");
      await edit
        .getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        })
        .click();
      await expect(edit).toHaveCount(0);
      await expect(profile).toContainText("Updated patient address");
      expect(f.writes).toHaveLength(1);
      await page.screenshot({
        path: test.info().outputPath(`profile-basic-${lang}-${width}.png`),
        fullPage: true,
      });
      expect(f.writes[0]).toMatchObject({
        version: 3,
        guardians: [
          {
            name: "Patient father",
            relationship: "Father",
            phone: "01000000003",
          },
        ],
        contacts: [
          {
            name: "Patient mother",
            relationship: "Mother",
            phone: "01000000002",
            address: "Family address",
          },
        ],
      });
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
          exact: true,
        })
        .click();
      await expect(profile).toContainText("Previous complaint");
      await page.screenshot({
        path: test.info().outputPath(`profile-${lang}-${width}.png`),
        fullPage: true,
      });
    });
  }

test("directory add patient uses the desk patient-only registration dialog", async ({
  page,
}) => {
  await directory(page, "ar");
  const writes: { path: string; body: any }[] = [];
  let created: any;
  await page.route("**/api/v1/staff/patients", (route) => {
    const body = route.request().postDataJSON();
    writes.push({ path: new URL(route.request().url()).pathname, body });
    created = {
      ...body,
      id: "created-directory-patient",
      patientNumber: "2047",
      version: 1,
    };
    return route.fulfill({ json: { data: created } });
  });
  await page.route(
    "**/api/v1/staff/patients/created-directory-patient",
    (route) => route.fulfill({ json: { data: created } }),
  );
  await page.route("**/api/v1/staff/visits", (route) => {
    writes.push({
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ json: { data: {} } });
  });
  await page.locator(".patient-directory .toolbar > button").click();
  const dialog = page.getByRole("dialog", { name: "تسجيل مريض", exact: true });
  await expect(
    dialog.locator("#registration-new-patient-fields"),
  ).toBeVisible();
  await expect(
    dialog.locator(".registration-visit-fields, .registration-price"),
  ).toHaveCount(0);
  const fields = dialog.locator("#registration-new-patient-fields");
  await fields.locator('[name="name"]').fill("New directory patient");
  await fields.locator('[name="dob"]').fill("2023-02-15");
  await fields.locator('input[name="gender"][value="male"]').check();
  await fields.locator('[name="phone"]').fill("01022222222");
  await fields.locator('[name="address"]').fill("New patient address");
  await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".patient-profile")).toContainText("2047");
  expect(writes).toHaveLength(1);
  expect(writes[0].path).toBe("/api/v1/staff/patients");
  expect(writes[0].body).toMatchObject({
    name: "New directory patient",
    address: "New patient address",
  });
});

test("header chat sits between install and language controls", async ({
  page,
}) => {
  await directory(page, "ar");
  const order = await page
    .locator(".preference-controls")
    .evaluate((el) =>
      Array.from(el.children).map((button) =>
        button.getAttribute("aria-label"),
      ),
    );
  const chat = await page.locator(".system-chat").getAttribute("aria-label");
  expect(order.indexOf(chat)).toBe(1);
  expect(
    await page
      .locator(".preference-controls > button")
      .nth(0)
      .locator("svg.lucide-download")
      .count(),
  ).toBe(1);
  expect(
    await page
      .locator(".preference-controls > button")
      .nth(2)
      .locator("svg.lucide-globe")
      .count(),
  ).toBe(1);
});

test("registry readers can review previous visits without an edit action", async ({
  page,
}) => {
  await directory(page, "en", 1440, ["patients.read"]);
  await page
    .getByRole("button", { name: "Directory patient", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Edit basic details", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Previous visits", exact: true })
    .click();
  await expect(page.locator(".patient-profile")).toContainText(
    "Previous complaint",
  );
});

test("doctor patient navigation retains the dedicated patient-file workspace", async ({
  page,
}) => {
  await receptionFixture(page, {
    lang: "ar",
    permissions: ["*"],
    role: "doctor",
    path: "/staff/patients",
  });
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".doctor-patients")).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "تطبيقات الطبيب", exact: true })
    .getByRole("button", { name: "ملفات المرضى", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/patient-file$/);
  await expect(page.locator(".patient-file")).toBeVisible();
});
