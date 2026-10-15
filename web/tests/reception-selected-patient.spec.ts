import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(page: Page, lang: "ar" | "en") {
  const f = await receptionFixture(page, {
    permissions: [
      "queue.read",
      "queue.manage",
      "appointments.manage",
      "patients.read",
      "patients.register",
    ],
    lang,
  });
  const ar = lang === "ar",
    writes: { method: string; path: string; key?: string; body: any }[] = [],
    patient = {
      id: "selected-patient",
      name: ar ? "نور علي للاختبار" : "Nour Selected Patient",
      dob: "2023-05-01",
      gender: "female",
      phone: "01000000001",
      address: "Synthetic selected patient address",
      version: 3,
      temporary: false,
      identityReason: "",
      contacts: [
        {
          name: "Synthetic relative",
          phone: "01011111111",
          relationship: "aunt",
          address: "Synthetic relative address",
        },
      ],
      guardians: [
        { id: "guardian-1", name: "Synthetic guardian", phone: "01022222222" },
      ],
    };
  let current = structuredClone(patient);
  await page.route("**/api/v1/staff/patients?**", (route) => {
    const query = (
      new URL(route.request().url()).searchParams.get("search") || ""
    ).toLowerCase();
    return route.fulfill({
      json: {
        data:
          current.name.toLowerCase().includes(query) ||
          current.phone.includes(query)
            ? [current]
            : [],
      },
    });
  });
  await page.route("**/api/v1/staff/patients/selected-patient", (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      const body = request.postDataJSON();
      writes.push({
        method: request.method(),
        path: new URL(request.url()).pathname,
        key: request.headers()["idempotency-key"],
        body,
      });
      current = { ...current, ...body, version: current.version + 1 };
    }
    return route.fulfill({ json: { data: current } });
  });
  const search = page
    .locator(".reception-patient-search")
    .getByRole("combobox", {
      name: ar ? "ابحث عن المريض أولًا" : "Find the patient first",
      exact: true,
    });
  await search.fill(ar ? "نور" : "Nour");
  await page
    .locator(".reception-patient-search")
    .getByRole("option")
    .filter({ hasText: patient.name })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return {
    ...f,
    ar,
    patient,
    writes,
    search,
    dialog,
    summary: dialog.locator(".reception-registration-identity"),
  };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} selected patient summary replaces inner patient search and creation`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await expect(
      f.dialog.getByRole("combobox", {
        name: f.ar ? "البحث عن الطفل" : "Search child",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      f.dialog.getByRole("button", {
        name: f.ar ? "طفل جديد" : "New child",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(f.summary).toBeVisible();
    await expect
      .poll(
        async () =>
          (await f.summary.innerText()).split(f.patient.name).length - 1,
      )
      .toBe(1);
    for (const label of f.ar
      ? ["رقم المريض", "العمر", "تاريخ الميلاد", "النوع", "الهاتف", "العنوان"]
      : [
          "Patient number",
          "Age",
          "Date of birth",
          "Gender",
          "Phone",
          "Address",
        ])
      await expect(f.summary.getByText(label, { exact: true })).toBeVisible();
    for (const value of [f.patient.id, f.patient.phone, f.patient.address])
      await expect(f.summary.getByText(value, { exact: true })).toBeVisible();
    await expect(
      f.summary.getByText(f.ar ? "أنثى" : "Female", { exact: true }),
    ).toBeVisible();
    expect(f.writes).toEqual([]);
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} selected patient edits cancel and save inside the same summary`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      edit = f.summary.getByRole("button", {
        name: f.ar ? "تعديل بيانات المريض" : "Edit patient details",
        exact: true,
      }),
      editor = f.summary.locator(".registration-patient-edit");
    await edit.click();
    await expect(editor).toBeVisible();
    await expect(f.dialog.locator(".registration-patient-edit")).toHaveCount(1);
    await expect(editor.locator('[name="name"]')).toHaveValue(f.patient.name);
    await expect(editor.locator('[name="phone"]')).toHaveValue(f.patient.phone);
    await editor.locator('[name="name"]').fill("Discarded patient change");
    await editor.locator('[name="reason"]').fill("Discarded correction");
    await f.summary
      .getByRole("button", {
        name: f.ar ? "إلغاء التعديل" : "Cancel edit",
        exact: true,
      })
      .click();
    await expect(editor).toHaveCount(0);
    await expect(
      f.summary.getByText(f.patient.name, { exact: true }),
    ).toBeVisible();
    expect(f.writes).toEqual([]);

    await edit.click();
    await expect(editor).toBeVisible();
    await expect(editor.locator('[name="name"]')).toHaveValue(f.patient.name);
    const reason = editor.locator('[name="reason"]'),
      updatedName = f.patient.name + " Updated",
      save = editor.getByRole("button", {
        name: f.ar ? "حفظ التعديلات" : "Save changes",
        exact: true,
      });
    await expect(reason).toHaveValue("");
    await editor.locator('[name="name"]').fill(updatedName);
    await save.click();
    await expect(reason).toBeFocused();
    expect(f.writes).toEqual([]);
    await reason.fill("Reception correction");
    await save.click();
    await expect(editor).toHaveCount(0);
    await expect(
      f.summary.getByText(updatedName, { exact: true }),
    ).toBeVisible();
    await expect(
      f.summary.getByText(f.patient.name, { exact: true }),
    ).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0]).toMatchObject({
      method: "PUT",
      path: "/api/v1/staff/patients/selected-patient",
      body: {
        name: updatedName,
        dob: f.patient.dob,
        gender: f.patient.gender,
        phone: f.patient.phone,
        address: f.patient.address,
        version: 3,
        reason: "Reception correction",
        contacts: f.patient.contacts,
        guardians: f.patient.guardians,
      },
    });
    expect(f.writes[0].key).toBeTruthy();
    expect(f.mutations).toEqual([]);
    await expect(f.dialog).toBeVisible();
  });
}

