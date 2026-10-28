import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

async function growthFixture(
  page: Page,
  lang = "en",
  permissions = [
    "clinical.read",
    "clinical.write",
    "clinical.create",
    "patients.read",
  ],
  growthConfiguration: any = {
    defaultReference: "who",
    defaultMetric: "weight",
    references: [],
  },
) {
  await serveRegistrationBuild(page);
  const fixture = await receptionFixture(page, {
    permissions,
    role: "doctor",
    path: "/staff/clinical",
    lang,
  });
  await page.route("**/api/v1/staff/growth-standards", (route) =>
    route.fulfill({
      json: { data: { value: growthConfiguration, version: 2 } },
    }),
  );
  const patient = {
    id: "growth-child",
    name: "طفل تجريبي / Growth child",
    dob: "2024-01-01",
    gender: "male",
    patientNumber: "1",
  };
  let current: any = {
    id: "growth-now",
    patientId: patient.id,
    patientName: patient.name,
    patientDob: patient.dob,
    status: "in_room",
    priority: "normal",
    arrivedAt: "2025-07-01T09:00:00Z",
    chiefComplaint: "Review",
    version: 4,
    observations: {
      weight: { value: 12, unit: "kg", measuredAt: "2025-07-01T08:55:00Z" },
      height: {
        value: 83,
        unit: "cm",
        posture: "recumbent",
        measuredAt: "2025-07-01T08:55:00Z",
      },
      headCircumference: {
        value: 47,
        unit: "cm",
        measuredAt: "2025-07-01T08:55:00Z",
      },
      bmi: { value: 17.4, unit: "kg/m²", measuredAt: "2025-07-01T08:55:00Z" },
      temperature: {
        value: 37,
        unit: "°C",
        measuredAt: "2025-07-01T08:55:00Z",
      },
    },
  };
  const older = {
    ...current,
    id: "growth-before",
    status: "completed",
    arrivedAt: "2025-01-01T09:00:00Z",
    observations: {
      weight: { value: 10, unit: "kg", measuredAt: "2025-01-01T09:00:00Z" },
    },
  };
  const saved: any[] = [];
  const previous: any[] = [older];
  let reject = "";
  await page.route("**/api/v1/staff/patients/**", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    return route.fulfill({
      json: {
        data: { ...patient, id, gender: id === patient.id ? "male" : "female" },
      },
    });
  });
  await page.route("**/api/v1/staff/visits?**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    let rows = q.has("status")
      ? [current]
      : q.has("id")
        ? [current, ...previous].filter((v) => v.id === q.get("id"))
        : q.has("offset")
          ? previous
          : [current];
    if (q.has("patientId"))
      rows = rows.filter((v) => v.patientId === q.get("patientId"));
    return route.fulfill({
      headers: {
        "X-Has-More": String(
          !q.has("status") && !q.has("id") && !q.has("offset"),
        ),
        "X-Page-Limit": "200",
      },
      json: { data: rows },
    });
  });
  await page.route(
    "**/api/v1/staff/visits/growth-now/observations",
    (route) => {
      const body = route.request().postDataJSON();
      saved.push(body);
      if (reject)
        return route.fulfill({
          status: 409,
          json: { error: { code: "conflict", message: reject } },
        });
      current = { ...current, ...body, version: current.version + 1 };
      return route.fulfill({ json: { data: current } });
    },
  );
  await page.reload();
  await page
    .locator('.clinical-room-list [data-visit-id="growth-now"]')
    .click();
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", {
      name: lang === "ar" ? "النمو" : "Growth",
      exact: true,
    })
    .click();
  return {
    saved,
    current: () => current,
    update: (patch: any) => {
      current = { ...current, ...patch };
      fixture.pushEvent("visit.observations");
    },
    nextVisit: () => {
      previous.unshift({ ...current, status: "completed" });
      current = {
        ...current,
        id: "growth-next",
        version: 1,
        arrivedAt: "2026-01-01T09:00:00Z",
        observations: {
          weight: { value: 13, unit: "kg", measuredAt: "2026-01-01T08:55:00Z" },
        },
      };
      fixture.pushEvent("visit.room_entry");
    },
    reject: (message: string) => {
      reject = message;
    },
    otherPatient: () => {
      const original = current;
      current = {
        ...current,
        id: "growth-other",
        patientId: "growth-child-2",
        patientName: "Other synthetic child",
        version: 1,
        observations: {
          weight: { ...current.observations.weight, value: 20 },
        },
      };
      fixture.pushEvent("visit.room_entry");
      return () => {
        current = original;
        fixture.pushEvent("visit.room_entry");
      };
    },
  };
}

