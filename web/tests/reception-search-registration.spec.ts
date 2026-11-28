import { expect, test, type Locator, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { fillRegistrationTime } from "./helpers/holiday-availability-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function fixture(
  page: Page,
  lang: "ar" | "en",
  canRegister = true,
  extraPermissions: string[] = [],
) {
  const f = await receptionFixture(page, {
    permissions: [
      "queue.read",
      "queue.manage",
      "visits.create",
      "appointments.manage",
      "appointments.create",
      "patients.read",
      ...(canRegister ? ["patients.register", "patients.create"] : []),
      ...extraPermissions,
    ],
    lang,
  });
  const ar = lang === "ar",
    matchingQuery = ar ? "نور" : "Nour",
    noMatchQuery = ar ? "لا يوجد تطابق" : "No matching patient",
    newLabel = ar ? "تسجيل مريض جديد" : "Register New Patient",
    patient = {
      id: "existing-search-patient",
      name: ar ? "نور موجود للاختبار" : "Nour Existing Match",
      dob: "2023-02-15",
      phone: "01000000000",
      address: "Existing patient address",
    };
  await page.route("**/api/v1/staff/patients?**", (route) => {
    const query = new URL(route.request().url()).searchParams.get("search");
    return route.fulfill({
      json: { data: query === matchingQuery ? [patient] : [] },
    });
  });
  const searchArea = page.locator(".reception-patient-search"),
    search = searchArea.getByRole("combobox", {
      name: ar ? "ابحث عن المريض أولًا" : "Find the Patient First",
      exact: true,
    }),
    results = searchArea.getByRole("listbox"),
    action = results.getByRole("option", { name: newLabel, exact: true });
  return {
    ...f,
    ar,
    matchingQuery,
    noMatchQuery,
    newLabel,
    patient,
    searchArea,
    search,
    results,
    action,
  };
}

async function searchFor(
  page: Page,
  search: Locator,
  query: string,
  results: Locator,
  expectedOptions: number,
) {
  const response = page.waitForResponse(
    (reply) =>
      new URL(reply.url()).pathname.endsWith("/staff/patients") &&
      new URL(reply.url()).searchParams.get("search") === query,
  );
  await search.fill(query);
  await (await response).finished();
  await expect(results.getByRole("option")).toHaveCount(expectedOptions);
}

async function expectEmptyPatientFields(dialog: Locator) {
  const fields = dialog.locator("#registration-new-patient-fields");
  for (const name of ["name", "dob", "phone", "address"])
    await expect(fields.locator(`[name="${name}"]`)).toHaveValue("");
  const gender = fields.locator('select[name="gender"]');
  if (await gender.count()) await expect(gender).toHaveValue("");
  else {
    const radios = fields.locator('input[type="radio"][name="gender"]');
    await expect(radios).toHaveCount(2);
    for (const radio of await radios.all())
      await expect(radio).not.toBeChecked();
  }
}