test("generic registration preserves its selected patient and exact uncertain arrival when reopened", async ({
  page,
}) => {
  const f = await fixture(page, "en"),
    arrivals: { method: string; body: any; key?: string }[] = [];
  await page.route("**/api/v1/staff/visits", async (route) => {
    const request = route.request();
    arrivals.push({
      method: request.method(),
      body: request.postDataJSON(),
      key: request.headers()["idempotency-key"],
    });
    if (arrivals.length === 1) return route.abort("failed");
    return route.fulfill({
      json: {
        data: {
          id: "recovered-arrival",
          patientId: f.patient.id,
          patientName: f.patient.name,
          version: 1,
          status: "waiting",
        },
      },
    });
  });
  const open = page
    .locator(".reception-heading-actions")
    .getByRole("button", { name: "Register / book visit", exact: true });
  await f.dialog.press("Escape");
  await open.click();
  const dialog = page.getByRole("dialog"),
    search = dialog.getByRole("combobox", {
      name: "Search child",
      exact: true,
    }),
    summary = dialog.locator(".reception-registration-identity"),
    retry = dialog.getByRole("button", {
      name: "Retry same request",
      exact: true,
    });
  await search.fill("Nour");
  await dialog.getByRole("option").filter({ hasText: f.patient.name }).click();
  await dialog
    .getByRole("button", { name: "Register in waiting", exact: true })
    .click();
  await expect(retry).toBeVisible();
  await expect.poll(() => arrivals.length).toBe(1);
  expect(arrivals[0].body.patientId).toBe(f.patient.id);
  expect(arrivals[0].key).toBeTruthy();
  await dialog.press("Escape");

  await open.click();
  await expect(
    summary.getByText(f.patient.name, { exact: true }),
  ).toBeVisible();
  await expect(search).toHaveCount(0);
  await expect(dialog.locator("#registration-new-patient-fields")).toHaveCount(
    0,
  );
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(dialog).toHaveCount(0);
  expect(arrivals).toHaveLength(2);
  expect(arrivals[1]).toEqual(arrivals[0]);
  expect(f.writes).toEqual([]);
  expect(f.mutations).toEqual([]);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} generic registration reopens with blank search without borrowing a previous patient or visit`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      query = f.ar ? "نور" : "Nour",
      open = page.locator(".reception-heading-actions").getByRole("button", {
        name: f.ar ? "تسجيل/حجز زيارة" : "Register / book visit",
        exact: true,
      });
    await f.dialog.press("Escape");
    await open.click();
    const dialog = page.getByRole("dialog"),
      summary = dialog.locator(".reception-registration-identity"),
      newPatient = dialog.locator("#registration-new-patient-fields"),
      search = dialog.getByRole("combobox", {
        name: f.ar ? "البحث عن الطفل" : "Search child",
        exact: true,
      }),
      notes = dialog.getByRole("textbox", {
        name: f.ar ? "ملاحظات" : "Organizational notes",
        exact: true,
      }),
      source = dialog.getByRole("combobox", {
        name: f.ar ? "مصدر التسجيل / الحجز" : "Registration / booking source",
        exact: true,
      }),
      queue = dialog.getByRole("spinbutton", {
        name: f.ar ? "الدور" : "Queue position",
        exact: true,
      });
    await expect(search).toBeVisible();
    await expect(search).toHaveValue("");
    await expect(summary).toHaveCount(0);
    await expect(newPatient).toHaveCount(0);
    await expect(
      dialog.getByRole("button", {
        name: f.ar ? "طفل جديد" : "New child",
        exact: true,
      }),
    ).toBeVisible();
    await search.fill(query);
    await dialog
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    await expect(search).toHaveCount(0);
    await expect(
      dialog.getByRole("button", {
        name: f.ar ? "طفل جديد" : "New child",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      summary.getByText(f.patient.name, { exact: true }),
    ).toBeVisible();
    await notes.fill("Previous patient organizational note");
    await source.selectOption("phone");
    await queue.fill("73");
    await dialog.press("Escape");

    await open.click();
    await expect.soft(search).toBeVisible();
    await expect.soft(search).toHaveValue("");
    await expect.soft(summary).toHaveCount(0);
    await expect.soft(newPatient).toHaveCount(0);
    await expect.soft(notes).toHaveValue("");
    await expect.soft(source).toHaveValue("walk-in");
    await expect.soft(queue).toHaveValue("2");
    await dialog.press("Escape");

    await f.search.fill("");
    await f.search.fill(query);
    await page
      .locator(".reception-patient-search")
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    await expect(
      summary.getByText(f.patient.name, { exact: true }),
    ).toBeVisible();
    await expect(search).toHaveCount(0);
    await expect(newPatient).toHaveCount(0);
    await dialog.press("Escape");

    await f.search.fill("");
    await f.search.fill(query);
    await page
      .locator(".reception-patient-search")
      .getByRole("option", {
        name: f.ar ? "تسجيل مريض جديد" : "Register new patient",
        exact: true,
      })
      .click();
    await expect(newPatient).toBeVisible();
    await expect(newPatient.locator('[name="name"]')).toHaveValue("");
    await expect(newPatient.locator('[name="phone"]')).toHaveValue("");
    await expect(summary).toHaveCount(0);
    await expect(search).toHaveCount(0);
    expect(f.writes).toEqual([]);
    expect(f.mutations).toEqual([]);
  });
}
