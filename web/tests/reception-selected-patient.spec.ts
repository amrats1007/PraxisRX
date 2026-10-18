import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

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
      patientNumber: "2047",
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

for (const lang of ["ar", "en"] as const)
  for (const method of ["cash", "instapay", "wallet"] as const)
    test(`${lang} selected patient booking records ${method}, closes and preserves its method when reopened`, async ({
      page,
    }) => {
      const f = await fixture(page, lang);
      const registrations: any[] = [];
      let booking: any;
      await page.route("**/api/v1/staff/appointments?**", (route) =>
        route.fulfill({ json: { data: booking ? [booking] : [] } }),
      );
      await page.route("**/api/v1/staff/appointments", (route) => {
        const body = route.request().postDataJSON();
        registrations.push(body);
        booking = {
          ...body,
          id: "method-booking",
          patientName: f.patient.name,
          patientNumber: f.patient.patientNumber,
          bookingDay: body.day,
          bookingOrder: body.bookingOrder || 1,
          status: "scheduled",
          version: 1,
          startAt: "",
        };
        return route.fulfill({ json: { data: booking } });
      });
      await f.dialog
        .getByRole("button", {
          name: f.ar ? "حجز زيارة" : "Book visit",
          exact: true,
        })
        .click();
      await f.dialog
        .getByLabel(f.ar ? "التاريخ" : "Date", { exact: true })
        .fill(f.day().day);
      const payment = f.dialog.getByRole("combobox", {
        name: f.ar ? "طريقة الدفع" : "Payment treatment",
        exact: true,
      });
      await expect(payment).toBeEnabled();
      await payment.selectOption(method === "cash" ? "cash" : "transfer");
      if (method !== "cash")
        await f.dialog
          .getByRole("combobox", {
            name: f.ar ? "نوع التحويل" : "Transfer type",
            exact: true,
          })
          .selectOption(method);
      await f.dialog
        .getByRole("button", { name: f.ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(f.dialog).toHaveCount(0);
      expect(registrations).toHaveLength(1);
      expect(registrations[0]).toMatchObject({
        patientId: f.patient.id,
        paymentMode: method === "cash" ? "cash" : "transfer",
      });
      if (method !== "cash") expect(registrations[0].transferType).toBe(method);
      const row = page
        .locator(".reception-booking-panel tbody tr")
        .filter({ hasText: f.patient.name });
      await expect(row).toHaveCount(1);
      await expect(
        page.getByRole("button", {
          name: f.ar ? "تحصيل مقدم الموعد" : "Collect booking advance",
          exact: true,
        }),
      ).toHaveCount(0);
      await row.locator(".reception-child").click();
      await expect(payment).toHaveValue(
        method === "cash" ? "cash" : "transfer",
      );
      if (method !== "cash")
        await expect(
          f.dialog.getByRole("combobox", {
            name: f.ar ? "نوع التحويل" : "Transfer type",
            exact: true,
          }),
        ).toHaveValue(method);
      expect(
        f.requests.filter((request) =>
          /\/payments|transfer-reports|\/register(?:\?|\/|$)/.test(request),
        ),
      ).toEqual([]);
      expect(f.mutations).toEqual([]);
    });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} selected patient summary hides lookup without opening creation`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await expect(
      f.dialog.getByRole("combobox", {
        name: f.ar ? "البحث عن المريض" : "Search patient",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      f.dialog.getByRole("button", {
        name: f.ar ? "طفل جديد" : "New child",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      f.dialog.locator("#registration-new-patient-fields"),
    ).toHaveCount(0);
    await expect(f.summary).toBeVisible();
    await expect
      .poll(
        async () =>
          (await f.summary.innerText()).split(f.patient.name).length - 1,
      )
      .toBe(1);
    await expect(f.summary.locator(".patient-search-result")).toHaveCount(1);
    for (const field of ["file", "age", "dob", "gender", "phone", "address"])
      await expect(
        f.summary.locator(
          `.patient-search-result-detail[data-field="${field}"]`,
        ),
      ).toBeVisible();
    await expect(
      f.summary.locator(".patient-search-result-avatar"),
    ).toHaveCount(0);
    await expect(
      f.summary.locator(".patient-search-result-contact"),
    ).toHaveCount(1);
    for (const value of Object.values(f.patient.contacts[0]))
      await expect(
        f.summary.locator(".patient-search-result-contact"),
      ).toContainText(value);
    for (const value of [
      f.patient.patientNumber,
      f.patient.phone,
      f.patient.address,
    ])
      await expect(f.summary.getByText(value, { exact: true })).toBeVisible();
    await expect(
      f.summary.getByText(f.ar ? "أنثى" : "Female", { exact: true }),
    ).toBeVisible();
    expect(f.writes).toEqual([]);
    expect(f.mutations).toEqual([]);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await f.summary.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
      if (f.ar)
        await f.dialog.screenshot({
          path: test
            .info()
            .outputPath(`patient-selected-without-search-ar-${width}.png`),
        });
    }
  });

  test(`${lang} selected patient summary stays read-only without lookup through visit mode changes`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      edit = f.summary.getByRole("button", {
        name: f.ar ? "تعديل بيانات المريض" : "Edit patient details",
        exact: true,
      }),
      editor = f.summary.locator(".registration-patient-edit"),
      search = f.dialog.getByRole("combobox", {
        name: f.ar ? "البحث عن المريض" : "Search patient",
        exact: true,
      });
    await expect(edit).toHaveCount(0);
    await expect(editor).toHaveCount(0);
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "حجز زيارة" : "Book visit",
        exact: true,
      })
      .click();
    await expect(search).toHaveCount(0);
    await expect(editor).toHaveCount(0);
    await expect(edit).toHaveCount(0);
    await expect(
      f.summary.getByText(f.patient.name, { exact: true }),
    ).toBeVisible();
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "تسجيل زيارة" : "Register visit",
        exact: true,
      })
      .click();
    await expect(search).toHaveCount(0);
    await expect(editor).toHaveCount(0);
    await expect(edit).toHaveCount(0);
    await expect(
      f.summary.getByText(f.patient.name, { exact: true }),
    ).toBeVisible();
    await expect(
      f.summary.getByText(f.patient.phone, { exact: true }),
    ).toBeVisible();
    expect(f.writes).toEqual([]);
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
      name: "Search patient",
      exact: true,
    }),
    summary = dialog.locator(".reception-registration-identity"),
    retry = dialog.getByRole("button", {
      name: "Retry same request",
      exact: true,
    });
  await search.fill("Nour");
  await dialog.getByRole("option").filter({ hasText: f.patient.name }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(retry).toBeVisible();
  await expect.poll(() => arrivals.length).toBe(1);
  expect(arrivals[0].body.patientId).toBe(f.patient.id);
  expect(arrivals[0].key).toBeTruthy();
  await dialog.press("Escape");

  await open.click();
  await expect(
    summary.getByText(f.patient.name, { exact: true }),
  ).toBeVisible();
  await expect(search).toBeDisabled();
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
        name: f.ar ? "البحث عن المريض" : "Search patient",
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
    ).toHaveCount(0);
    await search.fill(query);
    await dialog
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    await expect(search).toBeVisible();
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
    await expect.soft(queue).toHaveCount(0);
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
