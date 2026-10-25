import { expect, test, type Page } from "@playwright/test";
import {
  defaultIntakeSettings,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function directory(
  page: Page,
  lang: "ar" | "en",
  width = 1440,
  permissions = ["*"],
  visitOrigin: "direct" | "booking" = "direct",
  options: {
    patientCount?: number;
    doctorNote?: string;
    role?: "assistant" | "doctor";
    theme?: "light" | "dark";
  } = {},
) {
  await page.setViewportSize({ width, height: 1000 });
  await receptionFixture(page, {
    lang,
    permissions,
    path: "/staff/patients",
    role: options.role,
    theme: options.theme,
  });
  let patient = {
    id: "directory-patient",
    patientNumber: "2046",
    name: "Directory patient",
    nationalId: "32305010112347",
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
    writes: any[] = [],
    apiReads: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET")
      apiReads.push(new URL(request.url()).pathname);
  });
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
            ? Array.from({ length: options.patientCount || 1 }, (_, index) =>
                index === 0
                  ? patient
                  : {
                      ...patient,
                      id: `directory-patient-${index}`,
                      name: `Directory patient ${index + 1}`,
                      patientNumber: String(2046 + index),
                    },
              )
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
  await page.route("**/api/v1/staff/reception/intake-settings", (route) =>
    route.fulfill({
      json: {
        data: {
          ...defaultIntakeSettings,
          fields: [
            ...defaultIntakeSettings.fields,
            {
              key: "pain",
              nameAr: "درجة الألم",
              nameEn: "Pain score",
              type: "number",
              unit: "",
            },
            {
              key: "fasting",
              nameAr: "صائم",
              nameEn: "Fasting",
              type: "boolean",
              unit: "",
            },
          ],
        },
      },
    }),
  );
  await page.route("**/api/v1/staff/visits?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "previous-visit",
            createdAt: "2026-10-01T08:55:00Z",
            arrivedAt: "2026-10-01T09:00:00Z",
            slotAt: "2026-10-01T08:45:00Z",
            registrationOrigin: visitOrigin,
            visitType: "exam",
            priority: "urgent",
            source: "phone",
            paymentMode: "transfer",
            transferType: "wallet",
            status: "completed",
            chiefComplaint: "Previous complaint",
            notes: "Recorded visit notes",
            doctorNote:
              options.doctorNote || "Recorded physician note\nSecond line",
            roomSessions: [
              {
                enteredAt: "2026-10-01T09:10:00Z",
                exitedAt: "2026-10-01T09:25:00Z",
              },
              { enteredAt: "2026-10-01T09:30:00Z", exitedAt: null },
            ],
            observations: {
              weight: { value: 12.5, unit: "kg" },
              temperature: { value: 37.2, unit: "°C" },
              height: { value: 95, unit: "cm", posture: "standing" },
              pain: { value: 0, unit: "" },
              fasting: { value: false, unit: "" },
            },
          },
        ],
      },
    }),
  );
  await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/staff/patients" &&
        response.request().method() === "GET",
    ),
    page.reload(),
  ]);
  await expect(
    page.getByRole("button", { name: patient.name, exact: true }),
  ).toBeVisible();
  return { reads, writes, apiReads, visitOrigin };
}

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440]) {
    test(`${lang} compact patient directory filters while typing and paginates at ${width}px`, async ({
      page,
    }) => {
      const f = await directory(page, lang, width);
      const root = page.locator(".patient-directory");
      const initialHeight = await root.evaluate(
        (panel) => panel.getBoundingClientRect().height,
      );
      const search = root.getByPlaceholder(
        lang === "ar"
          ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
          : "Patient name, patient number, phone or address",
      );
      await expect(root.locator("th")).toHaveText(
        lang === "ar"
          ? ["الاسم", "رقم الملف", "النوع", "السن", "العنوان"]
          : ["Name", "Record ID", "Gender", "Age", "Address"],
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
      expect(bounds.height).toBe(initialHeight);
      await search.fill("no matching patient");
      await expect(root.locator("tbody tr")).toHaveCount(0);
      expect(
        await root.evaluate((panel) => panel.getBoundingClientRect().height),
      ).toBe(initialHeight);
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
      const f = await directory(
        page,
        lang,
        width,
        ["*"],
        width === 390 ? "direct" : "booking",
      );
      const panelHeights = () =>
        page
          .locator(".patient-directory, .patient-profile")
          .evaluateAll((panels) =>
            panels.map((panel) => panel.getBoundingClientRect().height),
          );
      const [initialHeight] = await panelHeights();
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      const profile = page.locator(".patient-profile");
      expect(await panelHeights()).toEqual([initialHeight, initialHeight]);
      await expect(profile).toContainText(
        lang === "ar" ? "الرقم القومى" : "National ID",
      );
      await expect(profile).toContainText(lang === "ar" ? "السن" : "Age");
      await expect(profile).toContainText(
        lang === "ar" ? "جهات الاتصال والاسرة" : "Contacts and family",
      );
      await expect(profile).toContainText("Patient mother");
      await expect(profile).toContainText("Patient father");
      const header = profile.locator(".patient-directory-profile-header");
      await expect(header.locator("h2, .patient-name-icon")).toHaveCount(0);
      await expect(header).not.toContainText("Directory patient");
      await expect(
        profile
          .locator(".patient-profile-summary")
          .getByText("Directory patient", {
            exact: true,
          }),
      ).toBeVisible();
      const headerBox = (await header.boundingBox())!;
      const editBox = (await header.getByRole("button").boundingBox())!;
      expect(Math.abs(editBox.x - headerBox.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(editBox.width - headerBox.width)).toBeLessThanOrEqual(1);
      await expect(
        profile.locator(".patient-contacts-title .lucide-users"),
      ).toHaveCount(1);
      const contacts = profile.locator(".patient-contacts");
      await expect(contacts.locator("th")).toHaveText(
        lang === "ar"
          ? ["الاسم", "صلة القرابة", "الهاتف", "العنوان"]
          : ["Name", "Relationship", "Phone", "Address"],
      );
      await expect(
        contacts
          .locator("tbody tr")
          .filter({ hasText: "Patient mother" })
          .locator("td")
          .last(),
      ).toHaveText("Family address");
      await expect(
        contacts
          .locator("tbody tr")
          .filter({ hasText: "Patient father" })
          .locator("td")
          .last(),
      ).toHaveText("—");
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "تعديل" : "Edit",
          exact: true,
        })
        .click();
      const edit = page.getByRole("dialog", {
        name: lang === "ar" ? "تعديل البيانات الأساسية" : "Edit basic details",
        exact: true,
      });
      await expect(edit).toHaveClass(/registration-design--patient-only/);
      await expect(edit.locator('[name="name"]')).toHaveValue(
        "Directory patient",
      );
      await expect(edit.locator('[name="nationalId"]')).toHaveValue(
        "32305010112347",
      );
      await expect(edit.locator('[name="dob"]')).toHaveValue("2023-05-01");
      await expect(edit.locator('[name="phone"]')).toHaveValue("01000000001");
      await expect(edit.locator('[name="address"]')).toHaveValue("Alexandria");
      await expect(
        edit.locator('input[name="gender"][value="female"]'),
      ).toBeChecked();
      await expect(edit.locator(".registration-contact-card")).toHaveCount(1);
      await expect(
        edit.getByRole("textbox", {
          name: lang === "ar" ? "العنوان 1" : "Address 1",
          exact: true,
        }),
      ).toHaveValue("Family address");
      const footer = edit.locator(".reception-dialog-footer");
      await expect(footer.getByRole("button")).toHaveCount(1);
      await edit.screenshot({
        path: test
          .info()
          .outputPath(`patient-edit-initial-${lang}-${width}.png`),
      });
      await edit.locator('[name="name"]').fill("Unsaved patient name");
      await page.keyboard.press("Escape");
      await expect(edit).toHaveCount(0);
      expect(f.writes).toHaveLength(0);
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "تعديل" : "Edit",
          exact: true,
        })
        .click();
      await expect(edit.locator('[name="name"]')).toHaveValue(
        "Directory patient",
      );
      await edit.locator('[name="address"]').fill("Updated patient address");
      await expect(edit.locator('[name="reason"]')).toHaveCount(0);
      await expect(
        footer.getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        }),
      ).toBeInViewport();
      await edit.screenshot({
        path: test.info().outputPath(`patient-edit-${lang}-${width}.png`),
      });
      await edit
        .getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        })
        .click();
      await expect(edit).toHaveCount(0);
      await expect(profile).toContainText("Updated patient address");
      expect(f.writes).toHaveLength(1);
      expect(f.writes[0]).not.toHaveProperty("reason");
      await page.screenshot({
        path: test.info().outputPath(`profile-basic-${lang}-${width}.png`),
        fullPage: true,
      });
      expect(f.writes[0]).toMatchObject({
        version: 3,
        nationalId: "32305010112347",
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
      await expect(
        profile.locator(".patient-directory-profile-header"),
      ).toHaveCount(0);
      await expect(profile).toContainText("Previous complaint");
      await expect(profile).toContainText("Recorded visit notes");
      await expect(
        profile.getByRole("rowheader", {
          name: lang === "ar" ? "ملاحظات الزيارة" : "Visit notes",
          exact: true,
        }),
      ).toBeVisible();
      const visit = profile.locator(".patient-directory-visit-list table");
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "ملاحظات للطبيب" : "Notes for the doctor",
              exact: true,
            }),
          })
          .getByRole("cell"),
      ).toHaveText("Recorded physician note\nSecond line");
      await expect(visit.locator("tr").first().locator("th,td")).toHaveCount(4);
      await expect(
        visit.getByRole("rowheader", {
          name: lang === "ar" ? "التاريخ" : "Date",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "أولوية الزيارة" : "Visit priority",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "عاجلة" : "Urgent",
            exact: true,
          }),
      ).toBeVisible();
      await expect(visit).toContainText(
        lang === "ar"
          ? "القياسات والعلامات الحيوية"
          : "Measurements and vital signs",
      );
      await expect(visit).toContainText("12.5 kg");
      await expect(visit).toContainText("37.2 °C");
      await expect(visit).toContainText(
        lang === "ar" ? " . واقف" : " . Standing",
      );
      if (width === 1440)
        expect(
          await visit
            .locator(".patient-directory-measurement-detail")
            .first()
            .evaluate((method) => {
              const value = method.closest("td")!.querySelector("bdi")!;
              return Math.abs(
                method.getBoundingClientRect().top -
                  value.getBoundingClientRect().top,
              );
            }),
        ).toBeLessThanOrEqual(1);
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "درجة الألم" : "Pain score",
              exact: true,
            }),
          })
          .getByRole("cell", { name: "0", exact: true }),
      ).toBeVisible();
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "صائم" : "Fasting",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "لا" : "No",
            exact: true,
          }),
      ).toBeVisible();
      const entryLabel = lang === "ar" ? "دخول الغرفة" : "Room entry";
      const exitLabel = lang === "ar" ? "الخروج من الغرفة" : "Room exit";
      await expect(
        visit.getByRole("rowheader", { name: entryLabel, exact: true }),
      ).toHaveCount(2);
      await expect(
        visit.getByRole("rowheader", { name: exitLabel, exact: true }),
      ).toHaveCount(1);
      await expect(
        visit.getByRole("rowheader", {
          name:
            f.visitOrigin === "direct"
              ? lang === "ar"
                ? "وقت التسجيل"
                : "Registration time"
              : lang === "ar"
                ? "وقت الحضور"
                : "Arrival time",
          exact: true,
        }),
      ).toBeVisible();
      const otherTimeLabel =
        f.visitOrigin === "direct"
          ? lang === "ar"
            ? "وقت الحضور"
            : "Arrival time"
          : lang === "ar"
            ? "وقت التسجيل"
            : "Registration time";
      await expect(
        visit.getByRole("rowheader", { name: otherTimeLabel, exact: true }),
      ).toHaveCount(0);
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "المصدر" : "Source",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "الهاتف" : "Phone",
            exact: true,
          }),
      ).toBeVisible();
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "طريقة الدفع" : "Payment method",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "محفظة الكترونية" : "Electronic wallet",
            exact: true,
          }),
      ).toBeVisible();
      await expect(visit.locator("time")).toHaveCount(4);
      await expect(visit.locator("time").first()).toHaveAttribute(
        "datetime",
        f.visitOrigin === "direct"
          ? "2026-10-01T08:45:00Z"
          : "2026-10-01T09:00:00Z",
      );
      const tableGeometry = await visit.evaluate((table) => ({
        width: table.getBoundingClientRect().width,
        parentWidth: table.parentElement!.getBoundingClientRect().width,
        columns: [...table.querySelector("tr")!.children].map(
          (cell) => cell.getBoundingClientRect().width,
        ),
      }));
      expect(tableGeometry.width).toBeLessThanOrEqual(
        tableGeometry.parentWidth + 1,
      );
      expect(
        Math.abs(tableGeometry.columns[0] - tableGeometry.columns[2]),
      ).toBeLessThanOrEqual(1);
      expect(await panelHeights()).toEqual([initialHeight, initialHeight]);
      await page.setViewportSize({ width, height: 550 });
      const shortHeights = await panelHeights();
      expect(shortHeights[0]).toBe(shortHeights[1]);
      expect(shortHeights[0]).toBe(initialHeight);
      await page.setViewportSize({ width, height: 1000 });
      await profile.evaluate((panel) => (panel.scrollTop = 0));
      expect(await panelHeights()).toEqual([initialHeight, initialHeight]);
      await page.screenshot({
        path: test.info().outputPath(`profile-${lang}-${width}.png`),
        fullPage: true,
      });
    });

    test(`${lang} patient panels reserve ten rows through filtering and long visit details at ${width}px`, async ({
      page,
    }) => {
      const f = await directory(page, lang, width, ["*"], "direct", {
        patientCount: 10,
        doctorNote: Array.from(
          { length: 50 },
          (_, i) => `Physician note line ${i + 1}`,
        ).join("\n"),
      });
      const root = page.locator(".patient-directory");
      const rows = root.locator("tbody tr");
      await expect(rows).toHaveCount(10);
      const geometry = await root.evaluate((panel) => {
        const region = panel.querySelector(".table-wrap")!;
        const rowBoxes = [...panel.querySelectorAll("tbody tr")].map((row) =>
          row.getBoundingClientRect(),
        );
        return {
          height: panel.getBoundingClientRect().height,
          visibleBottom:
            region.getBoundingClientRect().top + region.clientHeight,
          lastBottom: rowBoxes.at(-1)!.bottom,
          rowHeights: rowBoxes.map((row) => row.height),
        };
      });
      expect(geometry.lastBottom).toBeLessThanOrEqual(
        geometry.visibleBottom + 1,
      );
      expect(
        Math.max(...geometry.rowHeights) - Math.min(...geometry.rowHeights),
      ).toBeLessThanOrEqual(1);
      expect(f.reads.at(-1)?.searchParams.get("limit")).toBe("10");
      await root
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      const profile = page.locator(".patient-profile");
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
          exact: true,
        })
        .click();
      await expect(profile).toContainText("Physician note line 50");
      expect(
        await profile.evaluate((panel) => panel.getBoundingClientRect().height),
      ).toBe(geometry.height);
      const pagination = profile.locator(".reception-pagination");
      const footerBefore = (await pagination.boundingBox())!;
      const profileBounds = (await profile.boundingBox())!;
      expect(footerBefore.y + footerBefore.height).toBeGreaterThanOrEqual(
        profileBounds.y + profileBounds.height - 32,
      );
      expect(
        await profile
          .locator(".patient-directory-visit-list")
          .evaluate((list) => {
            list.scrollTop = list.scrollHeight;
            return list.scrollTop;
          }),
      ).toBeGreaterThan(0);
      expect((await pagination.boundingBox())!.y).toBe(footerBefore.y);
      const search = root.getByRole("textbox");
      await search.fill("no matching patient");
      await expect(rows).toHaveCount(0);
      expect(
        await root.evaluate((panel) => panel.getBoundingClientRect().height),
      ).toBe(geometry.height);
      expect(
        await profile.evaluate((panel) => panel.getBoundingClientRect().height),
      ).toBe(geometry.height);
      await search.fill("");
      await expect(rows).toHaveCount(10);
      expect(
        await root.evaluate((panel) => panel.getBoundingClientRect().height),
      ).toBe(geometry.height);
      await page.locator(".master-detail").screenshot({
        path: test.info().outputPath(`ten-patient-panels-${lang}-${width}.png`),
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
  const fieldGeometry = (grid: Element) => {
    const bounds = grid.getBoundingClientRect();
    return [...grid.children].map((field) => {
      const box = field.getBoundingClientRect();
      return {
        x: box.x - bounds.x,
        y: box.y - bounds.y,
        width: box.width,
        height: box.height,
      };
    });
  };
  const creationGeometry = await dialog
    .locator(".registration-new-grid")
    .evaluate(fieldGeometry);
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
  await page
    .locator(".patient-profile")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  const edit = page.getByRole("dialog", {
    name: "تعديل البيانات الأساسية",
    exact: true,
  });
  const editGeometry = await edit
    .locator(".registration-new-grid")
    .evaluate(fieldGeometry);
  expect(editGeometry).toHaveLength(creationGeometry.length);
  for (let i = 0; i < editGeometry.length; i++) {
    for (const key of ["x", "y", "width", "height"] as const)
      expect(
        Math.abs(editGeometry[i][key] - creationGeometry[i][key]),
        `Field ${i} ${key} matches patient creation`,
      ).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("header places workspace switch beside the workspace name and chat before notifications and sign out", async ({
  page,
}) => {
  await directory(page, "ar");
  const order = await page
    .locator(".system-header-actions button")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label")),
    );
  expect(order.indexOf("تثبيت التطبيق")).toBeGreaterThanOrEqual(0);
  await expect(
    page.locator(".system-header-workspace").getByRole("button", {
      name: "فتح مساحة الإدارة",
      exact: true,
    }),
  ).toBeVisible();
  expect(order).not.toContain("فتح مساحة الإدارة");
  expect(order.indexOf("الإشعارات")).toBe(order.indexOf("الرسائل") + 1);
  expect(order.indexOf("تسجيل الخروج")).toBe(order.indexOf("الإشعارات") + 1);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous visit tables omit missing details and preserve zero and no measurements`, async ({
    page,
  }) => {
    const f = await directory(page, lang, 390);
    await page.route("**/api/v1/staff/visits?**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "sparse-visit",
              status: "cancelled",
              priority: "normal",
              notes: " \n ",
              doctorNote: "  ",
              chiefComplaint: "",
              roomSessions: [],
              observations: {
                weight: { value: null, unit: "kg" },
                temperature: { value: "", unit: "°C" },
                height: { value: "  ", unit: "cm" },
              },
            },
            {
              id: "partial-visit",
              status: "in_room",
              chiefComplaint: "Recorded complaint",
              doctorNote: "Recorded doctor note",
              roomSessions: [
                { enteredAt: "2026-10-01T09:30:00Z", exitedAt: null },
              ],
              observations: {
                pain: { value: 0 },
                fasting: { value: false },
              },
            },
          ],
        },
      }),
    );
    await page
      .getByRole("button", { name: "Directory patient", exact: true })
      .click();
    const profile = page.locator(".patient-profile");
    await profile
      .getByRole("button", {
        name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
        exact: true,
      })
      .click();
    const visits = profile.locator(".patient-directory-visit-list table");
    await expect(visits).toHaveCount(2);
    await expect(visits.first().getByRole("rowheader")).toHaveText(
      lang === "ar"
        ? ["الحالة", "أولوية الزيارة"]
        : ["Status", "Visit priority"],
    );
    await expect(visits.first().locator("tbody")).toHaveCount(1);
    await expect(visits.nth(1)).toContainText("Recorded complaint");
    await expect(visits.nth(1)).toContainText("Recorded doctor note");
    await expect(
      visits.nth(1).getByRole("rowheader", {
        name: lang === "ar" ? "الخروج من الغرفة" : "Room exit",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      visits.nth(1).getByRole("cell", { name: "0", exact: true }),
    ).toBeVisible();
    await expect(
      visits.nth(1).getByRole("cell", {
        name: lang === "ar" ? "لا" : "No",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      visits.getByRole("cell", { name: "—", exact: true }),
    ).toHaveCount(0);
    await expect(
      visits.locator('th[aria-hidden="true"],td[aria-hidden="true"]'),
    ).toHaveCount(0);
    expect(
      await profile.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    expect(f.writes).toHaveLength(0);
    await profile.screenshot({
      path: test.info().outputPath(`populated-visit-details-${lang}.png`),
    });
  });

test("registry readers can review previous visits without an edit action", async ({
  page,
}) => {
  const fixture = await directory(page, "en", 1440, ["patients.read"]);
  await page
    .getByRole("button", { name: "Directory patient", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Previous visits", exact: true })
    .click();
  await expect(page.locator(".patient-profile")).toContainText(
    "Previous complaint",
  );
  await expect(page.locator(".patient-profile")).not.toContainText("12.5 kg");
  expect(fixture.apiReads).not.toContain(
    "/api/v1/staff/reception/intake-settings",
  );
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} doctor and reception patients match in layout and workflow at ${width}px`, async ({
      browser,
    }, testInfo) => {
      // This comparison runs both complete workspace journeys sequentially.
      test.setTimeout(90000);
      const views: Record<string, unknown[][]> = {};
      for (const role of ["assistant", "doctor"] as const) {
        const context = await browser.newContext();
        const page = await context.newPage();
        await serveRegistrationBuild(page);
        await page.clock.setFixedTime(new Date("2026-10-25T09:00:00Z"));
        const f = await directory(page, lang, width, ["*"], "booking", {
          role,
          theme: lang === "ar" ? "light" : "dark",
        });
        await page.addStyleTag({
          content:
            "* { transition: none !important; animation: none !important; }",
        });
        const root = page.locator(".reception-app-page");
        const capture = () =>
          root.evaluate((root) => {
            const origin = root.getBoundingClientRect();
            return [root, ...root.querySelectorAll("*")].map((el) => {
              const style = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              return {
                tag: el.tagName,
                class: el.getAttribute("class"),
                text: el.children.length ? "" : el.textContent,
                box: [
                  rect.x - origin.x,
                  rect.y - origin.y,
                  rect.width,
                  rect.height,
                ].map((value) => Math.round(value * 10) / 10),
                style: [
                  "display",
                  "font-size",
                  "font-weight",
                  "line-height",
                  "color",
                  "background-color",
                  "padding",
                  "margin",
                  "gap",
                  "border-radius",
                  "grid-template-columns",
                  "text-align",
                ].map((property) => style.getPropertyValue(property)),
              };
            });
          });
        const snapshots: unknown[][] = [];
        await page.evaluate(() => document.fonts.ready);
        await page
          .getByRole("button", {
            name: lang === "ar" ? "إضافة مريض" : "Add patient",
            exact: true,
          })
          .click();
        await expect(page.getByRole("dialog")).toHaveClass(
          /registration-design--patient-only/,
        );
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        snapshots.push(await capture());
        await page
          .getByRole("button", { name: "Directory patient", exact: true })
          .click();
        const profile = page.locator(".patient-profile");
        await expect(profile).toContainText("Patient mother");
        await expect(
          profile.locator(".card-title, .row-actions, details"),
        ).toHaveCount(0);
        await expect(profile.locator(".patient-contacts th")).toHaveCount(4);
        snapshots.push(await capture());
        await page.screenshot({
          path: testInfo.outputPath(`${role}-${lang}-${width}.png`),
          fullPage: true,
        });
        await profile
          .getByRole("button", {
            name: lang === "ar" ? "تعديل" : "Edit",
            exact: true,
          })
          .click();
        const dialog = page.getByRole("dialog");
        await expect(dialog.locator('[name="nationalId"]')).toHaveValue(
          "32305010112347",
        );
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        await profile
          .getByRole("button", {
            name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
            exact: true,
          })
          .click();
        await expect(profile).toContainText("Previous complaint");
        snapshots.push(await capture());
        expect(
          f.apiReads.some((path) =>
            /\/patients\/directory-patient\/(history|duplicates)|\/staff\/(guardians|bindings)/.test(
              path,
            ),
          ),
        ).toBe(false);
        expect(f.writes).toHaveLength(0);
        views[role] = snapshots;
        await context.close();
      }
      const differences: unknown[] = [];
      for (let state = 0; state < views.assistant.length; state++) {
        const expected = views.assistant[state],
          actual = views.doctor[state];
        if (expected.length !== actual.length)
          differences.push({
            state,
            expectedCount: expected.length,
            actualCount: actual.length,
          });
        for (let element = 0; element < expected.length; element++)
          if (
            JSON.stringify(expected[element]) !==
            JSON.stringify(actual[element])
          )
            differences.push({
              state,
              element,
              expected: expected[element],
              actual: actual[element],
            });
      }
      expect(differences.slice(0, 3)).toEqual([]);
    });

test("doctor patients navigation retains the separate patient-file application", async ({
  page,
}) => {
  await receptionFixture(page, {
    lang: "ar",
    permissions: ["*"],
    role: "doctor",
    path: "/staff/patients",
  });
  await expect(page).toHaveURL(/\/staff\/patients$/);
  await expect(page.locator(".doctor-patients")).toBeVisible();
  await page
    .locator("header.system-header")
    .getByRole("button", { name: "مساحة الطبيب", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "تطبيقات الطبيب", exact: true })
    .getByRole("button", { name: "ملفات المرضى", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/patient-file$/);
  await expect(page.locator(".patient-file")).toBeVisible();
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} previous visits show total room time across re-entry at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.clock.setFixedTime(new Date("2026-10-01T10:00:00Z"));
      const f = await directory(page, lang, width, ["patients.read"]);
      const visit = {
        id: "room-history",
        status: "post_consultation",
        createdAt: "2026-10-01T08:00:00Z",
        roomSessions: [
          {
            enteredAt: "2026-10-01T09:10:00Z",
            exitedAt: "2026-10-01T09:25:00Z",
          },
          {
            enteredAt: "2026-10-01T12:30:00+03:00",
            exitedAt: "2026-10-01T12:37:30+03:00",
          },
        ],
      };
      await page.route("**/api/v1/staff/visits?**", (route) =>
        route.fulfill({ json: { data: [visit] } }),
      );
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
          exact: true,
        })
        .click();
      const profile = page.locator(".patient-profile");
      const duration = profile
        .getByRole("row")
        .filter({
          has: page.getByRole("rowheader", {
            name:
              lang === "ar"
                ? "إجمالي الوقت بغرفة الكشف"
                : "Total time in examination room",
            exact: true,
          }),
        })
        .getByRole("cell");
      await expect(duration).toHaveText("00:22:30");
      await page.clock.setFixedTime(new Date("2026-10-01T11:00:00Z"));
      await expect(duration).toHaveText("00:22:30");
      await page.reload();
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
          exact: true,
        })
        .click();
      await expect(duration).toHaveText("00:22:30");
      expect(f.writes).toHaveLength(0);
      expect(
        await profile.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await profile.screenshot({
        path: testInfo.outputPath(`room-time-${lang}-${width}.png`),
      });
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous visit total adds the active session and stops after room exit`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2026-10-01T09:40:00Z"));
    const f = await directory(page, lang);
    const visit = {
      id: "active-room-history",
      status: "in_room",
      createdAt: "2026-10-01T08:00:00Z",
      roomSessions: [
        { enteredAt: "2026-10-01T09:10:00Z", exitedAt: "2026-10-01T09:25:00Z" },
        { enteredAt: "2026-10-01T09:30:00Z", exitedAt: null as string | null },
      ],
    };
    await page.route("**/api/v1/staff/visits?**", (route) =>
      route.fulfill({ json: { data: [visit] } }),
    );
    await page
      .getByRole("button", { name: "Directory patient", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
        exact: true,
      })
      .click();
    const duration = page
      .locator(".patient-profile")
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", {
          name:
            lang === "ar"
              ? "إجمالي الوقت بغرفة الكشف"
              : "Total time in examination room",
          exact: true,
        }),
      })
      .getByRole("cell");
    await expect(duration).toHaveText("00:25:00");
    await page.clock.setFixedTime(new Date("2026-10-01T09:40:03Z"));
    await expect(duration).toHaveText("00:25:03");
    visit.status = "post_consultation";
    visit.roomSessions[1].exitedAt = "2026-10-01T09:40:03Z";
    await page.reload();
    await page
      .getByRole("button", { name: "Directory patient", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الزيارات السابقة" : "Previous visits",
        exact: true,
      })
      .click();
    await expect(duration).toHaveText("00:25:03");
    await page.clock.setFixedTime(new Date("2026-10-01T10:30:00Z"));
    await expect(duration).toHaveText("00:25:03");
    expect(f.writes).toHaveLength(0);
  });