test("saved custom reference defaults plot entered centiles and switching references preserves the child's measurements", async ({
  page,
}) => {
  const f = await growthFixture(page, "en", undefined, {
    defaultReference: "custom-clinic",
    defaultMetric: "weight",
    references: [
      {
        id: "custom-clinic",
        nameAr: "مرجع العيادة",
        nameEn: "Clinic reference",
        source: "Synthetic reference",
        edition: "Test edition",
        enabled: true,
        tables: [
          {
            id: "boys-weight",
            metric: "weight",
            sex: "male",
            posture: "",
            rows: [
              {
                id: "birth",
                age: 0,
                p3: 2,
                p10: 2.5,
                p50: 3,
                p90: 3.5,
                p97: 4,
              },
              {
                id: "age24",
                age: 24,
                p3: 8,
                p10: 9,
                p50: 12,
                p90: 14,
                p97: 16,
              },
            ],
          },
        ],
      },
    ],
  });
  const panel = page.locator(".growth-panel");
  await expect(panel.locator('select[name="growthReference"]')).toHaveValue(
    "custom-clinic",
  );
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12");
  await expect(panel.locator('[data-percentile="50"]')).toHaveCount(1);
  const path = await panel.locator('[data-percentile="50"]').getAttribute("d");
  expect(path).not.toContain("NaN");
  // Literal first-node geometry for P50=3 on the 2..16 centile extent with 10% padding.
  expect(Number(path!.match(/^M54,([^L]+)/)![1])).toBeCloseTo(308.57142857, 4);
  await panel.locator('select[name="growthReference"]').selectOption("who");
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12");
  await panel
    .locator('select[name="growthReference"]')
    .selectOption("custom-clinic");
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12");
  expect(f.saved).toEqual([]);
});

test("a sparse custom reference keeps all five centiles visible at a younger child's viewport", async ({
  page,
}) => {
  await growthFixture(page, "en", undefined, {
    defaultReference: "custom-sparse",
    defaultMetric: "weight",
    references: [
      {
        id: "custom-sparse",
        nameAr: "مرجع متباعد",
        nameEn: "Sparse reference",
        source: "Synthetic",
        edition: "Test",
        enabled: true,
        tables: [
          {
            id: "sparse-weight",
            metric: "weight",
            sex: "male",
            posture: "",
            rows: [
              {
                id: "sparse0",
                age: 0,
                p3: 2,
                p10: 2.5,
                p50: 3,
                p90: 3.5,
                p97: 4,
              },
              {
                id: "sparse60",
                age: 60,
                p3: 14,
                p10: 16,
                p50: 20,
                p90: 24,
                p97: 26,
              },
            ],
          },
        ],
      },
    ],
  });
  const panel = page.locator(".growth-panel");
  await expect(panel.locator('select[name="growthReference"]')).toHaveValue(
    "custom-sparse",
  );
  await expect(panel.locator("[data-percentile]")).toHaveCount(5);
  expect(
    await panel.locator('[data-percentile="50"]').getAttribute("d"),
  ).not.toContain("NaN");
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12");
});

