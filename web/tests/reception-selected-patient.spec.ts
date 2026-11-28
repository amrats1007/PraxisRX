import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function fixture(page: Page, lang: "ar" | "en", permissions?: string[]) {
  const f = await receptionFixture(page, {
    permissions: permissions || [
      "queue.read",
      "queue.manage",
      "visits.create",
      "appointments.manage",
      "appointments.create",
      "patients.read",
      "patients.register",
      "patients.create",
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
      name: ar ? "ابحث عن المريض أولًا" : "Find the Patient First",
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
  test(`${lang} visit creation without queue editing can register a selected patient`, async ({
    page,
  }) => {
    const f = await fixture(page, lang, ["patients.read", "visits.create"]);
    await expect(
      f.dialog.getByRole("button", {
        name: f.ar ? "تسجيل زيارة" : "Register Visit",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.route("**/api/v1/staff/visits", (route) =>
      route.fulfill({
        json: {
          data: {
            ...route.request().postDataJSON(),
            id: "create-only-visit",
            visitId: "create-only-visit",
            status: "waiting",
            version: 1,
          },
        },
      }),
    );
    const sent = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/v1/staff/visits",
    );
    await f.dialog
      .getByRole("button", { name: f.ar ? "حفظ" : "Save", exact: true })
      .click();
    expect((await sent).postDataJSON()).toMatchObject({
      patientId: f.patient.id,
      paymentMode: "later",
    });
    await expect(f.dialog).toHaveCount(0);
    expect(
      f.mutations
        .filter((write) => write.method === "POST")
        .map((write) => write.path),
    ).toEqual([]);
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} selected patient arrival saves the default unpaid method without a payment command`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    const arrivals: any[] = [];
    await expect(
      f.dialog.getByRole("combobox", {
        name: f.ar ? "طريقة الدفع" : "Payment Method",
        exact: true,
      }),
    ).toHaveValue("later");
    await page.route("**/api/v1/staff/visits", (route) => {
      const body = route.request().postDataJSON();
      arrivals.push(body);
      return route.fulfill({
        json: {
          data: {
            ...body,
            id: "default-cash-visit",
            visitId: "default-cash-visit",
            status: "waiting",
            version: 1,
          },
        },
      });
    });
    await f.dialog
      .getByRole("button", { name: f.ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(f.dialog).toHaveCount(0);
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0]).toMatchObject({
      patientId: f.patient.id,
      paymentMode: "later",
    });
    expect(
      f.requests.filter((request) =>
        /\/payments|transfer-reports|\/register(?:\?|\/|$)/.test(request),
      ),
    ).toEqual([]);
    expect(f.writes).toEqual([]);
    expect(f.mutations).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const)
  for (const method of ["cash", "later", "instapay", "wallet"] as const)
    test(`${lang} selected patient booking records ${method}, closes and preserves its method when reopened`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
      const f = await fixture(page, lang);
      const paymentMode =
        method === "cash" || method === "later" ? method : "transfer";
      const isTransfer = paymentMode === "transfer";
      const payment = f.dialog.getByRole("combobox", {
        name: f.ar ? "طريقة الدفع" : "Payment Method",
        exact: true,
      });
      await expect(payment).toHaveValue("later");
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
          name: f.ar ? "حجز زيارة" : "Book Visit",
          exact: true,
        })
        .click();
      await f.dialog
        .getByLabel(f.ar ? "التاريخ" : "Date", { exact: true })
        .fill(f.day().day);
      await expect(payment).toBeEnabled();
      await expect(payment).toHaveValue("later");
      if (method !== "later") await payment.selectOption(paymentMode);
      if (isTransfer)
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
        paymentMode,
      });
      if (isTransfer) expect(registrations[0].transferType).toBe(method);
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
      await row.locator(".reception-action-menu > summary").click();
      await page
        .locator(".reception-action-menu-items")
        .getByRole("button", {
          name: f.ar ? "تعديل الزيارة" : "Edit Visit",
          exact: true,
        })
        .click();
      await expect(payment).toHaveValue(paymentMode);
      if (isTransfer)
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
        name: f.ar ? "البحث عن المريض" : "Search Patient",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      f.dialog.getByRole("button", {
        name: f.ar ? "مريض جديد" : "New Patient",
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
        name: f.ar ? "تعديل بيانات المريض" : "Edit Patient Details",
        exact: true,
      }),
      editor = f.summary.locator(".registration-patient-edit"),
      search = f.dialog.getByRole("combobox", {
        name: f.ar ? "البحث عن المريض" : "Search Patient",
        exact: true,
      });
    await expect(edit).toHaveCount(0);
    await expect(editor).toHaveCount(0);
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "حجز زيارة" : "Book Visit",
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
        name: f.ar ? "تسجيل زيارة" : "Register Visit",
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

test("selected patient registration preserves its exact uncertain arrival when reopened", async ({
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
  const dialog = page.getByRole("dialog"),
    search = dialog.getByRole("combobox", {
      name: "Search Patient",
      exact: true,
    }),
    summary = dialog.locator(".reception-registration-identity"),
    retry = dialog.getByRole("button", {
      name: "Retry Same Request",
      exact: true,
    });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(retry).toBeVisible();
  await expect.poll(() => arrivals.length).toBe(1);
  expect(arrivals[0].body.patientId).toBe(f.patient.id);
  expect(arrivals[0].key).toBeTruthy();
  await dialog.press("Escape");

  await f.search.fill("");
  await f.search.fill("Nour");
  await page
    .locator(".reception-patient-search")
    .getByRole("option")
    .filter({ hasText: f.patient.name })
    .click();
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
  test(`${lang} new patient registration starts blank without borrowing a selected patient's visit`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await f.dialog
      .getByRole("textbox", {
        name: f.ar ? "ملاحظات" : "Organizational Notes",
        exact: true,
      })
      .fill("Previous patient's visit note");
    await f.dialog
      .getByRole("combobox", {
        name: f.ar ? "مصدر التسجيل / الحجز" : "Registration / Booking Source",
        exact: true,
      })
      .selectOption("phone");
    await f.dialog.press("Escape");
    await f.search.fill("");
    await f.search.fill(f.ar ? "نور" : "Nour");
    await page
      .locator(".reception-patient-search")
      .getByRole("option", {
        name: f.ar ? "تسجيل مريض جديد" : "Register New Patient",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog"),
      fields = dialog.locator("#registration-new-patient-fields");
    await expect(fields).toBeVisible();
    await expect(fields.locator('[name="name"]')).toHaveValue("");
    await expect(fields.locator('[data-phone-name="phone"]')).toHaveValue("");
    await expect(
      dialog.locator(".reception-registration-identity"),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("textbox", {
        name: f.ar ? "ملاحظات" : "Organizational Notes",
        exact: true,
      }),
    ).toHaveValue("");
    await expect(
      dialog.getByRole("combobox", {
        name: f.ar ? "مصدر التسجيل / الحجز" : "Registration / Booking Source",
        exact: true,
      }),
    ).toHaveValue("walk-in");
    expect(f.writes).toEqual([]);
    expect(f.mutations).toEqual([]);
  });
}