async function expectCombinedRegistration(page: Page, ar: boolean) {
  const dialog = page.getByRole("dialog", {
    name: ar ? "حجز وتسجيل" : "Booking and Registration",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expectEmptyPatientFields(dialog);
  await expect(
    dialog.getByRole("combobox", {
      name: ar ? "البحث عن المريض" : "Search Patient",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", {
      name: ar ? "مريض جديد" : "New Patient",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", {
      name: ar ? "تسجيل زيارة" : "Register Visit",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    dialog.getByRole("button", {
      name: ar ? "حجز زيارة" : "Book Visit",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("combobox", {
      name: ar ? "نوع الزيارة" : "Visit Type",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    }),
  ).toBeVisible();
  return dialog;
}

async function fillNewPatientIdentity(dialog: Locator, ar: boolean) {
  const fields = dialog.locator("#registration-new-patient-fields");
  await fields
    .locator('[name="name"]')
    .fill(ar ? "طفل جديد للاختبار" : "New synthetic patient");
  await fields.locator('[name="dob"]').fill("2023-02-15");
  await fields.locator('[data-phone-name="phone"]').fill("01099999999");
  await fields.locator(`input[name="gender"][value="female"]`).check();
}

for (const lang of ["ar", "en"] as const) {
  for (const availability of ["empty", "failed"] as const)
    test(`${lang} after-search registration succeeds without reading ${availability} schedule availability`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      const f = await fixture(page, lang);
      let availabilityChecks = 0;
      const writes: { path: string; body: any }[] = [];
      await page.route("**/api/v1/staff/reception/slots?**", (route) => {
        availabilityChecks++;
        return route.fulfill(
          availability === "empty"
            ? { json: { data: [] } }
            : {
                status: 503,
                json: {
                  error: {
                    code: "availability_failed",
                    message: "Schedule unavailable",
                  },
                },
              },
        );
      });
      for (const endpoint of ["patients", "visits"])
        await page.route(`**/api/v1/staff/${endpoint}`, (route) => {
          const request = route.request();
          if (request.method() !== "POST") return route.fallback();
          const body = request.postDataJSON();
          writes.push({ path: endpoint, body });
          return route.fulfill({
            json: {
              data:
                endpoint === "patients"
                  ? { ...body, id: "schedule-free-patient", version: 1 }
                  : {
                      ...body,
                      id: "schedule-free-visit",
                      status: "waiting",
                      slotAt: f.day().serverNow,
                      version: 1,
                      queueOrder: 2,
                    },
            },
          });
        });
      await searchFor(page, f.search, f.noMatchQuery, f.results, 1);
      await f.action.click();
      const dialog = await expectCombinedRegistration(page, f.ar);
      await fillNewPatientIdentity(dialog, f.ar);
      await dialog
        .getByRole("button", {
          name: f.ar ? "حفظ" : "Save",
          exact: true,
        })
        .click();
      await expect(dialog).toHaveCount(0);
      expect(availabilityChecks).toBe(0);
      expect(writes.map((write) => write.path)).toEqual(["patients", "visits"]);
      expect(writes[1].body).not.toHaveProperty("slotAt");
      expect(writes[1].body.patientId).toBe("schedule-free-patient");
    });

  test(`${lang} after-search registration reveals an invalid measurement in a collapsed section`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const f = await fixture(page, lang, true, ["visits.intake"]);
    await searchFor(page, f.search, f.noMatchQuery, f.results, 1);
    await f.action.click();
    await expectCombinedRegistration(page, f.ar);
    const dialog = page.locator("#reception-registration-dialog");
    await fillNewPatientIdentity(dialog, f.ar);
    const intake = dialog.locator(".registration-intake-details"),
      weight = intake.getByRole("spinbutton", {
        name: f.ar ? "الوزن" : "Weight",
        exact: true,
      });
    await intake.locator("summary").click();
    await weight.fill("301");
    await intake.locator("summary").click();
    await expect(intake).not.toHaveAttribute("open", "");
    const save = dialog.getByRole("button", {
      name: f.ar ? "حفظ" : "Save",
      exact: true,
    });
    await save.scrollIntoViewIfNeeded();
    await save.click();
    await expect(intake).toHaveAttribute("open", "");
    await expect(weight).toBeFocused();
    await expect(weight).toBeInViewport();
    await expect(dialog.getByRole("alert")).toContainText(
      f.ar ? "الوزن" : "Weight",
    );
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} after-search registration retains a saved patient after a rejected manual arrival and retries only the visit`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const f = await fixture(page, lang),
      writes: { path: string; key: string | undefined; body: any }[] = [],
      patient = {
        id: "manual-arrival-patient",
        name: f.ar ? "طفل جديد للاختبار" : "New synthetic patient",
        dob: "2023-02-15",
        gender: "female",
        phone: "01099999999",
        version: 1,
      },
      clinicClosedMessage = f.ar
        ? "راجع بيانات التسجيل ثم أعد المحاولة"
        : "Review registration data and retry";
    let arrivalAttempts = 0;
    for (const endpoint of ["patients", "visits"])
      await page.route(`**/api/v1/staff/${endpoint}`, (route) => {
        const request = route.request();
        if (request.method() !== "POST") return route.fallback();
        const body = request.postDataJSON();
        writes.push({
          path: new URL(request.url()).pathname,
          key: request.headers()["idempotency-key"],
          body,
        });
        if (endpoint === "patients")
          return route.fulfill({ json: { data: { ...body, ...patient } } });
        arrivalAttempts++;
        if (arrivalAttempts === 1)
          return route.fulfill({
            status: 409,
            json: {
              error: { code: "invalid_input", message: clinicClosedMessage },
            },
          });
        const visit = {
          ...body,
          id: "manual-arrival-visit",
          visitId: "manual-arrival-visit",
          kind: "visit",
          patientName: patient.name,
          canonicalPatientId: patient.id,
          dob: patient.dob,
          version: 1,
          status: "waiting",
          operatingDay: f.day().day,
          queueOrder: 2,
        };
        f.setDay({
          ...f.day(),
          rows: [...f.day().rows, visit],
          counts: { ...f.day().counts, waiting: 2 },
        });
        return route.fulfill({ json: { data: visit } });
      });
    await searchFor(page, f.search, f.noMatchQuery, f.results, 1);
    await f.action.click();
    await expectCombinedRegistration(page, f.ar);
    const dialog = page.locator("#reception-registration-dialog");
    await fillNewPatientIdentity(dialog, f.ar);
    const arrivalTime = dialog.locator(".registration-arrival-time");
    await arrivalTime.locator("summary").click();
    await fillRegistrationTime(arrivalTime, "2026-01-15T09:00");
    const save = dialog.getByRole("button", {
      name: f.ar ? "حفظ" : "Save",
      exact: true,
    });
    await save.scrollIntoViewIfNeeded();
    await save.click();
    // Errors in this dialog are announced only by the toast.
    const feedback = dialog.getByRole("alert");
    await expect(feedback).toHaveClass(/\btoast\b/);
    await expect(feedback).toContainText(clinicClosedMessage);
    await expect(feedback).toBeInViewport();
    await expect(
      dialog.getByRole("heading", { name: patient.name, exact: true }),
    ).toBeAttached();
    await expect(
      dialog.locator("#registration-new-patient-fields"),
    ).toHaveCount(0);
    expect(writes.map((write) => write.path)).toEqual([
      "/api/v1/staff/patients",
      "/api/v1/staff/visits",
    ]);
    expect(writes[1].body).toMatchObject({
      patientId: patient.id,
      slotAt: "2026-01-15T07:00:00.000Z",
    });

    await fillRegistrationTime(arrivalTime, "2026-01-15T09:30");
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page
        .locator(".reception-queue-panel tbody")
        .getByRole("button", { name: patient.name, exact: true }),
    ).toHaveCount(1);
    expect(writes.map((write) => write.path)).toEqual([
      "/api/v1/staff/patients",
      "/api/v1/staff/visits",
      "/api/v1/staff/visits",
    ]);
    expect(writes[2].body).toMatchObject({
      patientId: patient.id,
      slotAt: "2026-01-15T07:30:00.000Z",
    });
    expect(writes[2].key).not.toBe(writes[1].key);
    expect(
      f.day().rows.filter((row: any) => row.visitId === "manual-arrival-visit"),
    ).toHaveLength(1);
    expect(f.mutations).toEqual([]);
  });

  for (const hasMatches of [true, false])
    test(`${lang} search registration action stays in ${hasMatches ? "matching" : "empty"} results and opens combined new-patient registration`, async ({
      page,
    }) => {
      const f = await fixture(page, lang);
      await expect(f.action).toHaveCount(0);
      await searchFor(
        page,
        f.search,
        hasMatches ? f.matchingQuery : f.noMatchQuery,
        f.results,
        hasMatches ? 2 : 1,
      );
      await expect(f.search).toHaveAttribute("aria-expanded", "true");
      await expect(f.action).toBeVisible();
      await expect(f.results.getByRole("option").last()).toHaveText(f.newLabel);
      if (hasMatches)
        await expect(
          f.results.getByRole("option").filter({ hasText: f.patient.name }),
        ).toBeVisible();
      await f.action.click();
      await expectCombinedRegistration(page, f.ar);
      expect(f.mutations).toEqual([]);
    });

  test(`${lang} search registration action is unavailable without patient registration permission`, async ({
    page,
  }) => {
    const f = await fixture(page, lang, false);
    await searchFor(page, f.search, f.matchingQuery, f.results, 1);
    await expect(
      f.results.getByRole("option").filter({ hasText: f.patient.name }),
    ).toBeVisible();
    await expect(
      f.searchArea.getByText(f.newLabel, { exact: true }),
    ).toHaveCount(0);
    const response = page.waitForResponse(
      (reply) =>
        new URL(reply.url()).searchParams.get("search") === f.noMatchQuery,
    );
    await f.search.fill(f.noMatchQuery);
    await (await response).finished();
    await expect(f.results.getByRole("option")).toHaveCount(0);
    await expect(
      f.searchArea.getByText(f.newLabel, { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} keyboard reaches the search registration action after matches and with no matches`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    for (const hasMatches of [true, false]) {
      await searchFor(
        page,
        f.search,
        hasMatches ? f.matchingQuery : f.noMatchQuery,
        f.results,
        hasMatches ? 2 : 1,
      );
      await f.search.press("ArrowDown");
      if (hasMatches) await f.search.press("ArrowDown");
      const id = await f.action.getAttribute("id");
      expect(id).toBeTruthy();
      await expect(f.search).toHaveAttribute("aria-activedescendant", id!);
      await expect(f.action).toHaveAttribute("aria-selected", "true");
      await f.search.press("Enter");
      const dialog = await expectCombinedRegistration(page, f.ar);
      await dialog.press("Escape");
      await expect(dialog).toBeHidden();
    }
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} top New patient action still opens patient-only registration`, async ({
    page,
  }) => {
    const f = await fixture(page, lang),
      before = f.requests.length;
    await f.searchArea
      .getByRole("button", {
        name: f.ar ? "مريض جديد" : "New Patient",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog", {
      name: f.ar ? "تسجيل مريض" : "Register Patient",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expectEmptyPatientFields(dialog);
    await expect(
      dialog.locator(
        ".registration-mode-choice, .registration-visit-fields, .registration-intake-details, .registration-results-details, .registration-price",
      ),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("button", {
        name: f.ar ? "حفظ" : "Save",
        exact: true,
      }),
    ).toBeVisible();
    expect(f.mutations).toEqual([]);
    expect(
      f.requests
        .slice(before)
        .filter((path) => /workflow-settings|\/visits|\/slots/.test(path)),
    ).toEqual([]);
  });
}

test("staff booking accepts a selected day and explicit position without reading configured slots", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  const writes: { path: string; body: any }[] = [];
  let slotReads = 0;
  await page.route("**/api/v1/staff/appointments/slots?**", (route) => {
    slotReads++;
    return route.fulfill({
      status: 503,
      json: { error: { code: "unavailable", message: "No schedule" } },
    });
  });
  for (const endpoint of ["patients", "appointments"])
    await page.route(`**/api/v1/staff/${endpoint}`, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      writes.push({ path: endpoint, body });
      return route.fulfill({
        json: {
          data: {
            ...body,
            ...(endpoint === "appointments"
              ? {
                  bookingDay: body.day,
                  bookingOrder: body.bookingOrder || 3,
                  startAt: "",
                }
              : {}),
            id: endpoint === "patients" ? "free-patient" : "free-booking",
            version: 1,
            status: "scheduled",
          },
        },
      });
    });
  await searchFor(page, f.search, f.noMatchQuery, f.results, 1);
  await f.action.click();
  const dialog = await expectCombinedRegistration(page, false);
  await fillNewPatientIdentity(dialog, false);
  await dialog.getByRole("button", { name: "Book Visit", exact: true }).click();
  await dialog.getByLabel("Date", { exact: true }).fill("2020-01-02");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(slotReads).toBe(0);
  expect(writes.map((write) => write.path)).toEqual([
    "patients",
    "appointments",
  ]);
  expect(writes[1].body).toMatchObject({ day: "2020-01-02" });
  expect(writes[1].body).not.toHaveProperty("bookingOrder");
  expect(writes[1].body).not.toHaveProperty("startAt");
  expect(writes[1].body).not.toHaveProperty("slotAt");
});

test("Arabic after-search registration creates one new patient and its waiting visit", async ({
  page,
}) => {
  const f = await fixture(page, "ar"),
    writes: { path: string; key: string | undefined; body: any }[] = [],
    patient = {
      id: "created-from-search",
      name: "طفل جديد للاختبار",
      dob: "2023-02-15",
      gender: "female",
      phone: "01099999999",
      address: "Synthetic new patient address",
      version: 1,
    },
    slotAt = "2026-10-13T09:00:00Z";
  await page.route("**/api/v1/staff/workflow-settings", (route) =>
    route.fulfill({
      json: {
        data: {
          schedule: {
            visitTypes: [
              {
                id: "exam",
                nameEn: "Examination",
                nameAr: "كشف",
                enabled: true,
                priceMinor: 2500,
              },
            ],
          },
        },
      },
    }),
  );
  await page.route("**/api/v1/staff/reception/slots?**", (route) =>
    route.fulfill({ json: { data: [{ startAt: slotAt, priceMinor: 2500 }] } }),
  );
  for (const endpoint of ["patients", "visits"])
    await page.route(`**/api/v1/staff/${endpoint}`, (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      const body = request.postDataJSON();
      writes.push({
        path: new URL(request.url()).pathname,
        key: request.headers()["idempotency-key"],
        body,
      });
      if (endpoint === "patients")
        return route.fulfill({ json: { data: { ...body, ...patient } } });
      const visit = {
        ...body,
        id: "visit-created-from-search",
        visitId: "visit-created-from-search",
        kind: "visit",
        patientName: patient.name,
        canonicalPatientId: body.patientId,
        dob: patient.dob,
        version: 1,
        status: "waiting",
        operatingDay: f.day().day,
        queueOrder: 2,
      };
      f.setDay({
        ...f.day(),
        rows: [...f.day().rows, visit],
        counts: { ...f.day().counts, waiting: 2 },
      });
      return route.fulfill({ json: { data: visit } });
    });
  await searchFor(page, f.search, f.matchingQuery, f.results, 2);
  await f.action.click();
  const dialog = await expectCombinedRegistration(page, true),
    fields = dialog.locator("#registration-new-patient-fields");
  for (const name of ["name", "dob", "phone", "address"] as const)
    await fields.locator(`[name="${name}"]`).fill(patient[name]);
  await fields
    .locator(`input[name="gender"][value="${patient.gender}"]`)
    .check();
  await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page
      .locator(".reception-queue-panel tbody")
      .getByRole("button", { name: patient.name, exact: true }),
  ).toBeVisible();
  expect(writes.map((write) => write.path)).toEqual([
    "/api/v1/staff/patients",
    "/api/v1/staff/visits",
  ]);
  expect(writes[0].body).toMatchObject({
    name: patient.name,
    dob: patient.dob,
    gender: patient.gender,
    phone: patient.phone,
    address: patient.address,
  });
  expect(writes[1].body).toMatchObject({
    patientId: patient.id,
    visitType: "exam",
    priority: "normal",
  });
  expect(writes[1].body).not.toHaveProperty("slotAt");
  expect(writes[1].body).not.toHaveProperty("appointmentId");
  expect(writes.every((write) => !!write.key)).toBe(true);
  expect(writes[1].key).not.toBe(writes[0].key);
  expect(f.mutations).toEqual([]);
});