for (const lang of ["ar", "en"])
  test(`${lang} growth keeps clinic defaults and manual chart selection without reference capture`, async ({
    page,
  }) => {
    const f = await growthFixture(page, lang, undefined, {
      defaultReference: "cdc",
      defaultMetric: "bmi",
      references: [],
    });
    const panel = page.locator(".growth-panel");
    await expect(panel.locator('[name="growthReference"]')).toHaveValue("cdc");
    await expect(panel.locator('[name="growthMetric"]')).toHaveValue("bmi");
    await expect(
      panel.getByText(
        lang === "ar"
          ? /لا يتوفر هذا المنحنى لعمر المريض/
          : /unavailable for the patient's age/,
      ),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", {
        name: lang === "ar" ? "اختيار تلقائي" : "Automatic selection",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      panel.getByRole("button", {
        name: lang === "ar" ? "حفظ المرجع" : "Save reference",
        exact: true,
      }),
    ).toHaveCount(0);
    await panel.locator('[name="growthReference"]').selectOption("who");
    await expect(
      panel.locator('[data-growth-point="growth-now"]'),
    ).toHaveAttribute("data-value", "17.4");
    await panel.locator('[name="growthMetric"]').selectOption("height");
    await expect(panel.locator('[name="growthReference"]')).toHaveValue("who");
    await expect(panel.locator('[name="growthMetric"]')).toHaveValue("height");
    expect(f.saved).toEqual([]);
  });

test("configured default measurement opens automatically with the secretary's value", async ({
  page,
}) => {
  await growthFixture(page, "en", undefined, {
    defaultReference: "cdc",
    defaultMetric: "headCircumference",
    references: [],
  });
  const panel = page.locator(".growth-panel");
  await expect(panel.locator('select[name="growthReference"]')).toHaveValue(
    "cdc",
  );
  await expect(panel.locator('select[name="growthMetric"]')).toHaveValue(
    "headCircumference",
  );
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "47");
});

for (const lang of ["ar", "en"])
  test(`${lang} growth displays secretary measurements and the full history without changing values when switching charts`, async ({
    page,
  }) => {
    const f = await growthFixture(page, lang);
    const panel = page.locator(".growth-panel");
    await expect(panel.locator("[data-growth-point]")).toHaveCount(2);
    await expect(
      panel.locator('[data-growth-point="growth-now"]'),
    ).toHaveAttribute("data-value", "12");
    await panel.locator('select[name="growthReference"]').selectOption("cdc");
    await expect(panel.locator("[data-growth-point]")).toHaveCount(2);
    await panel.locator('select[name="growthMetric"]').selectOption("height");
    await expect(panel.locator("[data-growth-point]")).toHaveCount(1);
    await expect(
      panel.locator('[data-growth-point="growth-now"]'),
    ).toHaveAttribute("data-value", "83");
    expect(f.saved).toEqual([]);
  });

test("growth saves only the chosen measurement and retains measurement time and the complaint", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await panel.getByLabel("Weight · kg", { exact: true }).fill("12.25");
  await panel
    .getByRole("button", { name: "Save measurement", exact: true })
    .click();
  await expect.poll(() => f.saved.length).toBe(1);
  expect(f.saved[0]).toMatchObject({
    version: 4,
    chiefComplaint: "Review",
    observations: {
      ...f.current().observations,
      weight: { value: 12.25, unit: "kg", measuredAt: "2025-07-01T08:55:00Z" },
    },
  });
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12.25");
});

test("a saved correction appears in the following visit's trajectory", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await panel.locator('input[name="growthValue"]').fill("12.25");
  await panel
    .getByRole("button", { name: "Save measurement", exact: true })
    .click();
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12.25");
  f.nextVisit();
  await page
    .locator('.clinical-room-list [data-visit-id="growth-next"]')
    .click();
  await expect(panel.locator("[data-growth-point]")).toHaveCount(3);
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12.25");
  await expect(
    panel.locator('[data-growth-point="growth-next"]'),
  ).toHaveAttribute("data-value", "13");
});

test("a live higher version blocks stale drafts until the doctor cancels and reviews it", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await panel.locator('input[name="growthValue"]').fill("12.5");
  f.update({
    version: 5,
    observations: {
      ...f.current().observations,
      weight: { ...f.current().observations.weight, value: 12.75 },
    },
  });
  await expect(panel.getByText(/The visit changed/)).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Save measurement", exact: true }),
  ).toBeDisabled();
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12.5");
  await panel.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12.75");
  expect(f.saved).toHaveLength(0);
});

test("switching metrics keeps each unsaved draft isolated", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await panel.locator('input[name="growthValue"]').fill("12.5");
  await panel
    .locator('select[name="growthMetric"]')
    .selectOption("headCircumference");
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("47");
  await panel.locator('select[name="growthMetric"]').selectOption("weight");
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12.5");
  expect(f.saved).toHaveLength(0);
});

test("switching children isolates measurements and restores only that child's draft", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await panel.locator('input[name="growthValue"]').fill("12.5");
  const restore = f.otherPatient();
  await page
    .locator('.clinical-room-list [data-visit-id="growth-other"]')
    .click();
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("20");
  await expect(panel.locator("[data-growth-point]")).toHaveCount(1);
  await expect(
    panel.locator('[data-growth-point="growth-other"]'),
  ).toHaveAttribute("data-value", "20");
  await panel.locator('input[name="growthValue"]').fill("20.5");
  restore();
  await page
    .locator('.clinical-room-list [data-visit-id="growth-now"]')
    .click();
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12.5");
  await expect(panel.locator("[data-growth-point]")).toHaveCount(2);
  await expect(panel.locator('[data-growth-point="growth-other"]')).toHaveCount(
    0,
  );
  expect(f.saved).toHaveLength(0);
});

test("a historical height missing posture requires an explicit choice before correction", async ({
  page,
}) => {
  const f = await growthFixture(page);
  f.update({
    version: 5,
    observations: {
      ...f.current().observations,
      height: { value: 83, unit: "cm", measuredAt: "2025-07-01T08:55:00Z" },
    },
  });
  const panel = page.locator(".growth-panel");
  await panel.locator('select[name="growthMetric"]').selectOption("height");
  await expect(panel.locator(".growth-editor select")).toHaveValue("");
  await panel.locator('input[name="growthValue"]').fill("83.5");
  await expect(
    panel.getByRole("button", { name: "Save measurement", exact: true }),
  ).toBeDisabled();
  expect(f.saved).toHaveLength(0);
});

test("a numeric height correction retains an explicitly recorded posture outside the chart convention", async ({
  page,
}) => {
  const f = await growthFixture(page);
  f.update({
    version: 5,
    observations: {
      ...f.current().observations,
      height: {
        value: 83,
        unit: "cm",
        posture: "standing",
        measuredAt: "2025-07-01T08:55:00Z",
      },
    },
  });
  const panel = page.locator(".growth-panel");
  await panel.locator('select[name="growthMetric"]').selectOption("height");
  await panel.locator('input[name="growthValue"]').fill("83.5");
  await expect(
    panel.getByRole("button", { name: "Save measurement", exact: true }),
  ).toBeEnabled();
  await panel
    .getByRole("button", { name: "Save measurement", exact: true })
    .click();
  await expect.poll(() => f.saved.length).toBe(1);
  expect(f.saved[0].observations.height).toMatchObject({
    value: 83.5,
    posture: "standing",
  });
});

test("an unconfirmed network failure retains the draft and requires review before another save", async ({
  page,
}) => {
  const f = await growthFixture(page);
  await page.route("**/api/v1/staff/visits/growth-now/observations", (route) =>
    route.abort("failed"),
  );
  const panel = page.locator(".growth-panel");
  await panel.locator('input[name="growthValue"]').fill("12.5");
  await panel
    .getByRole("button", { name: "Save measurement", exact: true })
    .click();
  await expect(panel.getByText(/Saving could not be confirmed/)).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Save measurement", exact: true }),
  ).toBeDisabled();
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12.5");
  expect(f.current().observations.weight.value).toBe(12);
});

test("clicking the chart fixes age, previews the value and cancellation restores the secretary measurement", async ({
  page,
}) => {
  const f = await growthFixture(page, "ar");
  const panel = page.locator(".growth-panel");
  const current = panel.locator('[data-growth-point="growth-now"]');
  const svg = panel.locator("svg");
  await svg.scrollIntoViewIfNeeded();
  const agePosition = () =>
    current.evaluate((point) => {
      const width = (point as SVGCircleElement).ownerSVGElement!.viewBox.baseVal
        .width;
      return (Number(point.getAttribute("cx")) - 54) / (width - 38 - 54);
    });
  const savedAgePosition = await agePosition();
  const box = (await svg.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await expect(panel.locator('input[name="growthValue"]')).not.toHaveValue(
    "12",
  );
  // Resizing may change pixels, but editing must preserve the age on the axis.
  await expect.poll(agePosition).toBeCloseTo(savedAgePosition, 8);
  await panel.getByRole("button", { name: "إلغاء", exact: true }).click();
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12");
  expect(f.saved).toHaveLength(0);
  await page.screenshot({
    path: test.info().outputPath("growth-wide.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await expect
    .poll(async () =>
      Number((await svg.getAttribute("viewBox"))!.split(" ")[2]),
    )
    .toBeLessThan(400);
  await page.screenshot({
    path: test.info().outputPath("growth-mobile.png"),
    fullPage: true,
  });
});

test("head circumference and ordinary BMI use saved values and unavailable CDC infant BMI stays explicit", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await panel
    .locator('select[name="growthMetric"]')
    .selectOption("headCircumference");
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "47");
  await panel.locator('select[name="growthMetric"]').selectOption("bmi");
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "17.4");
  await panel.locator('select[name="growthReference"]').selectOption("cdc");
  await expect(
    panel.getByText(/unavailable for the patient's age/),
  ).toBeVisible();
  await expect(panel.locator('[data-growth-point="growth-now"]')).toHaveCount(
    0,
  );
  expect(f.saved).toHaveLength(0);
});

test("a read-only doctor can inspect growth but cannot change observations", async ({
  page,
}) => {
  const f = await growthFixture(page, "en", ["clinical.read", "patients.read"]);
  const panel = page.locator(".growth-panel");
  await expect(panel.locator('[data-growth-point="growth-now"]')).toBeVisible();
  await expect(panel.locator('input[name="growthValue"]')).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Save measurement", exact: true }),
  ).toBeDisabled();
  expect(f.saved).toHaveLength(0);
});

test("a historical unsupported unit is explained without offering an implicit conversion", async ({
  page,
}) => {
  const f = await growthFixture(page);
  f.update({
    version: 5,
    observations: {
      ...f.current().observations,
      weight: { value: 20, unit: "lb", measuredAt: "2025-07-01T08:55:00Z" },
    },
  });
  const panel = page.locator(".growth-panel");
  await expect(
    panel.getByText(/recorded measurement unit is not supported/),
  ).toBeVisible();
  await expect(panel.locator(".growth-editor")).toHaveCount(0);
  expect(f.saved).toHaveLength(0);
});

test("a rejected correction retains the draft and the saved point remains unchanged after cancellation", async ({
  page,
}) => {
  const f = await growthFixture(page);
  f.reject("Visit changed on another screen");
  const panel = page.locator(".growth-panel");
  await panel.locator('input[name="growthValue"]').fill("12.5");
  await panel
    .getByRole("button", { name: "Save measurement", exact: true })
    .click();
  await expect(panel.getByRole("alert")).toContainText(
    "Visit changed on another screen",
  );
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12.5");
  expect(f.current().observations.weight.value).toBe(12);
  await panel.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12");
});
