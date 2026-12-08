import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";
import { defaultReceptionPreferences } from "../src/reception/reception-model";
import {
  startLayoutSampling,
  finishLayoutSampling,
  attachLayoutFrames,
} from "./helpers/layout-sampling";

// Patient p1 was born 2021-05-17 and the clinic day is 2026-10-17.
const nextVaccineSchedule = [
  {
    id: "school",
    nameAr: "تطعيم المدرسة",
    nameEn: "School booster",
    doseAr: "منشطة",
    doseEn: "Booster",
    targetAge: { years: 6, months: 0, days: 0 },
    doseAmount: 0.5,
    doseUnit: "ml",
    enabled: true,
  },
  {
    id: "teen",
    nameAr: "تطعيم المراهقة",
    nameEn: "Teen booster",
    doseAr: "منشطة",
    doseEn: "Booster",
    targetAge: { years: 11, months: 0, days: 0 },
    enabled: true,
  },
];
const nextVaccineText = (ar: boolean) =>
  ar ? "تطعيم المدرسة · منشطة" : "School booster · Booster";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} cold diagnosis entry paints complete stable record actions without account settings`, async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.addInitScript(() => {
      const probe = {
        running: true,
        frames: [] as { labels: string[]; editX: number }[],
      };
      (window as any).diagnosisActionsProbe = probe;
      const sample = () => {
        if (!probe.running) return;
        const active =
          document.querySelector(
            '.clinical-workflow-tabs button[aria-pressed="true"]',
          )?.textContent || "";
        if (/Diagnosis|التشخيص/.test(active)) {
          const row = document.querySelector(
            "#clinical-tab-panel .encounter-card .form-actions",
          );
          const buttons = [...(row?.querySelectorAll("button") || [])].filter(
            (button) =>
              button.getClientRects().length &&
              getComputedStyle(button).visibility === "visible",
          );
          if (buttons.length)
            probe.frames.push({
              labels: buttons.map((button) => button.textContent!.trim()),
              editX:
                buttons
                  .find((button) => button.dataset.action === "edit")
                  ?.getBoundingClientRect().x ?? -1,
            });
        }
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    const f = await fixture(page, {
      lang,
      savedEncounters: true,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page.evaluate(() => document.fonts.ready);
    await page
      .getByRole("button", {
        name: lang === "ar" ? "التشخيص" : "Diagnosis",
        exact: true,
      })
      .click();
    const actions = page.locator(
      "#clinical-tab-panel .encounter-card .form-actions",
    );
    await expect(
      actions.getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      }),
    ).toBeEnabled();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const frames = await page.evaluate(() => {
      const probe = (window as any).diagnosisActionsProbe;
      probe.running = false;
      return probe.frames as { labels: string[]; editX: number }[];
    });
    expect(frames.length).toBeGreaterThan(0);
    const expected = [lang === "ar" ? "تعديل" : "Edit"];
    expect(
      frames.every((frame) => frame.labels.join(",") === expected.join(",")),
    ).toBe(true);
    const x = frames.map((frame) => frame.editX);
    expect(Math.max(...x) - Math.min(...x)).toBeLessThanOrEqual(1);
    expect(
      requests.some((url) =>
        /\/assets\/(?:settings|account-access)-/.test(url),
      ),
    ).toBe(false);
    expect(
      requests.some((url) =>
        /\/api\/v1\/staff\/(?:data-access|application-access)/.test(url),
      ),
    ).toBe(false);
    expect(f.writes).toHaveLength(0);
  });
}

test("diagnosis complaint stays populated through the first rendered frames", async ({
  page,
}, info) => {
  await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.evaluate(() => {
    const w = window as any;
    w.complaintFrames = [];
    const sample = () => {
      const el = document.querySelector<HTMLTextAreaElement>(
        ".clinical-complaint-card textarea",
      );
      if (el)
        w.complaintFrames.push({
          value: el.value,
          disabled: el.matches(":disabled"),
          height: el.getBoundingClientRect().height,
        });
      w.complaintRAF = requestAnimationFrame(sample);
    };
    sample();
  });
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Diagnosis", exact: true })
    .click();
  await expect(page.locator(".clinical-complaint-card textarea")).toHaveValue(
    "سعال وحرارة منذ يومين",
  );
  await page.waitForTimeout(500);
  const frames = await page.evaluate(() => {
    const w = window as any;
    cancelAnimationFrame(w.complaintRAF);
    return w.complaintFrames;
  });
  await info.attach("complaint-frames", {
    body: JSON.stringify(frames),
    contentType: "application/json",
  });
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.every((f: any) => f.value === "سعال وحرارة منذ يومين")).toBe(
    true,
  );
  expect(new Set(frames.map((f: any) => f.disabled)).size).toBe(1);
});

test("returning to diagnosis reuses the selected visit complaint without another read", async ({
  page,
}) => {
  await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const tabs = page.locator(".clinical-workflow-tabs");
  await tabs.getByRole("button", { name: "Diagnosis", exact: true }).click();
  await expect(page.locator(".clinical-complaint-card textarea")).toHaveValue(
    "سعال وحرارة منذ يومين",
  );
  await tabs.getByRole("button", { name: "Growth", exact: true }).click();
  let reads = 0;
  await page.route(
    "**/api/v1/staff/reception/visits/v1/preparation",
    async (route) => {
      reads++;
      await route.fallback();
    },
  );
  await tabs.getByRole("button", { name: "Diagnosis", exact: true }).click();
  await expect(page.locator(".clinical-complaint-card textarea")).toHaveValue(
    "سعال وحرارة منذ يومين",
  );
  expect(reads).toBe(0);
});

for (const [lang, theme, width] of [
  ["ar", "light", 1440],
  ["ar", "dark", 390],
  ["en", "light", 390],
  ["en", "dark", 1440],
] as const)
  test(`${lang} ${theme} ${width} summary headings keep their first-paint color and icon sizes on open and reload`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const gate = () => {
      let release!: () => void;
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { promise, release };
    };
    let room = gate(),
      history = gate();
    const icons = [
      ".clinical-diagnosis-summary > strong > svg",
      ".clinical-plan-summary > strong > svg",
      ".clinical-complaint > strong > svg",
      ".clinical-measurements > strong > svg",
    ];
    const inspect = async () => {
      const snapshot = await page.locator(".clinical-patient-summary").evaluate(
        (summary, icons) => ({
          color: getComputedStyle(
            summary.querySelector(".clinical-allergies > strong")!,
          ).color,
          allergyBorder: getComputedStyle(
            summary.querySelector(".clinical-allergies")!,
          ).borderInlineStartWidth,
          sizes: icons.map((selector) => {
            const box = summary
              .querySelector(selector)!
              .getBoundingClientRect();
            return [box.width, box.height];
          }),
        }),
        icons,
      );
      expect
        .soft(snapshot.color)
        .toBe(theme === "dark" ? "rgb(255, 150, 156)" : "rgb(179, 68, 68)");
      expect.soft(snapshot.sizes).toEqual(icons.map(() => [16, 16]));
      expect.soft(snapshot.allergyBorder).toBe("2px");
    };
    const f = await fixture(page, {
      lang,
      beforeOpen: async () => {
        await page.addInitScript(
          (theme) => localStorage.setItem("praxisrx-theme", theme),
          theme,
        );
        await page.route("**/api/v1/staff/**", async (route) => {
          const url = new URL(route.request().url());
          if (
            url.pathname.endsWith("/visits") &&
            url.searchParams.get("status") === "in_room"
          )
            await room.promise;
          if (
            url.pathname.endsWith("/clinical-profiles") ||
            (url.pathname.endsWith("/records") &&
              url.searchParams.get("kind") === "longitudinal_history")
          )
            await history.promise;
          await route.fallback();
        });
      },
    });
    try {
      for (const reload of [false, true]) {
        if (reload) {
          room = gate();
          history = gate();
          await page.reload();
        }
        await expect(
          page.locator('.clinical-patient-summary[data-empty="true"]'),
        ).toBeVisible();
        await inspect();
        room.release();
        await expect(
          page.locator('.clinical-room-list [data-visit-id="v1"]'),
        ).toBeVisible();
        const allergy = page.locator(".clinical-allergies");
        await expect(allergy).not.toHaveAttribute("data-recorded", "true");
        await inspect();
        history.release();
        await expect(allergy).toContainText("Penicillin");
        await expect(allergy).toHaveAttribute("data-recorded", "true");
        await inspect();
        await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
        await expect(allergy).toContainText(
          lang === "ar"
            ? "لا توجد حساسية حسب التقييم المسجل"
            : "No allergies in the recorded assessment",
        );
        await expect(allergy).toHaveAttribute("data-recorded", "false");
        await expect(allergy).toHaveCSS("border-inline-start-width", "2px");
        await inspect();
      }
      expect(f.runtimeErrors).toEqual([]);
    } finally {
      room.release();
      history.release();
    }
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} returning from the header profile keeps the clinical workspace ready and its draft intact`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    await page.route("**/api/v1/staff/auth/profile", (route) =>
      route.fulfill({
        json: {
          data: {
            id: "doctor",
            username: "doctor",
            nameAr: "طبيب الاختبار",
            nameEn: "Test doctor",
            phone: "01012345678",
            email: "doctor@example.test",
          },
        },
      }),
    );
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    const tab = page.locator(".clinical-workflow-tabs").getByRole("button", {
      name: ar ? "خطة العلاج" : "Treatment Plan",
      exact: true,
    });
    await tab.click();
    const instructions = page.locator(
      '.clinical-treatment-plan [name="instructions"]',
    );
    await instructions.fill("Unfinished clinical plan");
    await page.locator(".clinical-workspace").evaluate((element) => {
      (window as any).originalClinicalWorkspace = element;
    });
    let returningReads = 0;
    const releases: (() => void)[] = [];
    let holdReads = false;
    await page.route(
      /\/api\/v1\/staff\/(?:patients|visits)(?:[/?]|$)/,
      async (route) => {
        if (holdReads && route.request().method() === "GET") {
          returningReads++;
          await new Promise<void>((resolve) => releases.push(resolve));
        }
        await route.fallback();
      },
    );
    try {
      for (let round = 0; round < 2; round++) {
        await page.locator(".account-button").click();
        await expect(page.locator(".account-profile")).toBeVisible();
        await expect(page.locator(".clinical-workspace")).toBeHidden();
        holdReads = true;
        await page.locator(".account-button").click();
        // Inspect the very next paint while any new clinical reads stay held.
        const frame = await page.evaluate(
          () =>
            new Promise<{ ready: boolean; same: boolean }>((resolve) => {
              requestAnimationFrame(() => {
                const clinical = document.querySelector(".clinical-workspace");
                const room = clinical?.querySelector(".clinical-room-list");
                resolve({
                  ready: !!room?.getClientRects().length,
                  same: clinical === (window as any).originalClinicalWorkspace,
                });
              });
            }),
        );
        expect(frame).toEqual({ ready: true, same: true });
        await expect(tab).toHaveAttribute("aria-pressed", "true");
        await expect(
          page.locator('.clinical-room-list [data-visit-id="v2"]'),
        ).toHaveAttribute("aria-pressed", "true");
        await expect(instructions).toHaveValue("Unfinished clinical plan");
        expect(returningReads).toBe(0);
      }
    } finally {
      holdReads = false;
      releases.forEach((release) => release());
    }
    await page.locator(".account-button").click();
    await expect(page.locator(".account-profile")).toBeVisible();
    await page.locator(".system-header-workspace-home").click();
    await expect(page.locator(".doctor-app-cards")).toBeVisible();
    await expect(page.locator(".clinical-workspace")).toHaveCount(0);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} historical test details isolate prior-visit results captured here across pages, empty visits and retries`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      previousVisits: ["capture-visit", "empty-visit", "request-visit"].map(
        (id, index) => ({
          id,
          patientId: "p1",
          arrivedAt: `2026-09-${20 - index}T08:00:00Z`,
          status: "completed",
        }),
      ),
    });
    const source = {
      id: "captured-prior-order",
      patientId: "merged-patient",
      visitId: "request-visit",
      resultVisitId: "capture-visit",
      name: "Prior requested CBC",
      category: "laboratory",
      instructions: "Original request instructions",
      status: "resulted",
      result: { text: "Saved in capture visit\nHb 12.5" },
      createdAt: "2026-09-18T08:10:00Z",
      visitDate: "2026-09-18",
      version: 2,
    };
    const rows = [
      {
        ...source,
        id: "same-visit",
        visitId: "capture-visit",
        name: "Same visit request",
      },
      {
        ...source,
        id: "other-capture",
        resultVisitId: "v1",
        name: "Other visit result",
      },
      {
        ...source,
        id: "pending-order",
        status: "ordered",
        name: "Pending order",
      },
      {
        ...source,
        id: "cancelled-order",
        status: "cancelled",
        name: "Cancelled order",
      },
      {
        ...source,
        id: "legacy-order",
        resultVisitId: "",
        name: "Legacy source visit result",
      },
      { ...source, id: "unlinked-order", visitId: "", name: "Unlinked order" },
      source,
    ];
    let failReads = false;
    const offsets = new Set<number>();
    await page.route("**/api/v1/staff/test-orders?**", (route) => {
      if (failReads)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Historical test results unavailable",
            },
          },
        });
      const query = new URL(route.request().url()).searchParams;
      const selected = rows.filter(
        (row) => !query.get("visitId") || row.visitId === query.get("visitId"),
      );
      const offset = Number(query.get("offset") || 0);
      offsets.add(offset);
      return route.fulfill({
        headers: {
          "X-Has-More": String(offset + 2 < selected.length),
          "X-Page-Limit": "2",
        },
        json: { data: selected.slice(offset, offset + 2) },
      });
    });
    const attachmentReads: string[] = [];
    await page.route("**/api/v1/staff/attachments?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      const forSource = query.get("testOrderId") === source.id;
      if (forSource) attachmentReads.push(query.get("patientId") || "");
      return route.fulfill({
        json: {
          data: forSource
            ? [
                {
                  id: "prior-report",
                  patientId: source.patientId,
                  testOrderId: source.id,
                  name: "prior-CBC.pdf",
                },
              ]
            : [],
        },
      });
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').focus();
    await page.keyboard.press("Enter");
    const testsTab = page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true });
    await testsTab.focus();
    await testsTab.press("Enter");
    await expect(testsTab).toHaveAttribute("aria-pressed", "true");
    const history = page.getByRole("region", {
      name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
      exact: true,
    });
    const show = (visitId: string) =>
      history
        .locator(`[data-visit-id="${visitId}"]`)
        .getByRole("button", {
          name: ar ? "عرض التفاصيل" : "View Details",
          exact: true,
        })
        .click();
    await show("capture-visit");
    const dialog = page.getByRole("dialog");
    const results = dialog.getByRole("region", {
      name: ar ? "نتائج الفحوصات المطلوبة" : "Requested Test Results",
      exact: true,
    });
    await expect(results).toBeVisible();
    await expect(results.locator("[data-order-id]")).toHaveCount(1);
    await expect(results).toContainText(source.name);
    await expect(results).toContainText(source.instructions);
    await expect(results).toContainText(
      ar ? "زيارة 2026/09/18" : "Visit 18/09/2026",
    );
    await results.locator("summary").click();
    await expect(
      results.getByText("Saved in capture visit\nHb 12.5", { exact: true }),
    ).toBeVisible();
    await expect(
      results.getByText("prior-CBC.pdf", { exact: true }),
    ).toBeVisible();
    expect(attachmentReads).toContain("merged-patient");
    expect(offsets.has(6)).toBe(true);
    await expect(
      dialog.getByRole("region", {
        name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
        exact: true,
      }),
    ).toContainText("Same visit request");
    await expect(results.locator("form, input, textarea, select")).toHaveCount(
      0,
    );
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await results.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await dialog.screenshot({
        path: test
          .info()
          .outputPath(`historical-captured-results-${lang}-${width}.png`),
      });
    }
    await page.keyboard.press("Escape");
    await show("empty-visit");
    const emptyText = ar
      ? "لا توجد نتائج لفحوصات مطلوبة من زيارات سابقة مسجلة في هذه الزيارة."
      : "No results from tests requested in previous visits were recorded in this visit.";
    await expect(results.getByText(emptyText, { exact: true })).toBeVisible();
    await expect(results.locator("[data-order-id]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    // Test orders are read once per patient; a live result change makes the
    // next read happen, and that read is the one that fails.
    failReads = true;
    f.emit("test.result");
    await show("capture-visit");
    await expect(results.getByRole("alert")).toContainText(
      "Historical test results unavailable",
    );
    await expect(results.getByText(emptyText, { exact: true })).toHaveCount(0);
    failReads = false;
    await results
      .getByRole("button", {
        name: ar ? "إعادة المحاولة" : "Retry",
        exact: true,
      })
      .click();
    await expect(results.locator("[data-order-id]")).toHaveCount(1);
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous prescription visit details display its saved requested tests`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      previousVisits: [
        {
          id: "prescription-previous",
          patientId: "p1",
          arrivedAt: "2026-09-10T08:00:00Z",
          status: "completed",
        },
      ],
      summaryRecords: [
        {
          id: "previous-rx",
          patientId: "p1",
          visitId: "prescription-previous",
          kind: "prescription",
          status: "saved",
          version: 1,
          createdAt: "2026-09-10T08:15:00Z",
          body: {
            medicines: [{ name: "Historical medicine", amount: 2, unit: "ml" }],
            selectedTestOrderIds: ["saved-request"],
            instructions: "Historical instructions",
          },
        },
      ],
    });
    await page.route("**/api/v1/staff/test-orders?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("visitId") !== "prescription-previous")
        return route.fallback();
      return route.fulfill({
        json: {
          data: [
            {
              id: "saved-request",
              patientId: "p1",
              visitId: "prescription-previous",
              status: "ordered",
              name: "Historical CBC",
              instructions: "Historical test notes",
            },
            {
              id: "not-selected",
              patientId: "p1",
              visitId: "prescription-previous",
              status: "ordered",
              name: "Not selected on this prescription",
            },
          ],
        },
      });
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("navigation", {
        name: ar ? "أقسام رعاية المريض" : "Patient Care Sections",
      })
      .getByRole("button", {
        name: ar ? "الروشتة" : "Prescription",
        exact: true,
      })
      .click();
    await page
      .getByRole("region", {
        name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
        exact: true,
      })
      .locator('[data-visit-id="prescription-previous"]')
      .getByRole("button", {
        name: ar ? "عرض التفاصيل" : "View Details",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    const section = dialog.getByRole("region", {
      name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
      exact: true,
    });
    await expect(section.getByRole("listitem")).toHaveCount(1);
    await expect(section).toContainText("Historical CBC");
    await expect(section).toContainText("Historical test notes");
    await expect(section).not.toContainText(
      "Not selected on this prescription",
    );
    await expect(dialog).toContainText("Historical instructions");
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous visit strips retain the booked day after attendance crosses midnight`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const previous = {
      id: "after-midnight-history",
      patientId: "p1",
      status: "completed",
      registrationOrigin: "booking",
      bookingDay: "2026-11-01",
      slotAt: "2026-11-01T18:00:00Z",
      arrivedAt: "2026-11-02T00:15:00+02:00",
      createdAt: "2026-11-02T00:15:00+02:00",
      observations: {},
      version: 1,
    };
    const f = await fixture(page, { lang, previousVisits: [previous] });
    f.visits[0].arrivedAt = "2026-11-02T10:00:00+02:00";
    await page.waitForLoadState("networkidle");
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("navigation", {
        name: ar ? "أقسام رعاية المريض" : "Patient Care Sections",
      })
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    const strip = page
      .getByRole("region", {
        name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
        exact: true,
      })
      .locator('[data-visit-id="after-midnight-history"]');
    await expect(strip.locator("time")).toHaveText("01/11/2026");
    await strip
      .getByRole("button", {
        name: ar ? "عرض التفاصيل" : "View Details",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      ar
        ? "لا توجد بيانات مسجلة في هذا القسم لهذه الزيارة."
        : "No data is recorded in this section for this visit.",
    );
    await page.keyboard.press("Escape");
    await strip.screenshot({
      path: test.info().outputPath(`booked-visit-date-${lang}.png`),
    });
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} measurement details show localized value and unit pairs with fixed units, zero and legacy observations`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      fullIntake: true,
      defaultHeightPosture: "recumbent",
    });
    Object.assign(f.visits[0].observations, {
      height: { value: 50, unit: "cm", posture: "standing" },
      weight: { value: 20, unit: "kg" },
      bmi: { value: 20, unit: "kg/m²" },
      headCircumference: { value: 20, unit: "cm" },
      customScore: { value: 0, unit: "points" },
      retiredMetric: { value: "retained", unit: "legacy-unit" },
    });
    await page.waitForLoadState("networkidle");
    await page.reload();
    const summary = page.locator(".clinical-measurements");
    const viewMeasurements = summary.getByRole("button", {
      name: ar ? "عرض" : "View",
      exact: true,
    });
    await expect(viewMeasurements).toBeVisible({ timeout: 15000 });
    const standingLabel = ar
      ? "وضع قياس الطول: واقف"
      : "Height Posture: Standing";
    await expect(summary.getByRole("img", { name: standingLabel })).toHaveCount(
      1,
    );
    await summary
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName(
      ar ? "القياسات والعلامات الحيوية" : "Measurements and Vital Signs",
    );
    await expect(dialog.getByRole("img", { name: standingLabel })).toHaveCount(
      1,
    );
    const readings = dialog.locator(".clinical-measurement-detail dd > bdi");
    for (const [index, expected] of (ar
      ? ["50 سنتيمتر", "20 كيلوجرام", "20 كيلوجرام/متر مربع", "20 سنتيمتر"]
      : ["50 cm", "20 kg", "20 kg/m²", "20 cm"]
    ).entries())
      await expect(readings.nth(index)).toHaveText(expected);
    await expect(readings.first()).toHaveCSS("direction", ar ? "rtl" : "ltr");
    await expect(dialog).toContainText(ar ? "0 نقطة" : "0 points");
    await expect(dialog).toContainText("retained legacy-unit");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await dialog.screenshot({
        path: test.info().outputPath(`measurement-units-${lang}-${width}.png`),
      });
    }
    await page.keyboard.press("Escape");
    for (const posture of ["recumbent", "lying", undefined]) {
      f.visits[0].observations.height.posture = posture;
      await page.waitForLoadState("networkidle");
      await page.reload();
      await expect(viewMeasurements).toBeVisible({ timeout: 15000 });
      const label = ar ? "وضع قياس الطول: مستلقي" : "Height Posture: Recumbent";
      await expect(summary.getByRole("img", { name: label })).toHaveCount(
        posture ? 1 : 0,
      );
      await summary
        .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
        .click();
      await expect(dialog.getByRole("img", { name: label })).toHaveCount(
        posture ? 1 : 0,
      );
      if (posture)
        await expect(
          dialog.getByRole("img", { name: label }).locator("svg"),
        ).toHaveCSS("transform", "matrix(0, 1, -1, 0, 0, 0)");
      else {
        await expect(summary.getByRole("img")).toHaveCount(0);
        await expect(dialog.getByRole("img")).toHaveCount(0);
      }
      await page.keyboard.press("Escape");
    }
    expect(f.visits[0].observations.weight).toEqual({ value: 20, unit: "kg" });
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

test("create-only clinicians can complete untouched history sections without editing saved sections", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    noSavedProfile: true,
    permissions: [
      "patients.read",
      "clinical.read",
      "clinical.create",
      "visits.finish",
    ],
  });
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.clinical-room-list [data-visit-id="v3"]').press("Enter");
  const panel = page.locator("#clinical-tab-panel");
  await expect(
    page.locator('.clinical-patient-summary[data-empty="true"]'),
  ).toHaveCount(0, { timeout: 15000 });
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Medical History", exact: true })
    .press("Enter");
  const allergies = panel.getByRole("form", { name: "Allergies", exact: true });
  const conditions = panel.getByRole("form", {
    name: "Chronic Conditions",
    exact: true,
  });
  const history = panel.getByRole("form", {
    name: "Medical History",
    exact: true,
  });
  await allergies
    .getByLabel("Allergen", { exact: true })
    .fill("Initial allergen");
  await allergies
    .getByLabel("Reaction", { exact: true })
    .fill("Initial reaction");
  await allergies.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(
    allergies.getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  await expect(
    conditions.getByLabel("Condition", { exact: true }),
  ).toBeEditable();
  await conditions
    .getByLabel("Condition", { exact: true })
    .fill("Initial condition");
  await conditions.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  await expect(history.locator('[name="birthHistory"]')).toBeEditable();
  await history.locator('[name="birthHistory"]').fill("Initial birth history");
  await history.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(3);
  expect(f.writes.map((write) => [write.path, write.body.section])).toEqual([
    ["/staff/clinical-profiles", "allergies"],
    ["/staff/clinical-profiles", "chronic_conditions"],
    ["/staff/clinical-profiles", "history"],
  ]);
  expect(f.writes[1].body.sourceId).toBeTruthy();
  expect(f.writes[2].body.sourceId).not.toBe(f.writes[1].body.sourceId);
  await expect(panel).toContainText("Initial birth history");
  expect(f.runtimeErrors).toEqual([]);
});

test("new history sections save without validating unfinished sibling sections", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    noSavedProfile: true,
    medicalHistoryFields: [
      {
        id: "allergies",
        type: "allergies",
        nameAr: "الحساسية",
        nameEn: "Allergies",
        enabled: true,
      },
      {
        id: "conditions",
        type: "chronic_conditions",
        nameAr: "الأمراض المزمنة",
        nameEn: "Chronic Conditions",
        enabled: true,
      },
      {
        id: "score",
        type: "number",
        nameAr: "الدرجة",
        nameEn: "Score",
        enabled: true,
        required: true,
      },
    ],
  });
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.clinical-room-list [data-visit-id="v3"]').press("Enter");
  const panel = page.locator("#clinical-tab-panel");
  await expect(
    page.locator('.clinical-patient-summary[data-empty="true"]'),
  ).toHaveCount(0, { timeout: 15000 });
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Medical History", exact: true })
    .press("Enter");
  const allergies = panel.getByRole("form", { name: "Allergies", exact: true });
  const conditions = panel.getByRole("form", {
    name: "Chronic Conditions",
    exact: true,
  });
  const history = panel.getByRole("form", {
    name: "Medical History",
    exact: true,
  });
  await conditions.getByLabel("Status", { exact: true }).selectOption("active");
  await allergies.getByLabel("Allergen", { exact: true }).fill("New allergen");
  await allergies.getByLabel("Reaction", { exact: true }).fill("Rash");
  await allergies.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body).toMatchObject({
    section: "allergies",
    profile: {
      chronicConditions: [],
      conditionAssessment: "unknown",
      historyAnswers: {},
    },
  });
  await expect(history.getByLabel("Score", { exact: true })).toBeEditable();
  await expect(conditions.getByLabel("Status", { exact: true })).toHaveValue(
    "active",
  );
  await history.getByLabel("Score", { exact: true }).fill("7");
  await history.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].body).toMatchObject({
    section: "history",
    profile: {
      historyAnswers: { score: 7 },
      allergies: [expect.objectContaining({ name: "New allergen" })],
      chronicConditions: [],
    },
  });
  await expect(
    conditions.getByLabel("Condition", { exact: true }),
  ).toBeEditable();
  expect(f.runtimeErrors).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const section of ["allergies", "chronic_conditions"] as const)
    test(`${lang} saving ${section} keeps medical history fields and neighbouring actions stable`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const f = await fixture(page, { lang, savedConditions: true });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", {
          name: ar ? "التاريخ المرضى" : "Medical History",
          exact: true,
        })
        .click();
      const form = page.locator(`.medical-history-section-${section}`);
      const neighbour = page.locator(
        `.medical-history-section-${section === "allergies" ? "chronic_conditions" : "allergies"}`,
      );
      const history = page.locator(".medical-history-section-history");
      const editName = ar ? "تعديل" : "Edit";
      const saveName = ar ? "حفظ" : "Save";
      await form.getByRole("button", { name: editName, exact: true }).click();
      await history
        .getByRole("button", { name: editName, exact: true })
        .click();
      const birth = history.locator('[name="birthHistory"]');
      await birth.fill("Unsaved history stays editable");
      const input = form
        .getByLabel(
          section === "allergies"
            ? ar
              ? "المسبب"
              : "Allergen"
            : ar
              ? "المرض"
              : "Condition",
          { exact: true },
        )
        .first();
      await input.fill("Updated entry");
      let releaseSave!: () => void;
      const pending = new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      let requested = false;
      await page.route("**/api/v1/staff/records/*", async (route) => {
        if (route.request().method() !== "PUT") return route.fallback();
        requested = true;
        const body = route.request().postDataJSON();
        await pending;
        return route.fulfill({
          json: {
            data: {
              id: "profile",
              patientId: "p1",
              visitId: "v1",
              kind: "longitudinal_history",
              status: "saved",
              version: 100,
              body: JSON.stringify(body.body),
            },
          },
        });
      });
      const add = form.locator(".medical-history-add");
      const bounds = await form.boundingBox();
      const inputPadding = await input.evaluate(
        (element) => getComputedStyle(element).paddingInlineStart,
      );
      await form.getByRole("button", { name: saveName, exact: true }).click();
      await expect.poll(() => requested).toBe(true);
      try {
        // Saving locks only the submitted form, without changing its layout.
        await expect(input).toBeVisible();
        await expect(input).toBeDisabled();
        await expect(input).toHaveCSS("padding-inline-start", inputPadding);
        await expect(add).toBeVisible();
        expect((await form.boundingBox())?.height).toBe(bounds?.height);
        await expect(birth).toBeEditable();
        await expect(
          neighbour.getByRole("button", { name: editName, exact: true }),
        ).toBeEnabled();
        await expect(
          history.getByRole("button", {
            name: ar ? "إلغاء" : "Cancel",
            exact: true,
          }),
        ).toBeEnabled();
        await birth.fill("Edited during another section's save");
        await expect(
          history.getByRole("button", { name: saveName, exact: true }),
        ).toBeDisabled();
        await history.evaluate((form) =>
          form.dispatchEvent(
            new Event("submit", { bubbles: true, cancelable: true }),
          ),
        );
        await expect(birth).toBeEditable();
      } finally {
        releaseSave();
      }
      await expect(
        form.getByRole("button", { name: editName, exact: true }),
      ).toBeEnabled();
      await expect(input).toBeHidden();
      await expect(add).toBeHidden();
      await expect(birth).toHaveValue("Edited during another section's save");
      await expect(
        history.getByRole("button", { name: saveName, exact: true }),
      ).toBeEnabled();
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} medical history sections edit and save independently at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1050 });
      const f = await fixture(page, { lang, savedConditions: true });
      let revision = 100;
      await page.route("**/api/v1/staff/records/*", async (route) => {
        if (route.request().method() !== "PUT") return route.fallback();
        const body = route.request().postDataJSON();
        f.writes.push({ path: "/staff/records/profile", body });
        return route.fulfill({
          json: {
            data: {
              id: "profile",
              patientId: "p1",
              visitId: "v1",
              kind: "longitudinal_history",
              status: "saved",
              version: ++revision,
              body: JSON.stringify(body.body),
            },
          },
        });
      });
      await page.evaluate(() => document.fonts.ready);
      await page
        .locator('.clinical-room-list [data-visit-id="v1"]')
        .press("Enter");
      await expect(
        page.locator('.clinical-patient-summary[data-empty="true"]'),
      ).toHaveCount(0, { timeout: 15000 });
      const panel = page.locator("#clinical-tab-panel");
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", {
          name: ar ? "التاريخ المرضى" : "Medical History",
          exact: true,
        })
        .press("Enter");
      const allergies = panel.getByRole("form", {
        name: ar ? "الحساسية" : "Allergies",
        exact: true,
      });
      const conditions = panel.getByRole("form", {
        name: ar ? "الأمراض المزمنة" : "Chronic Conditions",
        exact: true,
      });
      const history = panel.getByRole("form", {
        name: ar ? "التاريخ المرضي" : "Medical History",
        exact: true,
      });
      await expect(allergies).toBeVisible({ timeout: 15000 });
      await expect(conditions).toBeVisible();
      await expect(history).toBeVisible();
      await allergies
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      const allergen = allergies
        .getByLabel(ar ? "المسبب" : "Allergen", { exact: true })
        .first();
      await expect(allergen).toHaveAttribute("type", "text");
      await expect(allergen).not.toHaveAttribute("list", /.+/);
      await expect(page.locator("#praxisrx-allergens")).toHaveCount(0);
      await expect(
        conditions
          .getByLabel(ar ? "المرض" : "Condition", { exact: true })
          .first(),
      ).toBeDisabled();
      await expect(history.locator('[name="birthHistory"]')).toBeDisabled();
      await history
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      await history
        .locator('[name="birthHistory"]')
        .fill("Unsaved birth-history draft");
      await allergies
        .getByLabel(ar ? "المسبب" : "Allergen", { exact: true })
        .first()
        .fill("Changed allergen");
      await allergies
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect.poll(() => f.writes.length).toBe(1);
      expect(f.writes[0].body.body).toMatchObject({
        historySection: "allergies",
        profile: {
          allergies: [expect.objectContaining({ name: "Changed allergen" })],
          chronicConditions: expect.arrayContaining([
            expect.objectContaining({ name: "Asthma" }),
          ]),
        },
      });
      expect(f.writes[0].body.body.profile.birthHistory).not.toBe(
        "Unsaved birth-history draft",
      );
      await expect(history.locator('[name="birthHistory"]')).toHaveValue(
        "Unsaved birth-history draft",
      );
      await conditions
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      await conditions
        .getByLabel(ar ? "المرض" : "Condition", { exact: true })
        .first()
        .fill("Unsaved condition");
      await conditions
        .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
        .click();
      await expect(
        conditions
          .getByLabel(ar ? "المرض" : "Condition", { exact: true })
          .first(),
      ).toHaveValue("Asthma");
      await expect(history.locator('[name="birthHistory"]')).toHaveValue(
        "Unsaved birth-history draft",
      );
      await history
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect.poll(() => f.writes.length).toBe(2);
      expect(f.writes[1].body.body).toMatchObject({
        historySection: "history",
        profile: {
          birthHistory: "Unsaved birth-history draft",
          allergies: [expect.objectContaining({ name: "Changed allergen" })],
        },
      });
      const separator = panel.locator(".medical-history-section-divider");
      await expect(separator).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await panel.screenshot({
        path: test.info().outputPath("independent-medical-history.png"),
      });
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} doctor investigations separates current requests from prior results and shows a new request after saving and reloading`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    f.orders.push(
      {
        ...f.orders[0],
        id: "older-result",
        visitId: "older-visit",
        name: "Older visit test",
      },
      {
        ...f.orders[1],
        id: "current-pending",
        visitId: "v1",
        name: "Current pending test",
      },
      {
        ...f.orders[0],
        id: "current-result",
        visitId: "v1",
        name: "Current saved test",
      },
      { ...f.orders[1], id: "unlinked", visitId: "", name: "Unlinked test" },
    );
    await page.route("**/api/v1/staff/test-orders", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      f.writes.push({ path: "/staff/test-orders", body });
      const created = {
        ...f.orders[1],
        ...body,
        id: "new-current-order",
        status: "ordered",
        result: null,
        version: 1,
      };
      f.orders.unshift(created);
      return route.fulfill({ status: 201, json: { data: created } });
    });
    await page.evaluate(() => document.fonts.ready);
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      page.locator('.clinical-patient-summary[data-empty="true"]'),
    ).toHaveCount(0, { timeout: 15000 });
    const panel = page.locator("#clinical-tab-panel");
    await expect(panel).toHaveAttribute("aria-busy", "false", {
      timeout: 15000,
    });
    const testsTab = page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true });
    await testsTab.click();
    await expect(testsTab).toHaveAttribute("aria-pressed", "true");
    const results = panel.getByRole("region", {
      name: ar ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results",
      exact: true,
    });
    const current = panel.getByRole("region", {
      name: ar ? "طلبات فحوصات الزيارة" : "Visit Test Requests",
      exact: true,
    });
    for (const name of ["Current pending test", "Current saved test"])
      await expect(
        current.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    await expect(
      current.getByLabel(ar ? "النتيجة" : "Result", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(results.locator("[data-result-visit-id]")).toHaveCount(2);
    for (const summary of await results.locator("summary").all())
      await summary.click();
    for (const name of ["CBC", "CRP", "Older visit test"])
      await expect(
        results.getByRole("heading", { name, exact: true }),
      ).toBeVisible({ timeout: 15000 });
    for (const name of [
      "Current pending test",
      "Current saved test",
      "Unlinked test",
    ])
      await expect(
        results.getByRole("heading", { name, exact: true }),
      ).toHaveCount(0);
    const request = panel.locator(".card").filter({
      has: page.getByRole("heading", {
        name: ar ? "طلب فحص جديد" : "Order a New Test",
        exact: true,
      }),
    });
    await request
      .getByLabel(ar ? "الفحص" : "Test", { exact: true })
      .fill("New current visit test");
    const notes = "Requested investigation\nKeep this note on its own line";
    await request
      .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
      .fill(notes);
    await request
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0]).toMatchObject({
      path: "/staff/test-orders",
      body: { patientId: "p1", visitId: "v1", name: "New current visit test" },
    });
    await expect(
      request.getByLabel(ar ? "الفحص" : "Test", { exact: true }),
    ).toHaveValue("");
    await expect(
      results.getByRole("heading", {
        name: "New current visit test",
        exact: true,
      }),
    ).toHaveCount(0);
    const savedRequest = current
      .locator(".clinical-investigation-order")
      .filter({
        has: page.getByRole("heading", {
          name: "New current visit test",
          exact: true,
        }),
      });
    await expect(savedRequest).toBeVisible();
    await expect(savedRequest).toContainText(ar ? "أخرى" : "Other");
    await expect(savedRequest).not.toContainText(
      ar ? "بانتظار النتيجة" : "Awaiting Result",
    );
    await expect(savedRequest.getByText(notes, { exact: true })).toBeVisible();
    await expect(
      current.getByText("Unlinked test", { exact: true }),
    ).toHaveCount(0);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await current.screenshot({
        path: test
          .info()
          .outputPath(`current-test-requests-${lang}-${width}.png`),
      });
    }
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(panel).toHaveAttribute("aria-busy", "false", {
      timeout: 15000,
    });
    await testsTab.click();
    await expect(savedRequest.getByText(notes, { exact: true })).toBeVisible();
    await expect(savedRequest).not.toContainText(
      ar ? "بانتظار النتيجة" : "Awaiting Result",
    );
    expect(f.writes).toHaveLength(1);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} investigations workspace presents results and empty capture forms without overflow at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, {
        lang,
        permissions: [
          "patients.read",
          "clinical.read",
          "clinical.write",
          "clinical.create",
          "results.create",
          "results.capture",
          "attachments.upload",
          "visits.finish",
        ],
        previousVisits: [
          {
            id: "old-visit",
            patientId: "p1",
            arrivedAt: "2026-10-08T08:00:00Z",
            status: "completed",
          },
        ],
      });
      Object.assign(f.orders[0], {
        category: "imaging",
        instructions: "Saved test notes",
      });
      Object.assign(f.orders[1], {
        category: "laboratory",
        instructions: "Requested test notes",
      });
      const external = {
        id: "workspace-external",
        patientId: "p1",
        patientNumber: "2046",
        visitId: "old-visit",
        name: ar ? "تحليل الغدة الدرقية" : "Thyroid function test",
        category: "laboratory",
        testDate: "2026-10-15",
        source: ar ? "تقرير معمل خارجي" : "External laboratory report",
        provider: ar ? "المعمل" : "Laboratory",
        status: "captured",
        recordId: "external-record",
        result: {
          text: ar
            ? "نتيجة الفحص المسجلة من تقرير المعمل.\nتُراجع مع باقي نتائج المريض."
            : "Recorded laboratory report result.\nReview alongside the patient's other results.",
        },
        version: 1,
        recordVersion: 1,
        restricted: false,
        attachmentIds: [],
      };
      await page.route("**/api/v1/staff/external-results**", (route) => {
        const url = new URL(route.request().url());
        return route.fulfill({
          json: {
            data: url.pathname.endsWith("/external-results")
              ? url.searchParams.get("patientId") === "p1"
                ? [external]
                : []
              : external,
          },
        });
      });
      await page.evaluate(() => document.fonts.ready);
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await expect(
        page.locator('.clinical-patient-summary[data-empty="true"]'),
      ).toHaveCount(0, { timeout: 15000 });
      const testsTab = page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true });
      await testsTab.click();
      const panel = page.locator("#clinical-tab-panel");
      await expect(panel).toContainText(external.result.text.split("\n")[0], {
        timeout: 15000,
      });
      await expect(panel).toContainText(
        "Synthetic secretary-entered CBC result",
      );
      const orderedResults = panel.getByRole("region", {
        name: ar ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results",
        exact: true,
      });
      await expect(orderedResults.locator("details")).toHaveCount(1);
      await expect(orderedResults.locator("summary")).toContainText(
        "08/10/2026",
      );
      await orderedResults.locator("summary").click();
      await expect(
        orderedResults.locator('input[type="file"]:visible'),
      ).toHaveCount(1);
      await expect(
        orderedResults.locator(".clinical-test-attachments:visible"),
      ).toHaveCount(1);
      const meta = orderedResults
        .locator(".clinical-ordered-test-meta")
        .first();
      // The test name stands on its own; only the other fields are labelled.
      await expect(meta.locator("dt")).toHaveText(
        ar ? ["الفئة:", "ملاحظات:"] : ["Category:", "Notes:"],
      );
      await expect(meta.locator("dd")).toHaveText([
        "CBC",
        ar ? "أشعة" : "Imaging",
        "Saved test notes",
      ]);
      if (width === 1440) {
        const tops = await meta
          .locator(":scope > div")
          .evaluateAll((fields) =>
            fields.map((element) => element.getBoundingClientRect().top),
          );
        expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
      }
      const pendingResult = orderedResults.locator(".card").filter({
        has: page.getByRole("heading", { name: "CRP", exact: true }),
      });
      const received = pendingResult.getByLabel(ar ? "النتيجة" : "Result", {
        exact: true,
      });
      await received.fill("Entered test result");
      const testAttachments = pendingResult.locator(
        ".clinical-test-attachments",
      );
      await expect(
        testAttachments.locator('input[type="file"]'),
      ).toHaveAttribute("multiple", "");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(received).toHaveValue("Entered test result");
      const externalCard = panel.locator("article").filter({
        has: page.getByRole("heading", { name: external.name, exact: true }),
      });
      await externalCard.locator("summary").click();
      await externalCard
        .getByLabel(ar ? "ملف النتيجة" : "Result Document", { exact: true })
        .setInputFiles({
          name: "test-report.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4 test report"),
        });
      await expect(externalCard).toContainText("test-report.pdf");
      await panel.screenshot({
        path: test.info().outputPath("investigations-populated.png"),
      });
      const savedResult = panel
        .locator(".card")
        .filter({
          has: page.getByRole("heading", { name: "CBC", exact: true }),
        })
        .first();
      const savedText = savedResult.getByLabel(ar ? "النتيجة" : "Result", {
        exact: true,
      });
      await expect(savedText).toBeHidden();
      await savedResult
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      await expect(savedText).toBeVisible();
      await savedText.fill("Unsaved result correction");
      await savedResult
        .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
        .click();
      await expect(savedText).toBeHidden();
      await expect(savedResult).toContainText(
        "Synthetic secretary-entered CBC result",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
      await expect(page.locator(".clinical-patient-summary")).toContainText(
        "Synthetic second complaint",
        { timeout: 15000 },
      );
      await testsTab.click();
      await expect(
        panel.locator(".clinical-investigations [data-empty-state='true']"),
      ).toHaveCount(2);
      await panel.screenshot({
        path: test.info().outputPath("investigations-empty.png"),
      });
      const results = panel.getByRole("region", {
        name: ar ? "نتائج الفحوصات الخارجية" : "External Test Results",
        exact: true,
      });
      await results
        .getByRole("button", {
          name: ar ? "تسجيل نتيجة" : "Capture External Result",
          exact: true,
        })
        .click();
      const name = results.getByLabel(ar ? "اسم الفحص" : "Test Name", {
        exact: true,
      });
      await name.fill(ar ? "فحص خارجي" : "External test");
      await expect(
        results.getByRole("button", {
          name: ar ? "حفظ" : "Save",
          exact: true,
        }),
      ).toBeEnabled();
      await expect(
        results.getByRole("button", {
          name: ar ? "إغلاق النموذج" : "Close form",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        results.locator(".external-result-attachment input[type=file]"),
      ).toBeEnabled();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await results.screenshot({
        path: test.info().outputPath("investigations-capture.png"),
      });
      await results
        .getByRole("button", {
          name: ar ? "إلغاء" : "Cancel",
          exact: true,
        })
        .click();
      await expect(name).toHaveCount(0);
      await expect(
        results.getByRole("button", {
          name: ar ? "تسجيل نتيجة" : "Capture External Result",
          exact: true,
        }),
      ).toBeFocused();
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("doctor investigations count the team's external results separately", async ({
  page,
}) => {
  await fixture(page, { lang: "ar" });
  const teamResults = ["CBC", "X-ray"].map((name, index) => ({
    id: `team-result-${index}`,
    patientId: "p1",
    visitId: "v1",
    name,
    category: "laboratory",
    status: "captured",
    result: { text: "Recorded by the clinic" },
    attachmentIds: [],
  }));
  await page.route("**/api/v1/staff/external-results**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/external-results")
      ? teamResults
      : teamResults.find(({ id }) => path.endsWith(`/${id}`));
    return route.fulfill({ json: { data } });
  });
  await page.route("**/api/v1/staff/visits/v1/booking-test-results", (route) =>
    route.fulfill({
      json: { data: { testResults: [{ name: "Guardian report" }] } },
    }),
  );
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  // The overview badge counts the guardian's reported results with the team's.
  await expect(
    page.locator(".clinical-overview-tests .reception-pill").last(),
  ).toHaveText("3 نتيجة فحص خارجي");
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "الفحوصات", exact: true })
    .click();
  const panel = page.locator("#clinical-tab-panel");
  await expect(
    panel.locator(".team-recorded-results-heading .booking-test-results-count"),
  ).toHaveText("2");
  await expect(
    panel.locator(".booking-test-results h3 .booking-test-results-count"),
  ).toHaveText("1");
});

async function externalCaptureFixture(
  page: Page,
  lang: "ar" | "en",
  attachments = true,
  failFirstUpload = false,
) {
  const f = await fixture(page, {
    lang,
    permissions: [
      "patients.read",
      "clinical.read",
      "clinical.create",
      "results.create",
      "results.capture",
      ...(attachments ? ["attachments.upload"] : []),
    ],
  });
  const results: any[] = [],
    creates: any[] = [],
    uploads: { body: string; key: string }[] = [];
  await page.route("**/api/v1/staff/external-results**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      creates.push(body);
      const result = {
        ...body,
        id: "captured-external",
        status: "captured",
        version: 1,
        recordVersion: 1,
        recordId: "captured-record",
        attachmentIds: [],
        restricted: false,
      };
      results.push(result);
      return route.fulfill({ json: { data: result } });
    }
    return route.fulfill({
      json: {
        data: url.pathname.endsWith("/external-results")
          ? results.filter(
              (result) =>
                result.patientId === url.searchParams.get("patientId"),
            )
          : results.find((result) => url.pathname.endsWith("/" + result.id)),
      },
    });
  });
  await page.route("**/api/v1/staff/attachments", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    uploads.push({
      body: route.request().postDataBuffer()!.toString(),
      key: route.request().headers()["idempotency-key"],
    });
    if (failFirstUpload && uploads.length === 1)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Synthetic document upload failure",
          },
        },
      });
    const id = "captured-document-" + (results[0].attachmentIds.length + 1);
    results[0].attachmentIds.push(id);
    return route.fulfill({
      json: {
        data: { id, patientId: "p1", name: "report.pdf" },
      },
    });
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", {
      name: lang === "ar" ? "الفحوصات" : "Tests",
      exact: true,
    })
    .click();
  const section = page.locator("#clinical-tab-panel").getByRole("region", {
    name: lang === "ar" ? "نتائج الفحوصات الخارجية" : "External Test Results",
    exact: true,
  });
  await section
    .getByRole("button", {
      name: lang === "ar" ? "تسجيل نتيجة" : "Capture External Result",
      exact: true,
    })
    .click();
  return { ...f, section, creates, uploads };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} doctor external result saves multiple selected attachments from the capture form`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await externalCaptureFixture(page, lang);
    const form = f.section.locator(".clinical-external-capture");
    await form
      .getByLabel(ar ? "اسم الفحص" : "Test Name", { exact: true })
      .fill("External document result");
    const attachments = form.getByLabel(ar ? "مرفقات" : "Attachments", {
      exact: true,
    });
    await expect(attachments).toHaveAttribute("multiple", "");
    await attachments.setInputFiles([
      {
        name: "external-report.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 synthetic external report"),
      },
      {
        name: "empty.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.alloc(0),
      },
    ]);
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    expect(f.creates).toHaveLength(0);
    expect(f.uploads).toHaveLength(0);
    await attachments.setInputFiles([
      {
        name: "external-report.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 synthetic external report"),
      },
      {
        name: "external-image.png",
        mimeType: "image/png",
        buffer: Buffer.from("synthetic external image"),
      },
    ]);
    expect(f.creates).toHaveLength(0);
    expect(f.uploads).toHaveLength(0);
    const save = form.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    await expect(
      save
        .locator("..")
        .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await form.screenshot({
      path: test.info().outputPath(`external-capture-${lang}.png`),
    });
    await save.click();
    await expect(form).toHaveCount(0);
    expect(f.creates).toHaveLength(1);
    expect(f.creates[0]).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      name: "External document result",
      result: { text: "" },
    });
    expect(f.uploads).toHaveLength(2);
    for (const upload of f.uploads) {
      expect(upload.body).toContain(
        'name="externalResultId"\r\n\r\ncaptured-external',
      );
      expect(upload.body).toContain('name="patientId"\r\n\r\np1');
    }
    expect(f.uploads[0].body).toContain("synthetic external report");
    expect(f.uploads[1].body).toContain("synthetic external image");
    expect(f.uploads[0].key).not.toBe(f.uploads[1].key);
    await f.section.locator(".external-result-card summary").click();
    await expect(
      f.section.locator(".external-result-attachments li"),
    ).toHaveCount(2);
    await expect(
      f.section.getByRole("button", {
        name: ar ? "معاينة" : "Preview",
        exact: true,
      }),
    ).toHaveCount(2);
    expect(f.runtimeErrors).toEqual([]);
  });

test("doctor external result retries a failed attachment without creating another result", async ({
  page,
}) => {
  const f = await externalCaptureFixture(page, "en", true, true),
    form = f.section.locator(".clinical-external-capture");
  await form
    .getByLabel("Test Name", { exact: true })
    .fill("Retained external result");
  await form.locator('input[type="file"]').setInputFiles({
    name: "retained.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 retained bytes"),
  });
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText(
    "Synthetic document upload failure",
  );
  await expect(form.getByRole("alert")).toHaveCount(0);
  await expect(form.getByRole("status")).toHaveCount(0);
  expect(f.creates).toHaveLength(1);
  await form
    .getByRole("button", { name: "Retry Same Upload", exact: true })
    .click();
  await expect(form).toHaveCount(0);
  expect(f.creates).toHaveLength(1);
  expect(f.uploads).toHaveLength(2);
  expect(f.uploads[0].key).toBe(f.uploads[1].key);
  expect(f.uploads[1].body).toContain("retained bytes");
  expect(f.runtimeErrors).toEqual([]);
});

test("doctor external result resumes remaining attachments without repeating a successful upload", async ({
  page,
}) => {
  const f = await externalCaptureFixture(page, "en");
  const requests: { name: string; key: string }[] = [];
  let failed = false;
  await page.route("**/api/v1/staff/attachments", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const name = request
      .postDataBuffer()!
      .toString()
      .match(/filename="([^"]+)"/)![1];
    requests.push({ name, key: request.headers()["idempotency-key"] });
    if (name === "second.png" && !failed) {
      failed = true;
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "Second attachment failed" },
        },
      });
    }
    return route.fallback();
  });
  const form = f.section.locator(".clinical-external-capture");
  await form
    .getByLabel("Test Name", { exact: true })
    .fill("Multiple document result");
  await form.getByLabel("Attachments", { exact: true }).setInputFiles([
    {
      name: "first.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 first"),
    },
    {
      name: "second.png",
      mimeType: "image/png",
      buffer: Buffer.from("second image"),
    },
    {
      name: "third.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 third"),
    },
  ]);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText(
    "Second attachment failed",
  );
  await expect(form.getByRole("alert")).toHaveCount(0);
  expect(f.creates).toHaveLength(1);
  expect(requests.map((request) => request.name)).toEqual([
    "first.pdf",
    "second.png",
  ]);
  await form
    .getByRole("button", { name: "Retry Same Upload", exact: true })
    .click();
  await expect(form).toHaveCount(0);
  expect(f.creates).toHaveLength(1);
  expect(requests.map((request) => request.name)).toEqual([
    "first.pdf",
    "second.png",
    "second.png",
    "third.pdf",
  ]);
  expect(requests[1].key).toBe(requests[2].key);
  expect(f.uploads).toHaveLength(3);
  expect(f.runtimeErrors).toEqual([]);
});

test("doctor external result upload stays bound to its patient when the selected room patient changes", async ({
  page,
}) => {
  const f = await externalCaptureFixture(page, "en");
  let releaseUpload!: () => void, requestedUpload!: () => void;
  const pending = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    requestedUpload = resolve;
  });
  await page.route("**/api/v1/staff/attachments", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    requestedUpload();
    await pending;
    return route.fallback();
  });
  const form = f.section.locator(".clinical-external-capture");
  await form
    .getByLabel("Test Name", { exact: true })
    .fill("First patient result");
  await form.locator('input[type="file"]').setInputFiles([
    {
      name: "first-patient.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 first patient"),
    },
    {
      name: "first-patient-second-file.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 first patient's queued document"),
    },
  ]);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await requested;
  try {
    const patientRead = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/staff/patients/p2",
    );
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await patientRead;
    await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", { name: "Tests", exact: true })
      .click();
    const capture = f.section.getByRole("button", {
      name: "Capture External Result",
      exact: true,
    });
    if (await capture.isVisible()) await capture.click();
    const nextName = form.getByLabel("Test Name", { exact: true });
    await expect(nextName).toHaveValue("");
    await nextName.fill("Second patient's unsaved result");
    const uploaded = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/staff/attachments" &&
        response.request().method() === "POST",
    );
    releaseUpload();
    await uploaded;
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await expect(nextName).toHaveValue("Second patient's unsaved result");
    expect(f.creates).toHaveLength(1);
    expect(f.uploads).toHaveLength(1);
    expect(f.uploads[0].body).toContain('name="patientId"\r\n\r\np1');
    expect(f.uploads[0].body).not.toContain('name="patientId"\r\n\r\np2');
    expect(f.runtimeErrors).toEqual([]);
  } finally {
    releaseUpload();
  }
});

test("doctor external result can save text without attachment permission and cancel discards unsaved inputs", async ({
  page,
}) => {
  const f = await externalCaptureFixture(page, "en", false);
  const form = f.section.locator(".clinical-external-capture"),
    name = form.getByLabel("Test Name", { exact: true });
  await expect(form.locator('input[type="file"]')).toHaveCount(0);
  await name.fill("Discard this result");
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.creates).toHaveLength(0);
  await f.section
    .getByRole("button", { name: "Capture External Result", exact: true })
    .click();
  await expect(name).toHaveValue("");
  await name.fill("Text-only external result");
  await form.getByLabel("Result", { exact: true }).fill("Saved text");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(f.creates).toHaveLength(1);
  expect(f.creates[0].result.text).toBe("Saved text");
  expect(f.uploads).toHaveLength(0);
});

test("multiple investigation badges save separate categories and shared notes", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    investigations: [
      {
        id: "cbc",
        nameAr: "صورة دم",
        nameEn: "Blood count",
        category: "laboratory",
        enabled: true,
      },
      {
        id: "scan",
        nameAr: "أشعة",
        nameEn: "Scan",
        category: "imaging",
        enabled: true,
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "Tests", exact: true }).click();
  const request = page.locator(".clinical-investigation-request");
  const input = request.getByRole("combobox");
  for (const name of ["Blood count", "Scan"]) {
    await input.fill(name);
    await page.getByRole("option").filter({ hasText: name }).click();
  }
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(2);
  await expect(input).toHaveAccessibleName("Test");
  await expect(input).toHaveValue("");
  const menu = page.getByRole("listbox");
  await expect(menu).toHaveAttribute("aria-multiselectable", "true");
  await expect(
    menu.getByRole("group", { name: "Laboratory", exact: true }),
  ).toContainText("Blood count");
  await expect(
    menu.getByRole("group", { name: "Imaging", exact: true }),
  ).toContainText("Scan");
  await expect(menu.locator(".investigation-picker-heading")).toHaveCount(0);
  await menu.getByRole("option").filter({ hasText: "Scan" }).click();
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(1);
  await menu.getByRole("option").filter({ hasText: "Scan" }).click();
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(2);
  const longName = "Long bilingual فحص عربي ".repeat(12).trim();
  await input.fill(longName);
  await input.press("Enter");
  const longChip = request
    .locator(".investigation-picker-chip")
    .filter({ hasText: longName });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const control = (await request
      .locator(".investigation-picker-control")
      .boundingBox())!;
    await expect
      .poll(async () =>
        Math.abs((await menu.boundingBox())!.width - control.width),
      )
      .toBeLessThanOrEqual(1);
    expect(
      await request
        .locator(".investigation-picker-control")
        .evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await request.locator(".investigation-picker-control").screenshot({
      path: test.info().outputPath(`selected-investigations-${width}.png`),
    });
  }
  await longChip.getByRole("button").click();
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(2);
  await input.fill("Manual test");
  await input.press("Enter");
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(3);
  await request
    .getByLabel("Notes", { exact: true })
    .fill("Shared request notes");
  await request.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(3);
  expect(f.writes.map((write) => write.body)).toEqual([
    expect.objectContaining({
      name: "Blood count",
      category: "laboratory",
      instructions: "Shared request notes",
      patientId: "p1",
      visitId: "v1",
    }),
    expect.objectContaining({
      name: "Scan",
      category: "imaging",
      instructions: "Shared request notes",
    }),
    expect.objectContaining({
      name: "Manual test",
      category: "other",
      instructions: "Shared request notes",
    }),
  ]);
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(0);
  await expect(input).toHaveValue("");
  expect(f.runtimeErrors).toEqual([]);
});

test("a partially failed multiple investigation save retries only the remaining tests", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    investigations: [
      {
        id: "cbc",
        nameEn: "Blood count",
        category: "laboratory",
        enabled: true,
      },
      { id: "scan", nameEn: "Scan", category: "imaging", enabled: true },
    ],
  });
  let fail = true;
  await page.route("**/api/v1/staff/test-orders", (route) => {
    if (
      route.request().method() === "POST" &&
      route.request().postDataJSON().name === "Scan" &&
      fail
    )
      return route.fulfill({
        status: 503,
        json: { error: { code: "unavailable", message: "Scan save failed" } },
      });
    return route.fallback();
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "Tests", exact: true }).click();
  const request = page.locator(".clinical-investigation-request");
  const input = request.getByRole("combobox");
  for (const name of ["Blood count", "Scan"]) {
    await input.fill(name);
    await page.getByRole("option").filter({ hasText: name }).click();
  }
  await input.fill("blood count");
  await request
    .getByLabel("Notes", { exact: true })
    .fill("Retained shared notes");
  await request.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Scan save failed");
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(1);
  await expect(request.locator(".investigation-picker-chip")).toContainText(
    "Scan",
  );
  await expect(input).toHaveValue("");
  await expect(request.getByLabel("Notes", { exact: true })).toHaveValue(
    "Retained shared notes",
  );
  expect(f.writes).toHaveLength(1);
  fail = false;
  await request.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    request.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes.map((write) => write.body.name)).toEqual([
    "Blood count",
    "Scan",
  ]);
  await expect(request.locator(".investigation-picker-chip")).toHaveCount(0);
  expect(f.runtimeErrors).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} investigation picker synchronizes catalog edits and the selected language without changing manual drafts`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const investigations = [
      {
        id: "cbc",
        nameAr: "صورة دم",
        nameEn: "Blood count",
        code: "CBC",
        category: "laboratory",
        enabled: true,
      },
      {
        id: "old",
        nameAr: "فحص قديم",
        nameEn: "Old test",
        code: "OLD",
        category: "laboratory",
        enabled: true,
      },
    ];
    const f = await fixture(page, { lang, investigations });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
      .click();
    const request = page.locator(".clinical-investigation-request");
    const name = request.getByRole("combobox");
    await name.focus();
    const menu = page.getByRole("listbox");
    await expect(menu.getByRole("option").first()).toContainText(
      ar ? "صورة دم" : "Blood count",
    );
    await expect(menu).not.toContainText(ar ? "Blood count" : "صورة دم");
    await menu.getByRole("option").first().click();
    const notes = request.locator('[name="instructions"]');
    await notes.fill("Keep this clinical draft");
    Object.assign(investigations[0], {
      nameAr: "صورة دم محدثة",
      nameEn: "Updated blood count",
      code: "CBC-NEW",
      category: "imaging",
    });
    const refreshed = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
        "/api/v1/staff/clinical-master-data",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await refreshed;
    await expect(request.locator(".investigation-picker-chip")).toContainText(
      ar ? "صورة دم محدثة" : "Updated blood count",
    );
    await page
      .locator(
        ar
          ? '[aria-description="Switch to English"]'
          : '[aria-description="التبديل إلى العربية"]',
      )
      .click();
    await expect(request.locator(".investigation-picker-chip")).toContainText(
      ar ? "Updated blood count" : "صورة دم محدثة",
    );
    await expect(notes).toHaveValue("Keep this clinical draft");
    await request
      .getByRole("button", { name: ar ? "Save" : "حفظ", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body).toMatchObject({
      name: ar ? "Updated blood count" : "صورة دم محدثة",
      category: "imaging",
      instructions: "Keep this clinical draft",
    });
    await expect(name).toHaveValue("");
    investigations[1].enabled = false;
    investigations.push({
      id: "new",
      nameAr: "فحص جديد",
      nameEn: "New test",
      code: "NEW",
      category: "other",
      enabled: true,
    });
    await name.click();
    await expect(menu.getByRole("option")).toHaveCount(2);
    await expect(menu).toContainText(ar ? "New test" : "فحص جديد");
    await expect(menu).not.toContainText(ar ? "Old test" : "فحص قديم");
    await name.fill("Manually entered test");
    await notes.fill("Unsaved manual notes");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page
      .locator(
        ar
          ? '[aria-description="التبديل إلى العربية"]'
          : '[aria-description="Switch to English"]',
      )
      .click();
    await expect(name).toHaveValue("Manually entered test");
    await expect(notes).toHaveValue("Unsaved manual notes");
    expect(f.writes).toHaveLength(1);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} investigation picker searches the clinic catalog without browser suggestions at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 900 });
      const f = await fixture(page, {
        lang,
        investigationCategories: ["وظائف القلب", "اختبارات الحساسية"],
        investigations: [
          {
            id: "cbc",
            nameAr: "صورة دم كاملة",
            nameEn: "Complete blood count",
            code: "CBC-5005",
            category: "وظائف القلب",
            enabled: true,
          },
          {
            id: "crp",
            nameAr: "بروتين سي التفاعلي",
            nameEn: "C-reactive protein",
            code: "CRP",
            category: "laboratory",
            enabled: true,
          },
          {
            id: "disabled",
            nameAr: "فحص متوقف",
            nameEn: "Disabled test",
            code: "OLD",
            enabled: false,
          },
          ...Array.from({ length: 12 }, (_, i) => ({
            id: `test-${i}`,
            nameAr: `فحص إضافي ${i + 1}`,
            nameEn: `Additional test ${i + 1}`,
            code: `LAB-${i + 1}`,
            enabled: true,
          })),
        ],
      });
      await page.evaluate(() => document.fonts.ready);
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await expect(
        page.locator('.clinical-patient-summary[data-empty="true"]'),
      ).toHaveCount(0);
      await page
        .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
        .click();
      const request = page.locator("#clinical-tab-panel .card").filter({
        has: page.getByRole("heading", {
          name: ar ? "طلب فحص جديد" : "Order a New Test",
          exact: true,
        }),
      });
      const name = request.getByRole("combobox", {
        name: ar ? "الفحص" : "Test",
        exact: true,
      });
      await name.scrollIntoViewIfNeeded();
      await expect(name).toHaveAttribute("autocomplete", "off");
      await expect(name).toHaveAttribute(
        "placeholder",
        ar ? "ابحث باسم الفحص" : "Search by test name",
      );
      await expect(request.locator("form")).toHaveAttribute(
        "autocomplete",
        "off",
      );
      await expect(name).not.toHaveAttribute("list");
      await name.focus();
      const menu = page.getByRole("listbox", {
        name: ar ? "الفحوصات المتاحة" : "Available Tests",
        exact: true,
      });
      await expect(menu.getByRole("option")).toHaveCount(14);
      await expect(menu).not.toContainText("Disabled test");
      await expect(
        request.getByLabel(ar ? "الفئة" : "Category", { exact: true }),
      ).toHaveCount(0);
      await expect(
        request.getByLabel(ar ? "الفئة الأخرى" : "Other category", {
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        menu.getByRole("group", { name: "وظائف القلب", exact: true }),
      ).toContainText(ar ? "صورة دم كاملة" : "Complete blood count");
      await expect(menu).not.toContainText("CBC-5005");
      await expect(menu.locator(".investigation-picker-code")).toHaveCount(0);
      await expect(
        menu.getByRole("group", {
          name: ar ? "تحليل" : "Laboratory",
          exact: true,
        }),
      ).toContainText(ar ? "بروتين سي التفاعلي" : "C-reactive protein");
      await expect(
        menu
          .getByRole("group", { name: ar ? "أخرى" : "Other", exact: true })
          .getByRole("option"),
      ).toHaveCount(12);
      await expect(
        menu.locator(".investigation-picker-category-heading"),
      ).toHaveText([
        ar ? "تحليل" : "Laboratory",
        "وظائف القلب",
        ar ? "أخرى" : "Other",
      ]);
      await expect(menu.locator(".investigation-picker-heading")).toHaveCount(
        0,
      );
      await page.screenshot({
        path: test.info().outputPath("investigation-picker.png"),
      });
      const bounds = await menu.evaluate((element) => {
        const r = element.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          viewportWidth: innerWidth,
          viewportHeight: innerHeight,
          scrollHeight: element.scrollHeight,
          height: element.clientHeight,
        };
      });
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth);
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight);
      expect(bounds.scrollHeight).toBeGreaterThan(bounds.height);
      expect(
        Math.abs(
          (await menu.boundingBox())!.width -
            (await request
              .locator(".investigation-picker-control")
              .boundingBox())!.width,
        ),
      ).toBeLessThanOrEqual(1);
      await name.press("ArrowUp");
      await expect(menu.getByRole("option").last()).toHaveAttribute(
        "data-active",
        "true",
      );
      await name.press("ArrowDown");
      await expect(menu.getByRole("option").first()).toHaveAttribute(
        "data-active",
        "true",
      );
      await request
        .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
        .click();
      await expect(menu).toBeHidden();
      await name.fill(ar ? "بروتين" : "C-reactive");
      await expect(menu.getByRole("option")).toHaveCount(1);
      await menu.getByRole("option").click();
      await expect(request.locator(".investigation-picker-chip")).toContainText(
        ar ? "بروتين سي التفاعلي" : "C-reactive protein",
      );
      await expect(name).toHaveValue("");
      await expect(menu).toBeVisible();
      await name.fill("5005");
      await expect(menu.getByRole("option")).toHaveCount(0);
      await name.fill("صورة دم");
      await expect(menu.getByRole("option")).toHaveCount(1);
      await expect(menu).toContainText(
        ar ? "صورة دم كاملة" : "Complete blood count",
      );
      await expect(menu).not.toContainText(
        ar ? "Complete blood count" : "صورة دم كاملة",
      );
      await name.fill("صورة دم");
      await expect(menu.getByRole("option")).toHaveCount(1);
      await name.fill("blood count");
      await expect(menu.getByRole("option")).toHaveCount(1);
      await name.press("ArrowDown");
      await name.press("Enter");
      await expect(request.locator(".investigation-picker-chip")).toHaveText([
        ar ? "بروتين سي التفاعلي" : "C-reactive protein",
        ar ? "صورة دم كاملة" : "Complete blood count",
      ]);
      await expect(name).toHaveValue("");
      await expect(menu).toBeVisible();
      expect(f.writes).toHaveLength(0);
      await request
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect.poll(() => f.writes.length).toBe(2);
      expect(f.writes[0]).toMatchObject({
        path: "/staff/test-orders",
        body: {
          name: ar ? "بروتين سي التفاعلي" : "C-reactive protein",
          category: "laboratory",
        },
      });
      expect(f.writes[1]).toMatchObject({
        path: "/staff/test-orders",
        body: {
          patientId: "p1",
          visitId: "v1",
          name: ar ? "صورة دم كاملة" : "Complete blood count",
          category: "وظائف القلب",
        },
      });
      await expect(name).toHaveValue("");
      await name.fill(ar ? "بروتين" : "C-reactive");
      await menu.getByRole("option").click();
      await expect(request.locator(".investigation-picker-chip")).toContainText(
        ar ? "بروتين سي التفاعلي" : "C-reactive protein",
      );
      await request
        .locator(".investigation-picker-chip")
        .getByRole("button")
        .click();
      await expect(request.locator(".investigation-picker-chip")).toHaveCount(
        0,
      );
      await name.fill("Manually entered test");
      await expect(menu.getByRole("option")).toHaveCount(0);
      await expect(menu).toContainText(
        ar
          ? "يمكنك إدخال اسم الفحص يدويًا"
          : "You can enter the test name manually",
      );
      await name.press("Escape");
      await expect(menu).toBeHidden();
      await name.focus();
      await name.press("ArrowDown");
      await name.press("Tab");
      await expect(menu).toBeHidden();
      await expect(
        request.locator('[name="category"], [name="otherCategory"]'),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await request.screenshot({
        path: test
          .info()
          .outputPath("investigation-request-without-category-fields.png"),
      });
      await request
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect.poll(() => f.writes.length).toBe(3);
      expect(f.writes[2]).toMatchObject({
        path: "/staff/test-orders",
        body: {
          name: "Manually entered test",
          category: "other",
        },
      });
      expect(f.writes[2].body).not.toHaveProperty("otherCategory");
      await expect(name).toHaveValue("");
      expect(f.runtimeErrors).toEqual([]);
    });

test("doctor measurement chart stays visible while scrolling the visits table", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page, {
    lang: "ar",
    fullIntake: true,
    previousVisits: Array.from({ length: 32 }, (_, index) => ({
      id: `comparison-visit-${index}`,
      patientId: "p1",
      version: 1,
      status: "completed",
      arrivedAt: new Date(Date.UTC(2026, 8, index + 1, 8)).toISOString(),
      observations: { weight: { value: 12 + index / 10, unit: "kg" } },
    })),
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "مقارنة القياسات", exact: true })
    .click();

  const panel = page.locator(".measurement-comparison-panel");
  const table = panel.locator(".measurement-comparison-grid");
  const chart = panel.locator(".measurement-comparison-chart-area");
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(33);
  await rows.nth(17).evaluate((row) => row.scrollIntoView({ block: "start" }));

  await expect.poll(async () => (await table.boundingBox())!.y).toBeLessThan(0);
  await expect(chart).toBeInViewport({ ratio: 1 });
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1793])
    test(
      lang +
        " saved measurement comparison preserves the clinical draft at " +
        width +
        "px",
      async ({ page }) => {
        const ar = lang === "ar";
        await page.setViewportSize({ width, height: 1000 });
        const f = await fixture(page, {
          lang,
          fullIntake: true,
          previousVisits: [
            {
              id: "older-comparison-a",
              patientId: "p1",
              version: 3,
              status: "completed",
              arrivedAt: "2026-10-10T08:00:00Z",
              observations: {
                weight: { value: 15, unit: "kg" },
                retiredHistorical: { value: "Original saved text", unit: "" },
              },
            },
            {
              id: "older-comparison-b",
              patientId: "p1",
              version: 2,
              status: "completed",
              arrivedAt: "2026-10-10T08:00:00Z",
              observations: {
                weight: { value: 15000, unit: "g" },
                retiredHistorical: { value: false },
              },
            },
          ],
        });
        const compareName = ar ? "مقارنة القياسات" : "Compare Measurements";
        await expect(
          page.getByRole("button", { name: compareName, exact: true }),
        ).toHaveCount(0);
        await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
        const form = page.locator(".measurement-comparison-form");
        const compare = form.getByRole("button", {
          name: compareName,
          exact: true,
        });
        const edit = form.getByRole("button", {
          name: ar ? "تعديل" : "Edit",
          exact: true,
        });
        await expect(compare).toBeVisible();
        const compareBounds = (await compare.boundingBox())!;
        const editBounds = (await edit.boundingBox())!;
        expect(Math.abs(compareBounds.y - editBounds.y)).toBeLessThan(8);
        expect(
          ar ? compareBounds.x < editBounds.x : compareBounds.x > editBounds.x,
        ).toBe(true);
        await edit.click();
        const save = form.getByRole("button", {
          name: ar ? "حفظ" : "Save",
          exact: true,
        });
        await expect(save).toBeVisible();
        const compareWhileEditing = (await compare.boundingBox())!;
        const saveBounds = (await save.boundingBox())!;
        expect(Math.abs(compareWhileEditing.y - saveBounds.y)).toBeLessThan(8);
        const weight = form.locator('[name="weight"]');
        await weight.fill("20");
        await page
          .getByRole("button", { name: compareName, exact: true })
          .click();
        const panel = page.locator(".measurement-comparison-panel");
        if (width === 390) {
          await expect(panel.locator(".modal-heading h2")).toBeVisible();
          await expect(panel.locator(".modal-subtitle")).toBeVisible();
          await expect(panel).toHaveAccessibleName(
            ar
              ? "مقارنة القياسات والعلامات الحيوية"
              : "Measurement and Vital Sign Comparison",
          );
        } else {
          await expect(panel.locator("h3")).toHaveCount(0);
        }
        await expect(
          panel.locator(".measurement-comparison-content"),
        ).toHaveAttribute("aria-busy", "false");
        const table = (await panel
          .locator(".measurement-comparison-grid")
          .boundingBox())!;
        const chart = (await panel
          .locator(".measurement-comparison-chart-area")
          .boundingBox())!;
        if (width === 390) {
          expect(chart.y).toBeGreaterThanOrEqual(table.y + table.height);
        } else {
          expect(Math.abs(chart.y - table.y)).toBeLessThan(4);
          expect(
            ar
              ? chart.x + chart.width <= table.x
              : table.x + table.width <= chart.x,
          ).toBe(true);
        }
        await expect(panel.locator("tr[data-visit-id]")).toHaveCount(3);
        expect(
          await panel
            .locator(".measurement-comparison-grid")
            .evaluate((grid) => grid.scrollHeight - grid.clientHeight),
        ).toBeLessThanOrEqual(1);
        const closeComparison = () =>
          width === 1793
            ? page
                .getByRole("button", { name: compareName, exact: true })
                .click()
            : panel
                .getByRole("button", {
                  name: ar ? "إغلاق المقارنة" : "Close Comparison",
                  exact: true,
                })
                .click();
        await expect(
          panel
            .locator('tr[data-visit-id="v1"] td')
            .filter({ hasText: ar ? "18 كيلوجرام" : "18 kg" }),
        ).toHaveCount(1);
        await expect(panel.locator("thead")).toContainText("retiredHistorical");
        if (width === 390) {
          await expect
            .poll(() =>
              panel
                .locator(".comparison-chart-plot > svg")
                .evaluate(
                  (element: SVGSVGElement) =>
                    element.getBoundingClientRect().width /
                    element.viewBox.baseVal.width,
                ),
            )
            .toBeGreaterThanOrEqual(0.95);
        }
        expect(f.writes).toHaveLength(0);
        for (const theme of ["light", "dark"]) {
          await page.evaluate((theme) => {
            document.documentElement.dataset.theme = theme;
          }, theme);
          await panel.screenshot({
            path: test
              .info()
              .outputPath(
                "comparison-" + lang + "-" + width + "-" + theme + ".png",
              ),
            animations: "disabled",
          });
          if (width === 1793)
            await page.locator(".clinical-intake-card").screenshot({
              path: test
                .info()
                .outputPath("comparison-layout-" + lang + "-" + theme + ".png"),
              animations: "disabled",
            });
        }
        expect(
          await panel.evaluate(
            (element) => element.scrollWidth - element.clientWidth,
          ),
        ).toBeLessThanOrEqual(1);
        await closeComparison();
        await expect(weight).toHaveValue("20");
        if (lang === "en" && width === 1793) {
          await page
            .getByRole("button", { name: "Compare Measurements", exact: true })
            .click();
          await page
            .getByRole("button", { name: "Medical History", exact: true })
            .click();
          await expect(
            page.locator(".measurement-comparison-panel"),
          ).toHaveCount(0);
          await page
            .getByRole("button", {
              name: "Measurements and Vital Signs",
              exact: true,
            })
            .click();
          await expect(weight).toHaveValue("20");
          await expect(
            page.locator(".measurement-comparison-panel"),
          ).toHaveCount(0);
          await form.getByRole("button", { name: "Edit", exact: true }).click();
        }
        await save.click();
        await expect
          .poll(
            () =>
              f.writes.filter(
                (write) => write.path === "/staff/visits/v1/observations",
              ).length,
          )
          .toBe(1);
        await page
          .getByRole("button", { name: compareName, exact: true })
          .click();
        await expect(
          panel
            .locator('tr[data-visit-id="v1"] td')
            .filter({ hasText: ar ? "20 كيلوجرام" : "20 kg" }),
        ).toHaveCount(1);
        await closeComparison();
        await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
        await expect(page.locator(".measurement-comparison-panel")).toHaveCount(
          0,
        );
        expect(f.runtimeErrors).toEqual([]);
      },
    );

test("failed clinical measurement save keeps comparison at its saved version", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    intakeConflict: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const form = page.locator(".measurement-comparison-form");
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  await form.locator('[name="weight"]').fill("20");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await page
    .getByRole("button", { name: "Compare Measurements", exact: true })
    .click();
  await expect(
    page.locator('tr[data-visit-id="v1"] td').filter({ hasText: "18 kg" }),
  ).toHaveCount(1);
  await expect(form.locator('[name="weight"]')).toHaveValue("20");
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} overview badges count only results recorded in the current visit across all pages`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    const orders: any[] = [
      ...f.orders,
      {
        id: "captured-here",
        visitId: "old-visit",
        resultVisitId: "v1",
        status: "resulted",
        result: { text: "Saved here" },
      },
      { id: "pending-here", visitId: "v1", status: "ordered" },
      {
        id: "second-pending-here",
        visitId: "v1",
        status: "ordered",
        instructions: "Current visit request notes",
      },
      {
        id: "captured-elsewhere",
        visitId: "v1",
        resultVisitId: "other-visit",
        status: "resulted",
      },
      {
        id: "cancelled",
        visitId: "old-visit",
        resultVisitId: "v1",
        status: "cancelled",
      },
      {
        id: "legacy-here",
        visitId: "v1",
        status: "resulted",
        result: { text: "Legacy result" },
      },
      {
        id: "document-here",
        visitId: "old-visit",
        resultVisitId: "v1",
        status: "resulted",
        result: null,
      },
    ].map((row) => ({ patientId: "p1", name: row.id, version: 1, ...row }));
    const external = [
      { id: "unlinked", status: "captured" },
      { id: "old", visitId: "old-visit", status: "captured" },
      {
        id: "external-here",
        visitId: "v1",
        status: "captured",
        result: { text: "External Result" },
      },
      { id: "superseded-here", visitId: "v1", status: "superseded" },
      {
        id: "external-document-here",
        visitId: "v1",
        status: "captured",
        attachmentIds: ["report"],
      },
    ].map((row) => ({
      patientId: "p1",
      name: row.id,
      category: "laboratory",
      result: {},
      recordId: `record-${row.id}`,
      version: 1,
      recordVersion: 1,
      attachmentIds: [],
      ...row,
    }));
    await page.route("**/api/v1/staff/attachments?**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "current-document",
              patientId: "p1",
              testOrderId: "document-here",
              name: "current-visit-report.pdf",
            },
            {
              id: "report",
              patientId: "p1",
              name: "external-visit-report.pdf",
            },
            {
              id: "external-record-file",
              patientId: "p1",
              recordId: "record-external-document-here",
              name: "record-owned-report.pdf",
            },
          ],
        },
      }),
    );
    const offsets = { orders: new Set<number>(), external: new Set<number>() };
    await page.route("**/api/v1/staff/records?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (!query.get("kind")?.split(",").includes("external_test_result"))
        return route.fallback();
      return route.fulfill({
        json: {
          data: [
            ...external
              .filter((row) => row.visitId === query.get("visitId"))
              .map((row) => ({
                id: row.recordId,
                patientId: "p1",
                visitId: row.visitId,
                kind: "external_test_result",
                status: row.status === "superseded" ? "superseded" : "saved",
                body: { ...row, externalResultId: row.id },
              })),
            {
              id: "unmatched-result",
              patientId: "p1",
              visitId: query.get("visitId"),
              kind: "test_result",
              status: "saved",
              body: {
                name: "Unmatched result record",
                testOrderId: "missing-order",
              },
            },
            {
              id: "record-only-external",
              patientId: "p1",
              visitId: query.get("visitId"),
              kind: "external_test_result",
              status: "saved",
              body: {
                name: "Record outside badge",
                result: { text: "Record-only result" },
              },
            },
          ],
        },
      });
    });
    await page.route("**/api/v1/staff/external-results/*", (route) =>
      route.fulfill({
        json: {
          data: external.find((row) =>
            new URL(route.request().url()).pathname.endsWith("/" + row.id),
          ),
        },
      }),
    );
    for (const [path, rows, seen] of [
      ["test-orders", orders, offsets.orders],
      ["external-results", external, offsets.external],
    ] as const)
      await page.route(`**/api/v1/staff/${path}?**`, (route) => {
        const query = new URL(route.request().url()).searchParams;
        const offset = Number(query.get("offset") || 0);
        const data =
          query.get("patientId") === "p1"
            ? rows.filter(
                (row) =>
                  !query.get("visitId") || row.visitId === query.get("visitId"),
              )
            : [];
        seen.add(offset);
        return route.fulfill({
          headers: {
            "X-Has-More": String(offset + 2 < data.length),
            "X-Page-Limit": "2",
          },
          json: { data: data.slice(offset, offset + 2) },
        });
      });
    await page.route(
      "**/api/v1/staff/test-orders/order-missing/result",
      (route) => {
        const body = route.request().postDataJSON();
        const order = orders.find((row) => row.id === "order-missing")!;
        Object.assign(order, {
          status: "resulted",
          result: body.result,
          resultVisitId: body.resultVisitId,
          version: order.version + 1,
        });
        f.writes.push({
          path: "/staff/test-orders/order-missing/result",
          body,
        });
        return route.fulfill({ json: { data: order } });
      },
    );
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const summary = page.locator(".clinical-overview-tests");
    const badges = summary.locator(
      ".clinical-overview-result-counts .reception-pill",
    );
    await expect(badges).toHaveText(
      ar
        ? ["3 نتيجة فحص مطلوب", "2 نتيجة فحص خارجي"]
        : ["3 Ordered Test Results", "2 External Test Results"],
    );
    await expect(summary.locator(".clinical-overview-result-counts")).toHaveCSS(
      "justify-content",
      "safe center",
    );
    await expect(summary.locator(".clinical-overview-result-counts")).toHaveCSS(
      "flex-wrap",
      "nowrap",
    );
    await expect(
      page.locator(".clinical-measurements .clinical-summary-preview"),
    ).toHaveCSS("text-align", "center");
    expect([...offsets.orders]).toContain(6);
    expect([...offsets.external]).toContain(4);
    await expect(summary.locator(".clinical-summary-preview")).toHaveCount(0);
    const view = summary.getByRole("button", {
      name: ar ? "عرض" : "View",
      exact: true,
    });
    await expect(view).toBeVisible();
    await view.click();
    const resultsDialog = page.getByRole("dialog", {
      name: ar ? "الفحوصات" : "Tests",
      exact: true,
    });
    await expect(resultsDialog).toBeVisible();
    await expect(resultsDialog).toHaveClass(/clinical-history-test-dialog/);
    const requested = resultsDialog.getByRole("region", {
      name: ar ? "نتائج الفحوصات المطلوبة" : "Requested Test Results",
      exact: true,
    });
    await expect(
      requested.locator(".clinical-history-test-request"),
    ).toHaveCount(3);
    await expect(requested.locator("h4 bdi")).toHaveText([
      "captured-here",
      "legacy-here",
      "document-here",
    ]);
    await expect(requested).not.toContainText("pending-here");
    await expect(requested).not.toContainText("captured-elsewhere");
    await expect(requested).not.toContainText("Unmatched result record");
    await expect(requested.locator(".visit-result-details")).toHaveCount(3);
    await expect(requested.locator(".visit-result-details[open]")).toHaveCount(
      0,
    );
    await expect(
      requested.getByText("Saved here", { exact: true }),
    ).toBeHidden();
    const requestedHeadings = requested.locator(".visit-result-heading");
    await requestedHeadings.first().focus();
    await page.keyboard.press("Enter");
    await expect(
      requested.getByText("Saved here", { exact: true }),
    ).toBeVisible();
    await requestedHeadings.nth(1).click();
    await expect(
      requested.getByText("Legacy result", { exact: true }),
    ).toBeVisible();
    await requestedHeadings.last().click();
    await expect(
      requested.getByText("current-visit-report.pdf", { exact: true }),
    ).toBeVisible();
    await expect(requested).not.toContainText("external-visit-report.pdf");
    await expect(requested).not.toContainText("record-owned-report.pdf");
    await expect(requested.locator("form,input,textarea,select")).toHaveCount(
      0,
    );
    for (const name of ar
      ? ["تعديل", "حفظ", "حذف"]
      : ["Edit", "Save", "Delete"])
      await expect(
        requested.getByRole("button", { name, exact: true }),
      ).toHaveCount(0);
    await expect(resultsDialog.locator(".external-result-card")).toHaveCount(2);
    const externalSection = resultsDialog.getByRole("region", {
      name: ar ? "نتائج الفحوصات الخارجية" : "External Test Results",
      exact: true,
    });
    await expect(externalSection.locator(".visit-result-name > h4")).toHaveText(
      ["external-here", "external-document-here"],
    );
    await expect(externalSection).not.toContainText("Record outside badge");
    await expect(externalSection).not.toContainText("superseded-here");
    await expect(
      externalSection.getByRole("button", {
        name: ar ? "تحميل بقية السجلات" : "Load Remaining Records",
        exact: true,
      }),
    ).toHaveCount(0);
    await externalSection.locator("summary").last().click();
    await expect(
      externalSection.getByText("external-visit-report.pdf", { exact: true }),
    ).toBeVisible();
    await expect(
      externalSection.getByText("record-owned-report.pdf", { exact: true }),
    ).toBeVisible();
    await expect(
      externalSection.getByText("current-visit-report.pdf", { exact: true }),
    ).toHaveCount(0);
    await resultsDialog
      .locator(".external-result-card summary")
      .first()
      .click();
    await expect(
      resultsDialog.getByText("External Result", { exact: true }),
    ).toBeVisible();
    await expect(
      resultsDialog.getByRole("button", {
        name: ar ? "تعديل" : "Edit",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(resultsDialog).not.toContainText(
      "Synthetic secretary-entered CBC result",
    );
    await expect(
      resultsDialog.locator(
        'form,input,textarea,select,[contenteditable="true"]',
      ),
    ).toHaveCount(0);
    await resultsDialog.screenshot({
      path: test.info().outputPath("current-visit-results.png"),
    });
    await page.keyboard.press("Escape");
    await expect(view).toBeFocused();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(view).toBeVisible();
      expect(
        await summary.evaluate(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ).toBe(true);
      for (const badge of await badges.all())
        expect(
          await badge.evaluate(
            (node) => node.scrollWidth <= node.clientWidth + 1,
          ),
        ).toBe(true);
      await summary.screenshot({
        path: test.info().outputPath(`result-count-badges-${width}.png`),
      });
      if (width === 320) {
        await view.click();
        await expect(resultsDialog).toBeVisible();
        for (const heading of await requested
          .locator(".visit-result-heading")
          .all())
          await heading.click();
        await expect(
          requested.getByText("current-visit-report.pdf", { exact: true }),
        ).toBeVisible();
        expect(
          await resultsDialog.evaluate(
            (node) => node.scrollWidth <= node.clientWidth + 1,
          ),
        ).toBe(true);
        await resultsDialog.screenshot({
          path: test.info().outputPath("current-visit-results-320.png"),
        });
        await page.keyboard.press("Escape");
      }
    }
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
      .click();
    const group = page.locator(
      '#clinical-tab-panel [data-result-visit-id="old-visit"]',
    );
    await group.locator("summary").click();
    const order = group.locator('[data-order-id="order-missing"]');
    const form = order.locator("form");
    await form
      .locator('textarea[name="text"]')
      .fill("New result in the current visit");
    await order
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(badges.first()).toHaveText(
      ar ? "4 نتيجة فحص مطلوب" : "4 Ordered Test Results",
    );
    await expect(badges.last()).toHaveText(
      ar ? "2 نتيجة فحص خارجي" : "2 External Test Results",
    );
    await view.click();
    await expect(resultsDialog).toBeVisible();
    await expect(
      requested.locator(".clinical-history-test-request"),
    ).toHaveCount(4);
    await expect(requested.locator("h4 bdi")).toHaveText([
      "CRP",
      "captured-here",
      "legacy-here",
      "document-here",
    ]);
    await page.keyboard.press("Escape");
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await expect(badges).toHaveText(
      ar
        ? ["0 نتيجة فحص مطلوب", "0 نتيجة فحص خارجي"]
        : ["0 Ordered Test Results", "0 External Test Results"],
    );
    await expect(view).toHaveCount(0);
    await expect(resultsDialog).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body.resultVisitId).toBe("v1");
    expect(f.runtimeErrors).toEqual([]);
  });

test("single recorded tests and vaccines have no all-history button", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    vaccinationSchedule: nextVaccineSchedule,
    previousVisits: [
      {
        id: "old-visit",
        patientId: "p1",
        arrivedAt: "2026-10-10T08:00:00Z",
        status: "completed",
      },
    ],
  });
  f.orders.splice(1);
  await page.route("**/api/v1/staff/records?**", (route) => {
    if (
      !new URL(route.request().url()).searchParams
        .get("kind")
        ?.includes("vaccination")
    )
      return route.fallback();
    return route.fulfill({
      json: {
        data: [
          {
            id: "only",
            patientId: "p1",
            kind: "vaccination_administration",
            status: "saved",
            createdAt: "2026-10-17T09:00:00Z",
            body: { productName: "Only vaccine", targetDate: "2026-10-24" },
          },
        ],
      },
    });
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(
    page.locator(".clinical-overview-vaccines .clinical-summary-preview"),
  ).toHaveText(nextVaccineText(false));
  await expect(
    page.locator(".clinical-overview-tests .reception-pill"),
  ).toHaveText(["0 Ordered Test Results", "0 External Test Results"]);
  for (const section of [
    ".clinical-overview-tests",
    ".clinical-overview-vaccines",
  ])
    await expect(
      page.locator(section).getByRole("button", { name: "All", exact: true }),
    ).toHaveCount(0);
});

test("next vaccine summary scans later pages before skipping a recorded dose", async ({
  page,
}) => {
  await fixture(page, { lang: "en", vaccinationSchedule: nextVaccineSchedule });
  await page.route("**/api/v1/staff/records?**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (!q.get("kind")?.includes("vaccination")) return route.fallback();
    const later = Number(q.get("offset") || 0) > 0;
    return route.fulfill({
      headers: { "X-Has-More": String(!later), "X-Page-Limit": "1" },
      json: {
        data: [
          {
            id: later ? "near" : "far",
            kind: "vaccination_history",
            status: "saved",
            createdAt: later ? "2026-10-17T09:00:00Z" : "2026-10-16T09:00:00Z",
            body: {
              vaccineName: later ? "School booster" : "Older vaccine",
              administeredDate: later ? "2026-01-01" : "2026-10-16",
              ...(later ? { scheduleDoseId: "school" } : {}),
            },
          },
        ],
      },
    });
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(
    page.locator(".clinical-overview-vaccines .clinical-summary-preview"),
  ).toContainText("Teen booster");
  await expect(
    page.locator(".clinical-overview-vaccines .clinical-summary-preview"),
  ).not.toContainText("School booster");
});

for (const permission of ["results.read", "results.create"])
  test(`current visit badges exclude unlinked external results for ${permission} without clinical history access`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang: "en",
      permissions: ["patients.read", "clinical.write", permission],
    });
    f.orders.splice(0);
    const rows = [1, 2].map((n) => ({
      id: `external-${n}`,
      patientId: "p1",
      name: `External test ${n}`,
      status: "captured",
      version: 1,
      result: { text: `Recorded Result ${n}` },
    }));
    await page.route("**/api/v1/staff/external-results**", (route) => {
      const path = new URL(route.request().url()).pathname;
      return route.fulfill({
        json: {
          data: path.endsWith("/external-results")
            ? rows
            : rows.find((row) => path.endsWith("/" + row.id)),
        },
      });
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      page.locator(".clinical-overview-tests .reception-pill"),
    ).toHaveText(["0 Ordered Test Results", "0 External Test Results"]);
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

test("doctor tests tab keeps external and ordered results read only without mutation grants", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    permissions: ["patients.read", "clinical.read"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("navigation", { name: "Patient Care Sections" })
    .getByRole("button", { name: "Tests", exact: true })
    .click();
  const panel = page.locator("#clinical-tab-panel");
  await expect(
    panel.getByRole("region", { name: "External Test Results", exact: true }),
  ).toBeVisible();
  await expect(panel).toContainText("Synthetic secretary-entered CBC result");
  await expect(panel.locator("form")).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Capture External Result", exact: true }),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1100, 1440])
    test(`${lang} next vaccine and current visit result badges retain test access at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const ar = lang === "ar";
      const f = await fixture(page, {
        lang,
        vaccinationSchedule: nextVaccineSchedule,
        previousVisits: [
          {
            id: "old-visit",
            patientId: "p1",
            arrivedAt: "2026-10-10T08:00:00Z",
            status: "completed",
          },
          {
            id: "previous",
            patientId: "p1",
            arrivedAt: "2026-10-16T08:00:00Z",
            status: "completed",
          },
        ],
      });
      const name =
        "Previous visit investigation " +
        "full clinical instruction ".repeat(25);
      f.orders.push({
        id: "previous-only",
        patientId: "p1",
        visitId: "previous",
        name,
        status: "ordered",
        version: 1,
        createdAt: "2026-10-16T08:00:00Z",
        result: null,
      });
      f.orders.push({
        id: "current-only",
        patientId: "p1",
        visitId: "v1",
        name: "Current visit test",
        status: "ordered",
        version: 1,
        createdAt: "2026-10-17T08:00:00Z",
        result: null,
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      const tests = page.locator(".clinical-overview-tests"),
        vaccines = page.locator(".clinical-overview-vaccines");
      await expect(
        tests.getByRole("heading", {
          name: ar ? "الفحوصات" : "Tests",
          exact: true,
        }),
      ).toBeVisible();
      const testBounds = (await tests.boundingBox())!;
      const vaccineBounds = (await vaccines.boundingBox())!;
      const complaintBounds = (await page
        .locator(".clinical-complaint")
        .boundingBox())!;
      const measurementBounds = (await page
        .locator(".clinical-measurements")
        .boundingBox())!;
      expect(testBounds.x).toBeCloseTo(complaintBounds.x);
      expect(testBounds.width).toBeCloseTo(complaintBounds.width);
      expect(vaccineBounds.x).toBeCloseTo(measurementBounds.x);
      expect(vaccineBounds.width).toBeCloseTo(measurementBounds.width);
      expect(testBounds.y === vaccineBounds.y).toBe(
        complaintBounds.y === measurementBounds.y,
      );
      await expect(tests.locator(".reception-pill")).toHaveText(
        ar
          ? ["0 نتيجة فحص مطلوب", "0 نتيجة فحص خارجي"]
          : ["0 Ordered Test Results", "0 External Test Results"],
      );
      await expect(vaccines.locator(".clinical-summary-preview")).toHaveText(
        nextVaccineText(ar),
      );
      for (const section of [vaccines])
        expect(
          await section
            .locator(".clinical-summary-preview")
            .evaluate((node) => getComputedStyle(node).whiteSpace),
        ).toBe("nowrap");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath("followup-summary.png"),
        fullPage: true,
      });
      const vaccineView = vaccines.getByRole("button", {
        name: ar ? "عرض" : "View",
        exact: true,
      });
      await expect(vaccineView).toBeVisible();
      await vaccineView.click();
      await expect(page.getByRole("dialog")).toHaveAccessibleName(
        ar ? "التطعيم القادم للمريض" : "Next Vaccination for This Patient",
      );
      await expect(page.getByRole("dialog")).toContainText(
        ar ? "تطعيم المدرسة" : "School booster",
      );
      await expect(
        page
          .getByRole("dialog")
          .locator(".clinical-summary-vaccination-details > dl"),
      ).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(
        tests.getByRole("button", { name: ar ? "الكل" : "All", exact: true }),
      ).toHaveCount(0);
      await expect(
        vaccines.getByRole("button", {
          name: ar ? "الكل" : "All",
          exact: true,
        }),
      ).toHaveCount(0);
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
        .click();
      await expect(page.locator("#clinical-tab-panel")).toContainText(
        ar ? "طلب فحص جديد" : "Order a New Test",
      );
      const currentOrder = page.locator(
        '#clinical-tab-panel .clinical-investigation-order[data-order-id="current-only"]',
      );
      await expect(currentOrder).toContainText("Current visit test");
      await expect(
        currentOrder.getByText(ar ? "بانتظار النتيجة" : "Awaiting Result", {
          exact: true,
        }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath("clinical-investigations.png"),
        fullPage: true,
      });
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("current visit result badges exclude results recorded in older visits", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    previousVisits: [
      {
        id: "old-visit",
        patientId: "p1",
        arrivedAt: "2026-10-10T08:00:00Z",
        status: "completed",
      },
      {
        id: "previous",
        patientId: "p1",
        arrivedAt: "2026-10-16T08:00:00Z",
        status: "completed",
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const summary = page.locator(".clinical-overview-tests");
  await expect(summary.locator(".reception-pill")).toHaveText([
    "0 Ordered Test Results",
    "0 External Test Results",
  ]);
  await expect(summary.locator(".clinical-summary-preview")).toHaveCount(0);
});

for (const hasExternalText of [true, false])
  test(`doctor tests tab edits secretary external results and previous orders and requests a new test ${hasExternalText ? "with a saved external result" : "without an entered external result"}`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang: "en",
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "clinical.create",
        "visits.finish",
        "results.capture",
        "results.create",
      ],
    });
    let external: any = {
      id: "secretary-external",
      patientId: "p1",
      visitId: "old-visit",
      name: "Secretary external test",
      category: "laboratory",
      status: "captured",
      recordId: "external-record",
      result: { text: hasExternalText ? "Secretary result" : "" },
      version: 4,
      recordVersion: 1,
      attachmentIds: [],
      restricted: false,
    };
    await page.route("**/api/v1/staff/external-results**", async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        f.writes.push({ path: path.replace("/api/v1", ""), body });
        external = {
          ...external,
          id: "doctor-correction",
          sourceId: external.id,
          version: 1,
          result: body.result,
        };
      }
      return route.fulfill({
        json: {
          data: path.endsWith("/external-results") ? [external] : external,
        },
      });
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("navigation", { name: "Patient Care Sections" })
      .getByRole("button", { name: "Tests", exact: true })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    const externalCard = panel
      .locator("article")
      .filter({
        has: page.getByRole("heading", {
          name: "Secretary external test",
          exact: true,
        }),
      })
      .first();
    if (hasExternalText)
      await expect(externalCard).toContainText("Secretary result");
    await externalCard.locator("summary").click();
    await externalCard
      .getByRole("button", {
        name: hasExternalText ? "Correct External Result" : "Enter result",
        exact: true,
      })
      .click();
    await externalCard
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    await externalCard
      .getByLabel("Result", { exact: true })
      .fill("Doctor corrected external result");
    await externalCard
      .getByLabel("Correction Reason", { exact: true })
      .fill("Reviewed source report");
    await externalCard
      .getByRole("button", { name: "Save Correction", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0]).toMatchObject({
      path: "/staff/external-results/secretary-external/correct",
      body: {
        version: 4,
        result: { text: "Doctor corrected external result" },
      },
    });
    await panel
      .locator(
        '[data-result-visit-id="old-visit"] > article > details > summary',
      )
      .click();
    const order = panel
      .locator(".card")
      .filter({ has: page.getByRole("heading", { name: "CRP", exact: true }) })
      .first();
    await order
      .getByLabel("Result", { exact: true })
      .fill("Doctor entered previous order result");
    await order.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1]).toMatchObject({
      path: "/staff/test-orders/order-missing/result",
      body: {
        version: 4,
        result: { text: "Doctor entered previous order result" },
      },
    });
    const request = panel
      .locator(".card")
      .filter({
        has: page.getByRole("heading", {
          name: "Order a New Test",
          exact: true,
        }),
      })
      .first();
    await request.getByLabel("Test", { exact: true }).fill("New doctor test");
    await request.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(3);
    expect(f.writes[2]).toMatchObject({
      path: "/staff/test-orders",
      body: { patientId: "p1", visitId: "v1", name: "New doctor test" },
    });
    expect(f.runtimeErrors).toEqual([]);
  });

test("opening the doctor application selects the first room patient, including after returning", async ({
  page,
}) => {
  const f = await fixture(page);
  await expect(page.locator(".clinical-room-option")).toHaveCount(3);
  await expect(
    page.locator('.clinical-room-option[data-visit-id="v1"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".clinical-complaint")).toContainText(
    "سعال وحرارة منذ يومين",
  );
  await expect(page.locator("#clinical-tab-panel")).toBeVisible();
  await expect(page.locator(".clinical-workflow-tabs button")).toHaveCount(10);
  await expect(page.locator(".clinical-room-duration")).toBeVisible();
  await expect(page.locator("#clinical-tab-panel")).toBeVisible();
  await expect(
    page.locator('.clinical-patient-summary[data-empty="true"]'),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  const draft = page.locator('.clinical-treatment-plan [name="instructions"]');
  await draft.fill("Retain the visit draft after reopening the application");
  await page.locator(".system-header-workspace-home").click();
  await page
    .getByRole("navigation", { name: "تطبيقات الطبيب", exact: true })
    .getByRole("button", { name: "الكشف على المرضى", exact: true })
    .click();
  await expect(
    page.locator('.clinical-room-option[data-visit-id="v1"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#clinical-tab-panel")).toBeVisible();
  await expect(page.locator(".clinical-room-duration")).toBeVisible();
  await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  await expect(draft).toHaveValue(
    "Retain the visit draft after reopening the application",
  );
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await expect(page.locator(".clinical-complaint")).toContainText(
    "Synthetic second complaint",
  );
  await page.locator(".system-header-workspace-home").click();
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/clinical$/);
  await expect(
    page.locator('.clinical-room-option[data-visit-id="v1"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".clinical-room-duration")).toBeVisible();
  expect(f.writes).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} a new arrival after the room empties replaces the exited patient and retains their draft`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    const room = page.locator(".clinical-room-list");
    await expect(room.locator('[data-visit-id="v1"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page
      .getByRole("button", {
        name: lang === "ar" ? "خطة العلاج" : "Treatment Plan",
        exact: true,
      })
      .click();
    const draft = page.locator(
      '.clinical-treatment-plan [name="instructions"]',
    );
    await draft.fill("Preserve the exited patient's unsaved plan");
    f.visits.forEach((visit) => {
      visit.status = "consulted";
      visit.version++;
    });
    await f.arrival();
    await expect(room.locator(".clinical-room-option")).toHaveCount(0);
    f.visits[1].status = "in_room";
    await f.arrival();
    await expect(room.locator('[data-visit-id="v2"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(".clinical-complaint")).toContainText(
      "Synthetic second complaint",
    );
    await expect(draft).toHaveValue("");
    f.visits[0].status = "in_room";
    await f.arrival();
    await expect(room.locator('[data-visit-id="v1"]')).toBeVisible();
    await expect(room.locator('[data-visit-id="v2"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await room.locator('[data-visit-id="v1"]').click();
    await expect(draft).toHaveValue(
      "Preserve the exited patient's unsaved plan",
    );
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} occupied room selects its first patient and live arrivals preserve a manual selection`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang, initialRoom: true });
    const settleRoom = async () => {
      await expect(page.locator(".global-data-loading")).toHaveCount(0);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
    };
    await expect(page.locator(".clinical-room-option")).toHaveCount(3);
    await settleRoom();
    await expect(
      page.locator('.clinical-room-option[data-visit-id="v1"]'),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".clinical-complaint")).toContainText(
      "سعال وحرارة منذ يومين",
    );
    await page.locator('.clinical-room-option[data-visit-id="v2"]').click();
    const dashboard = page.waitForResponse((response) =>
      response.url().includes("/staff/dashboard"),
    );
    await f.arrival();
    await (await dashboard).finished();
    await settleRoom();
    await expect(
      page.locator('.clinical-room-option[data-visit-id="v2"]'),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".clinical-complaint")).toContainText(
      "Synthetic second complaint",
    );
    await page.locator(".system-header-workspace-home").click();
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    f.visits.unshift(f.visits.pop()!);
    const nextArrival = page.waitForResponse((response) =>
      response.url().includes("/staff/dashboard"),
    );
    await f.arrival();
    await (await nextArrival).finished();
    await settleRoom();
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الكشف على المرضى" : "Clinical Workspace",
        exact: true,
      })
      .click();
    await expect(
      page.locator('.clinical-room-option[data-visit-id="v3"]'),
    ).toHaveAttribute("aria-pressed", "true");
    await page.locator('.clinical-room-option[data-visit-id="v2"]').click();
    await expect(
      page.locator('.clinical-room-option[data-visit-id="v2"]'),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".clinical-complaint")).toContainText(
      "Synthetic second complaint",
    );
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} empty clinical room selects the first live arrival at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 950 });
      const options = { lang, empty: true };
      const f = await fixture(page, options);
      const summary = page.locator(".clinical-patient-summary");
      await expect(summary).toBeVisible();
      await expect(summary.locator(".clinical-summary-preview")).toHaveText(
        Array(9).fill(""),
      );
      await expect(summary.getByRole("button")).toHaveCount(0);
      const tabs = page.locator(".clinical-workflow-tabs button");
      await expect(tabs).toHaveCount(10);
      for (const button of await tabs.all()) {
        await button.click();
        await expect(page.locator("#clinical-tab-panel")).toHaveText("");
      }
      expect(f.reads.filter((path) => path.includes("patientId="))).toEqual([]);
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`empty-clinical-${lang}-${width}.png`),
        fullPage: true,
      });
      await expect(tabs.last()).toHaveAttribute("aria-pressed", "true");
      options.empty = false;
      await f.arrival();
      await expect(
        page.locator('.clinical-room-option[data-visit-id="v1"]'),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(summary.locator(".clinical-complaint")).toContainText(
        "سعال وحرارة منذ يومين",
      );
      await expect(
        page.locator('.clinical-patient-summary[data-empty="true"]'),
      ).toHaveCount(0);
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
      await expect(tabs.last()).toHaveAttribute("aria-pressed", "true");
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} selecting a room patient keeps summary rows and pending tab geometry stable at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const f = await fixture(page, {
        lang,
        fullIntake: true,
        longContent: true,
      });
      await expect(
        page.locator('.clinical-room-option[data-visit-id="v1"]'),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.locator('#clinical-tab-panel [name="weight"]'),
      ).toHaveValue("18");
      await page.evaluate(() => document.fonts.ready);
      let releaseSummary!: () => void;
      let releaseIntake!: () => void;
      let summaryGate = Promise.resolve();
      let intakeGate = Promise.resolve();
      const pending: string[] = [];
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.has("patientId")) {
          pending.push(url.pathname);
          await summaryGate;
        } else if (/\/preparation$/.test(url.pathname)) {
          pending.push(url.pathname);
          await intakeGate;
        }
        await route.fallback();
      });
      const summary = page.locator(".clinical-patient-summary");
      const panel = page.locator("#clinical-tab-panel");
      const measureSummary = () =>
        summary.evaluate((element) => ({
          height: element.getBoundingClientRect().height,
          rows: Array.from(
            element.querySelectorAll(
              ":scope > section, :scope > div > section",
            ),
            (card) => card.getBoundingClientRect().height,
          ),
        }));
      const empty = await measureSummary();
      for (const visitId of ["v2", "v1"]) {
        const before = await measureSummary();
        const previousHeight = (await panel.boundingBox())!.height;
        summaryGate = new Promise<void>(
          (resolve) => (releaseSummary = resolve),
        );
        intakeGate = new Promise<void>((resolve) => (releaseIntake = resolve));
        pending.length = 0;
        await page
          .locator(`.clinical-room-option[data-visit-id="${visitId}"]`)
          .click();
        await expect.poll(() => pending.length).toBeGreaterThan(0);
        await expect(panel).toHaveAttribute("aria-busy", "true");
        expect(await measureSummary()).toEqual(before);
        expect((await panel.boundingBox())!.height).toBeGreaterThanOrEqual(
          previousHeight - 1,
        );
        await page.evaluate(() => {
          const top = document
            .querySelector(".clinical-patient-summary")!
            .getBoundingClientRect().top;
          window.scrollTo(0, top + window.scrollY);
        });
        const scrollPosition = await page.evaluate(() => window.scrollY);
        if (visitId === "v2") {
          await expect(panel.locator('[name="weight"]')).toHaveValue("18");
          await expect(summary.locator(".clinical-complaint")).toContainText(
            "سعال وحرارة منذ يومين",
          );
          await expect(page.locator('[data-visit-id="v1"]')).toHaveAttribute(
            "aria-pressed",
            "true",
          );
        }
        releaseSummary();
        await expect
          .poll(() => pending.some((path) => path.endsWith("/preparation")), {
            timeout: 15000,
          })
          .toBe(true);
        await expect(
          page.locator(".clinical-overview .state[aria-busy=true]"),
        ).toHaveCount(0);
        expect(await measureSummary()).toEqual(empty);
        expect(await page.evaluate(() => window.scrollY)).toBe(scrollPosition);
        expect((await panel.boundingBox())!.height).toBeGreaterThanOrEqual(
          previousHeight - 1,
        );
        releaseIntake();
        await expect(panel.locator('[name="weight"]')).toHaveValue("18");
        await expect(panel).toHaveAttribute("aria-busy", "false");
        expect(await measureSummary()).toEqual(empty);
        expect(await page.evaluate(() => window.scrollY)).toBe(scrollPosition);
        expect(await panel.evaluate((element) => element.style.minHeight)).toBe(
          "",
        );
      }
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} patient switches retain every clinical tab's fields until the next patient is ready at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(180000);
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, {
        lang,
        fullIntake: true,
        savedEncounters: true,
        visitTypes: [
          {
            id: "review",
            nameAr: "متابعة",
            nameEn: "Follow-Up",
            enabled: true,
            doctorFollowup: true,
          },
        ],
      });
      f.visits[1].observations.weight.value = 23;
      const cards = page.locator(".clinical-room-option");
      const panel = page.locator("#clinical-tab-panel");
      await cards.first().click();
      await expect(panel.locator('[name="weight"]')).toHaveValue("18", {
        timeout: 15000,
      });
      let gate = Promise.resolve();
      let resume = () => {};
      let heldReads = 0;
      await page.route("**/api/v1/**", async (route) => {
        if (route.request().method() === "GET") {
          heldReads++;
          await gate;
        }
        await route.fallback();
      });
      const tabs = page.locator(".clinical-workflow-tabs button");
      for (let index = 0; index < 10; index++) {
        await tabs.nth(index).click();
        await expect(tabs.nth(index)).toHaveAttribute("aria-pressed", "true");
        await expect(panel).toHaveAttribute("aria-busy", "false");
        const count = await panel.locator(".field").count();
        expect(count).toBeGreaterThan(0);
        const before = heldReads;
        gate = new Promise<void>((resolve) => (resume = resolve));
        try {
          await cards.nth(1).click();
          await expect.poll(() => heldReads).toBeGreaterThan(before);
          await expect(panel).toHaveAttribute("aria-busy", "true");
          await expect(panel.locator(".field")).toHaveCount(count);
          // The outgoing patient remains identified until the replacement data
          // is complete, and their form cannot accept a write during the wait.
          await expect(cards.first()).toHaveAttribute("aria-pressed", "true");
          expect(await panel.evaluate((node) => node.inert)).toBe(true);
          if (index === 0)
            await page.locator(".clinical-tabbed-surface").screenshot({
              path: test.info().outputPath("fields-during-patient-switch.png"),
            });
          await page.evaluate(() => {
            const state = ((window as any).__patientFields = {
              active: true,
              counts: [] as number[],
            });
            const sample = () => {
              if (!state.active) return;
              state.counts.push(
                document.querySelectorAll("#clinical-tab-panel .field").length,
              );
              requestAnimationFrame(sample);
            };
            sample();
          });
        } finally {
          resume();
          gate = Promise.resolve();
        }
        await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "true", {
          timeout: 15000,
        });
        await expect(panel).toHaveAttribute("aria-busy", "false");
        const counts = await page.evaluate(() => {
          const state = (window as any).__patientFields;
          state.active = false;
          return state.counts as number[];
        });
        expect(counts.every((value) => value > 0)).toBe(true);
        if (index === 0)
          await expect(panel.locator('[name="weight"]')).toHaveValue("23");
        await cards.first().click();
        await expect(cards.first()).toHaveAttribute("aria-pressed", "true", {
          timeout: 15000,
        });
        await expect(panel).toHaveAttribute("aria-busy", "false");
        if (index === 0)
          await expect(panel.locator('[name="weight"]')).toHaveValue("18");
      }
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("rapid room selections keep the newest patient and preserve the outgoing patient's draft", async ({
  page,
}) => {
  const f = await fixture(page, { fullIntake: true });
  f.visits[1].observations.weight.value = 23;
  f.visits[2].observations.weight.value = 31;
  const cards = page.locator(".clinical-room-option");
  const panel = page.locator("#clinical-tab-panel");
  await cards.first().click();
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await panel.locator('[name="weight"]').fill("21");
  let resume!: () => void;
  let intercepted = false;
  const gate = new Promise<void>((resolve) => (resume = resolve));
  await page.route(
    "**/api/v1/staff/reception/visits/v2/preparation",
    async (route) => {
      intercepted = true;
      await gate;
      await route.fallback();
    },
  );
  try {
    await cards.nth(1).click();
    await expect.poll(() => intercepted).toBe(true);
    await expect(panel.locator('[name="weight"]')).toHaveValue("21");
    expect(await panel.evaluate((node) => node.inert)).toBe(true);
    await cards.first().click();
    await expect(panel).toHaveAttribute("aria-busy", "false");
    await expect(panel.locator('[name="weight"]')).toBeEditable();
    await expect(panel.locator('[name="weight"]')).toHaveValue("21");
    await cards.nth(1).click();
    await expect(panel).toHaveAttribute("aria-busy", "true");
    await cards.nth(2).click();
    await expect(cards.nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect(panel.locator('[name="weight"]')).toHaveValue("31");
  } finally {
    resume();
  }
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await cards.first().click();
  await expect(panel.locator('[name="weight"]')).toHaveValue("21");
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].path).toBe("/staff/visits/v1/observations");
  expect(f.writes[0].body.observations.weight.value).toBe(21);
  expect(f.runtimeErrors).toEqual([]);
});

test("doctor measurement Edit remains stable while returning to the browser and preserve an active draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await fixture(page, {
    lang: "ar",
    fullIntake: true,
    permissions: [
      "patients.read",
      "clinical.read",
      "clinical.create",
      "clinical.write",
      "visits.intake.read",
      "visits.intake.create",
      "visits.finish",
    ],
  });
  await page.locator('.clinical-room-option[data-visit-id="v1"]').click();
  const form = page.locator(".measurement-comparison-form");
  const edit = form.getByRole("button", { name: "تعديل", exact: true });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(edit).toBeEnabled();
  await edit.click();
  const weight = form.locator('[name="weight"]');
  await weight.fill("19");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(weight).toBeEnabled();
  await expect(weight).toHaveValue("19");
  await expect(weight).toBeFocused();
  await expect(page.locator(".global-data-loading")).toHaveCount(0);
  await expect(weight).toBeEnabled();
  await expect(weight).toHaveValue("19");
  await form.screenshot({
    path: test.info().outputPath("stable-measurement-draft-after-focus.png"),
  });
  expect(f.writes).toEqual([]);
  expect(f.runtimeErrors).toEqual([]);
});

test("failed room selection releases the pending tab height and can return to another patient", async ({
  page,
}) => {
  const f = await fixture(page, { fullIntake: true });
  const panel = page.locator("#clinical-tab-panel");
  await page.locator('.clinical-room-option[data-visit-id="v1"]').click();
  await expect(panel.locator('[name="weight"]')).toHaveValue("18");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    "**/api/v1/staff/reception/visits/v2/preparation",
    async (route) => {
      await gate;
      await route.fulfill({
        status: 503,
        json: { error: { message: "Synthetic intake read failure" } },
      });
    },
  );
  await page.locator('.clinical-room-option[data-visit-id="v2"]').click();
  await expect(panel).toHaveAttribute("aria-busy", "true");
  release();
  await expect(panel.getByRole("alert")).toContainText(
    "Synthetic intake read failure",
  );
  await expect(panel).toHaveAttribute("aria-busy", "false");
  expect(await panel.evaluate((element) => element.style.minHeight)).toBe("");
  await page.locator('.clinical-room-option[data-visit-id="v1"]').click();
  await expect(panel.locator('[name="weight"]')).toHaveValue("18");
  await expect(panel).toHaveAttribute("aria-busy", "false");
  expect(f.writes).toEqual([]);
  expect(f.runtimeErrors).toEqual([]);
});

test("data loading stays visible until concurrent reads settle and clears after errors", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await fixture(page);
  const pending: (() => Promise<void>)[] = [];
  await page.route("**/api/v1/staff/records?**", async (route) => {
    await new Promise<void>((resolve) =>
      pending.push(async () => {
        await route.fulfill({
          status: 500,
          json: { error: { message: "Read failed" } },
        });
        resolve();
      }),
    );
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect.poll(() => pending.length).toBeGreaterThanOrEqual(2);
  const loading = page.locator(".global-data-loading");
  await expect(loading).toBeVisible();
  await expect(
    page
      .locator('[role="status"]:visible')
      .filter({ hasText: /^جار تحميل البيانات\.\.\.$/ }),
  ).toHaveCount(1);
  expect(
    await loading.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return (
        Math.abs((box.left + box.right) / 2 - innerWidth / 2) < 1 &&
        box.left >= 0 &&
        box.right <= innerWidth
      );
    }),
  ).toBe(true);
  await pending.shift()!();
  await expect(loading).toBeVisible();
  for (const release of pending.splice(0)) await release();
  await expect(loading).toBeHidden();
});

test("medical history saves to the chosen visit and does not edit another visit's record", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    noSavedProfile: true,
    previousVisits: [
      {
        id: "v1-other",
        patientId: "p1",
        patientName: "Another visit",
        status: "in_room",
        arrivedAt: "2026-10-17T07:25:00Z",
        version: 1,
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  const form = page.locator(".medical-history-section-history");
  const history = form.locator('[name="birthHistory"]');
  await history.fill("First visit history");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(history).toBeDisabled();
  expect(f.writes[0]).toMatchObject({
    path: "/staff/clinical-profiles",
    body: { patientId: "p1", visitId: "v1" },
  });
  await page.locator('.clinical-room-list [data-visit-id="v1-other"]').click();
  await expect(history).toHaveValue("");
  await expect(history).toBeEditable();
  await expect(
    page
      .getByRole("region", { name: "Data from Previous Visits", exact: true })
      .locator(".clinical-history-strip"),
  ).toHaveCount(1);
  await history.fill("Second visit history");
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(history).toHaveValue("First visit history");
  await expect(history).toBeDisabled();
  await page.locator('.clinical-room-list [data-visit-id="v1-other"]').click();
  await expect(history).toHaveValue("Second visit history");
  await expect(history).toBeEditable();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(history).toBeDisabled();
  expect(f.writes[1]).toMatchObject({
    path: "/staff/clinical-profiles",
    body: { patientId: "p1", visitId: "v1-other" },
  });
  expect(f.writes[1].body.sourceId).toBeUndefined();
  expect(f.writes[1].body.version).toBeUndefined();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(history).toHaveValue("First visit history");
  await expect(history).toBeDisabled();
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  await history.fill("Corrected first visit history");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(history).toBeDisabled();
  expect(f.writes[2]).toMatchObject({
    path: "/staff/records/saved-allergy-draft",
    body: {
      version: 1,
      body: { profile: { birthHistory: "Corrected first visit history" } },
    },
  });
  await page.locator('.clinical-room-list [data-visit-id="v1-other"]').click();
  await expect(history).toHaveValue("Second visit history");
});

test("a details window shows loading while its attachments load and remains usable", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    previousVisits: [
      {
        id: "previous",
        patientId: "p1",
        arrivedAt: "2026-09-10T08:00:00Z",
        status: "completed",
      },
    ],
    summaryRecords: [
      {
        id: "previous-diagnosis",
        patientId: "p1",
        visitId: "previous",
        kind: "diagnosis",
        status: "saved",
        createdAt: "2026-09-10T08:00:00Z",
        body: { description: "Past diagnosis" },
      },
    ],
  });
  let release: (() => Promise<void>) | undefined;
  await page.route("**/api/v1/staff/attachments?**", async (route) => {
    await new Promise<void>((resolve) => {
      release = async () => {
        await route.fulfill({ json: { data: [] } });
        resolve();
      };
    });
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("navigation", { name: "Patient Care Sections", exact: true })
    .getByRole("button", { name: "Diagnosis", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Data from Previous Visits", exact: true })
    .getByRole("button", { name: "View Details", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".dialog-data-loading")).toBeVisible();
  await expect(page.locator(".global-data-loading")).toHaveCount(0);
  await expect(
    page
      .locator('[role="status"]:visible')
      .filter({ hasText: /^Loading data\.\.\.$/ }),
  ).toHaveCount(0);
  await expect(dialog.locator(".dialog-data-loading")).toHaveAttribute(
    "aria-label",
    "Loading data...",
  );
  await expect.poll(() => !!release).toBe(true);
  await release!();
  await expect(dialog.locator(".dialog-data-loading")).toBeHidden();
  await expect(dialog).toContainText("Past diagnosis");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  release = undefined;
  await page
    .getByRole("region", { name: "Data from Previous Visits", exact: true })
    .getByRole("button", { name: "View Details", exact: true })
    .click();
  await expect(dialog.locator(".dialog-data-loading")).toBeVisible();
  await expect.poll(() => !!release).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".global-data-loading")).toBeVisible();
  await release!();
  await expect(page.locator(".global-data-loading")).toBeHidden();
});

test("medical history reviews changed settings without losing incompatible entered answers", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    noSavedProfile: true,
    medicalHistoryFields: [
      {
        id: "birthHistory",
        nameAr: "تاريخ الولادة",
        nameEn: "Birth History",
        type: "textarea",
        enabled: true,
      },
      {
        id: "details",
        nameAr: "تفاصيل",
        nameEn: "Details",
        type: "text",
        enabled: true,
      },
      {
        id: "counter",
        nameAr: "عدد سابق",
        nameEn: "Previous count",
        type: "number",
        enabled: true,
      },
      {
        id: "emptyChoices",
        nameAr: "اختيارات",
        nameEn: "Old choices",
        type: "multiselect",
        enabled: true,
        options: [{ id: "a", nameAr: "أ", nameEn: "A" }],
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  const form = page.locator(".medical-history-section-history");
  await form
    .getByLabel("Birth History", { exact: true })
    .fill("Unsaved birth details");
  await form
    .getByLabel("Details", { exact: true })
    .fill("Unsaved previous detail");
  await form.getByLabel("Previous count", { exact: true }).fill("0");
  await form
    .getByRole("group", { name: "Old choices", exact: true })
    .getByRole("checkbox")
    .check();
  await form
    .getByRole("group", { name: "Old choices", exact: true })
    .getByRole("checkbox")
    .uncheck();
  await page.route("**/api/v1/staff/clinical-master-data", (route) =>
    route.fulfill({
      json: {
        data: {
          version: 1,
          value: {
            medicalHistoryFields: [
              {
                id: "details",
                nameAr: "تفاصيل",
                nameEn: "Details",
                type: "radio",
                enabled: true,
                required: true,
                options: [{ id: "a", nameAr: "أ", nameEn: "A" }],
              },
            ],
          },
        },
      },
    }),
  );
  let rejected = false;
  await page.route("**/api/v1/staff/clinical-profiles", async (route) => {
    if (route.request().method() === "POST" && !rejected) {
      rejected = true;
      await route.fulfill({
        status: 409,
        json: { error: { code: "conflict", message: "Settings changed" } },
      });
    } else await route.fallback();
  });
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await form
    .getByRole("button", { name: "Review Current Fields", exact: true })
    .click();
  const retained = form.locator(".medical-history-archive");
  await expect(retained).toContainText("Unsaved birth details");
  await expect(retained).toContainText("Unsaved previous detail");
  await form.getByRole("radio", { name: "A", exact: true }).check();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByRole("button", { name: "Edit", exact: true }),
  ).toBeEnabled();
  const retainedPayload = f.writes.find(
    (w) => w.path === "/staff/clinical-profiles",
  )?.body.profile.retainedHistoryEntries;
  expect(retainedPayload).toContainEqual(
    expect.objectContaining({
      field: expect.objectContaining({ id: "counter" }),
      value: 0,
    }),
  );
  expect(
    retainedPayload.some((entry: any) => entry.field.id === "emptyChoices"),
  ).toBe(false);
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  await expect(form.locator(".medical-history-archive")).toContainText(
    "Unsaved birth details",
  );
  await expect(form.locator(".medical-history-archive")).toContainText(
    "Unsaved previous detail",
  );
});

test("medical history row removal blocks room finish until saved without a signature notice", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    savedAssessment: "recorded",
    noSavedProfile: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  const card = page.locator(".medical-history-section-allergies");
  await expect(
    card.getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card
    .getByRole("button", { name: "Add New Allergy", exact: true })
    .click();
  await card.getByRole("button", { name: "Remove: 2", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Finish consultation: آدم أحمد", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Finish Consultation", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
  await expect(card).not.toContainText("Draft saved.");
  await page
    .getByRole("button", { name: "Finish consultation: آدم أحمد", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Finish Consultation", exact: true }),
  ).toBeEnabled();
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} configured medical history controls sections and typed answers through save and reload`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const options = [
      { id: "a", nameAr: "اختيار أ", nameEn: "Choice A" },
      { id: "b", nameAr: "اختيار ب", nameEn: "Choice B" },
    ];
    const fields = [
      {
        id: "allergy",
        type: "allergies",
        nameAr: "حساسية الطفل",
        nameEn: "Child allergies",
        enabled: true,
        required: true,
      },
      {
        id: "conditions",
        type: "chronic_conditions",
        nameAr: "الأمراض المزمنة",
        nameEn: "Chronic Conditions",
        enabled: false,
      },
      {
        id: "birthHistory",
        type: "textarea",
        nameAr: "تاريخ الولادة",
        nameEn: "Birth History",
        enabled: true,
      },
      {
        id: "score",
        type: "number",
        nameAr: "عدد مرات سابقة",
        nameEn: "Previous count",
        enabled: true,
        required: true,
      },
      {
        id: "flag",
        type: "checkbox",
        nameAr: "تأكيد اختياري",
        nameEn: "Optional confirmation",
        enabled: true,
      },
      {
        id: "multiple",
        type: "multiselect",
        nameAr: "تفاصيل متعددة",
        nameEn: "Multiple details",
        enabled: true,
        options,
      },
      {
        id: "choice",
        type: "radio",
        nameAr: "التاريخ المسجل",
        nameEn: "Recorded history",
        enabled: true,
        required: true,
        options,
      },
      {
        id: "off",
        type: "text",
        nameAr: "بند معطل",
        nameEn: "Disabled field",
        enabled: false,
      },
    ];
    const f = await fixture(page, {
      lang,
      noSavedProfile: true,
      medicalHistoryFields: fields,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    const form = page.locator(".medical-history-card");
    await expect(
      form.getByRole("heading", {
        name: ar ? "حساسية الطفل" : "Child allergies",
      }),
    ).toBeVisible();
    await expect(
      form.getByRole("heading", {
        name: ar ? "الأمراض المزمنة" : "Chronic Conditions",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      form.getByLabel(ar ? "بند معطل" : "Disabled field", { exact: true }),
    ).toHaveCount(0);
    await form
      .getByLabel(ar ? "المسبب" : "Allergen", { exact: true })
      .fill("Penicillin");
    await form
      .getByLabel(ar ? "التفاعل" : "Reaction", { exact: true })
      .fill("Rash");
    await form.locator('[name="birthHistory"]').fill("Recorded birth details");
    await form
      .getByLabel(ar ? "عدد مرات سابقة" : "Previous count", { exact: true })
      .fill("0");
    const flag = form.getByRole("checkbox", {
      name: ar ? "تأكيد اختياري" : "Optional confirmation",
      exact: true,
    });
    await expect(flag).toHaveCSS("width", "44px");
    await expect(flag).toHaveCSS("height", "26px");
    await flag.check();
    await flag.uncheck();
    await form
      .getByRole("group", {
        name: ar ? "تفاصيل متعددة" : "Multiple details",
        exact: true,
      })
      .getByRole("checkbox", {
        name: ar ? "اختيار أ" : "Choice A",
        exact: true,
      })
      .check();
    await form
      .getByRole("group", {
        name: ar ? "التاريخ المسجل" : "Recorded history",
        exact: false,
      })
      .getByRole("radio", { name: ar ? "اختيار ب" : "Choice B", exact: true })
      .check();
    await form
      .locator(".medical-history-section-allergies")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await form
      .locator(".medical-history-section-history")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      form
        .locator(".medical-history-section-history")
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    expect(
      f.writes.at(-1)?.body.body?.profile || f.writes.at(-1)?.body.profile,
    ).toMatchObject({
      allergies: [{ name: "Penicillin", reaction: "Rash" }],
      historyAnswers: {
        birthHistory: "Recorded birth details",
        score: 0,
        flag: false,
        multiple: ["a"],
        choice: "b",
      },
    });
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    await expect(
      form.getByLabel(ar ? "عدد مرات سابقة" : "Previous count", {
        exact: true,
      }),
    ).toHaveValue("0");
    await expect(
      form.getByLabel(ar ? "عدد مرات سابقة" : "Previous count", {
        exact: true,
      }),
    ).toBeDisabled();
    await expect(form.locator('[name="birthHistory"]')).toHaveValue(
      "Recorded birth details",
    );
    await expect(
      page.locator(".medical-history-card").getByRole("button", {
        name: ar ? "توقيع السجل" : "Sign record",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(f.runtimeErrors).toEqual([]);
  });

test("medical history resumed draft has no signature notice for a writer", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    savedAssessment: "recorded",
    noSavedProfile: true,
    permissions: ["patients.read", "clinical.read", "clinical.write"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  await expect(page.locator(".medical-history-card")).not.toContainText(
    "Draft saved.",
  );
  await expect(
    page
      .locator(".medical-history-card")
      .getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
});

test("finish checks the card patient's draft even when another patient is selected", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await page
    .getByRole("button", { name: "Treatment Plan", exact: true })
    .click();
  await page
    .locator(".clinical-treatment-plan textarea")
    .fill("Unsaved second patient's plan");
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", {
      name: "Finish Consultation: " + f.patients[1].name,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("unsaved work");
  await expect(
    dialog.getByRole("button", { name: "Finish Consultation", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Finish Consultation: " + f.patients[0].name,
      exact: true,
    })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Finish Consultation", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.writes).toHaveLength(0);
});

test("finish requires reviewing a changed visit and keeps the occupant after a failed command", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const finish = page.getByRole("button", {
    name: "Finish Consultation: " + f.patients[0].name,
    exact: true,
  });
  await finish.click();
  const dialog = page.getByRole("dialog");
  f.visits[0].version = 2;
  await f.arrival();
  await expect(dialog.getByRole("alert")).toContainText("This visit changed");
  await expect(
    dialog.getByRole("button", { name: "Finish Consultation", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.route("**/api/v1/staff/visits/v1/finish", (route) =>
    route.fulfill({
      status: 409,
      json: {
        error: {
          code: "clinical_incomplete",
          message: "Complete the saved examination before signing",
        },
      },
    }),
  );
  await finish.click();
  await dialog
    .getByRole("button", { name: "Finish Consultation", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Complete the saved examination",
  );
  await expect(
    page.locator('.clinical-room-list [data-visit-id="v1"]'),
  ).toBeVisible();
});

test("a formatted ready plan keeps its lines and table through edit, cancel and save", async ({
  page,
}) => {
  const document = JSON.stringify({
    blocks: [
      {
        type: "paragraph",
        align: "center",
        rtl: true,
        runs: [{ text: "عنوان" }],
      },
      { type: "rule" },
      {
        type: "table",
        borders: true,
        widths: [1, 1],
        rows: [
          [
            {
              blocks: [
                { type: "paragraph", align: "left", runs: [{ text: "A" }] },
              ],
            },
            { blocks: [{ type: "paragraph", align: "left", runs: [] }] },
          ],
        ],
      },
      { type: "paragraph", align: "left", runs: [{ text: "End" }] },
    ],
  });
  const f = await fixture(page, {
    lang: "en",
    permissions: [
      "patients.read",
      "clinical.read",
      "clinical.write",
      "clinical.create",
      "visits.finish",
    ],
    summaryRecords: [
      {
        id: "editable-plan",
        patientId: "p1",
        visitId: "v1",
        kind: "treatment_plan",
        status: "saved",
        version: 3,
        createdAt: "2026-10-17T07:30:00Z",
        body: JSON.stringify({ instructions: "Typed" }),
      },
    ],
  });
  await page.route("**/api/v1/staff/clinical-master-data", (route) =>
    route.fulfill({
      json: {
        data: {
          value: {
            treatmentPlans: [
              {
                id: "ready",
                nameAr: "خطة",
                nameEn: "Formatted",
                instructions: "عنوان\nA\t\nEnd",
                document,
              },
            ],
          },
        },
      },
    }),
  );
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Treatment Plan", exact: true })
    .click();
  const plan = page.locator(".clinical-treatment-plan"),
    editor = plan.locator(".plan-document-editor"),
    ready = plan.getByRole("combobox", { name: "Ready Treatment Plan" }),
    button = (name: string) => plan.getByRole("button", { name, exact: true });
  await button("Edit").click();
  await ready.selectOption("ready");
  await expect(editor.locator("hr")).toHaveCount(1);
  await button("Cancel").click();
  await expect(editor).toHaveCount(0);
  await expect(plan.getByRole("textbox")).toHaveValue("Typed");
  await button("Edit").click();
  await ready.selectOption("ready");
  await expect(editor.locator("td")).toHaveCount(2);
  await editor.getByText("End", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" of plan");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Next");
  await button("Save").click();
  await expect(button("Edit")).toBeEnabled();
  await expect(editor).toHaveAttribute("contenteditable", "false");
  const body = f.writes.at(-1)!.body.body;
  expect(body.instructions.replace(/\s+/g, " ")).toBe(
    "Typed عنوان A End of plan Next",
  );
  expect(
    JSON.parse(body.document).blocks.map((block: any) => [
      block.type,
      block.align,
    ]),
  ).toEqual([
    ["paragraph", "left"],
    ["paragraph", "right"],
    ["paragraph", "center"],
    ["rule", undefined],
    ["table", undefined],
    ["paragraph", "left"],
    ["paragraph", "left"],
  ]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} a new treatment plan can select its print template before saving`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await fixture(page, {
      lang,
      combinedWorkspace: true,
      initialRoom: true,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.create",
        "clinical.write",
        "records.print",
      ],
    });
    await page.route("**/api/v1/staff/clinical-master-data", (route) =>
      route.fulfill({
        json: {
          data: {
            value: {
              treatmentPlans: [
                {
                  id: "ready",
                  nameAr: "خطة متابعة",
                  nameEn: "Follow-up",
                  instructions: "Ready plan instructions",
                },
              ],
            },
          },
        },
      }),
    );
    const planTemplate = {
      id: "plan-template",
      name: "Clinic Plan",
      status: "published",
      revision: 2,
      body: { purpose: "treatment_plan" },
    };
    await page.route("**/api/v1/staff/print-templates", (route) =>
      route.fulfill({
        json: {
          data: ar
            ? [planTemplate]
            : [
                planTemplate,
                { ...planTemplate, id: "alternate", name: "Alternate" },
              ],
        },
      }),
    );
    await page.route("**/api/v1/staff/records/*/print", (route) =>
      route.fulfill({ json: { data: { id: "plan-print" } } }),
    );
    await page.route("**/api/v1/staff/print-artifacts/plan-print", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<script>window.print = () => {};</script>",
      }),
    );
    await expect(
      page.getByRole("tab", { name: ar ? "الكشف" : "Examination" }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      page.locator('.clinical-room-option[aria-pressed="true"]'),
    ).toHaveCount(1);
    const planTab = page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", {
        name: ar ? "خطة العلاج" : "Treatment Plan",
        exact: true,
      });
    await planTab.press("Enter");
    await expect(planTab).toHaveAttribute("aria-pressed", "true");

    const plan = page.locator(".clinical-treatment-plan");
    const ready = plan.getByRole("combobox", {
      name: ar ? "خطة علاج جاهزة" : "Ready Treatment Plan",
    });
    const template = plan.getByRole("combobox", {
      name: ar ? "قالب خطة العلاج" : "Treatment Plan Template",
    });
    await expect(plan.getByRole("combobox")).toHaveCount(2);
    await expect(template).toBeEnabled();
    await expect(template.locator("option").first()).toHaveText(
      ar ? "Clinic Plan · الإصدار 2" : "Clinic Plan · Version 2",
    );
    expect((await template.boundingBox())!.y).toBe(
      (await ready.boundingBox())!.y,
    );
    const selection = ar ? "plan-template" : "alternate";
    if (!ar) await template.selectOption(selection);
    await ready.selectOption("ready");
    await expect(plan.getByRole("textbox")).toHaveValue(
      "Ready plan instructions",
    );
    await plan
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();

    const print = plan.getByRole("button", {
      name: ar ? "طباعة خطة العلاج" : "Print Treatment Plan",
    });
    await expect(print).toBeEnabled();
    const printRequest = page.waitForRequest(
      (request) =>
        request.method() === "POST" && request.url().endsWith("/print"),
    );
    await print.click();
    expect((await printRequest).postDataJSON()).toMatchObject({
      templateId: selection,
    });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} treatment plan saved edits save again and survive reload`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "clinical.create",
        "records.print",
        "visits.finish",
      ],
      summaryRecords: [
        {
          id: "editable-plan",
          patientId: "p1",
          visitId: "v1",
          kind: "treatment_plan",
          status: "saved",
          version: 3,
          createdAt: "2026-10-17T07:30:00Z",
          body: JSON.stringify({
            instructions: "Original treatment plan",
            additionalDetail: "Preserve existing detail",
          }),
        },
      ],
    });
    let rejectFirstSave = true;
    await page.route("**/api/v1/staff/clinical-master-data", (route) =>
      route.fulfill({
        json: {
          data: {
            value: {
              treatmentPlans: [
                {
                  id: "ready-plan",
                  nameAr: "خطة المتابعة",
                  nameEn: "Follow-up Plan",
                  instructions: "Ready plan instructions",
                },
              ],
            },
          },
        },
      }),
    );
    await page.route("**/api/v1/staff/print-templates", (route) =>
      route.fulfill({
        json: {
          data: [
            { id: "plan-template", name: "Plan", status: "published" },
            {
              id: "alternate-template",
              name: "Alternate",
              status: "published",
              revision: 3,
              version: 7,
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/staff/records/editable-plan/print", (route) =>
      route.fulfill({ json: { data: { id: "plan-print" } } }),
    );
    await page.route("**/api/v1/staff/print-artifacts/plan-print", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<body><script>window.print = () => { document.body.dataset.printed = 'true'; };</script></body>",
      }),
    );
    await page.route("**/api/v1/staff/records/editable-plan", async (route) => {
      if (route.request().method() === "PUT" && rejectFirstSave) {
        rejectFirstSave = false;
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: "invalid_input",
              message: "Review the required data and try again",
            },
          },
        });
      }
      return route.fallback();
    });
    const selectPlan = async () => {
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", {
          name: ar ? "خطة العلاج" : "Treatment Plan",
          exact: true,
        })
        .click();
    };
    await selectPlan();
    const plan = page.locator(".clinical-treatment-plan");
    const text = plan.getByRole("textbox");
    const actions = plan.locator(".form-actions");
    const edit = actions.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    const print = actions.getByRole("button", {
      name: ar ? "طباعة خطة العلاج" : "Print Treatment Plan",
    });
    const readyPlan = plan.getByRole("combobox", {
      name: ar ? "خطة علاج جاهزة" : "Ready Treatment Plan",
    });
    const template = plan.getByRole("combobox", {
      name: ar ? "قالب خطة العلاج" : "Treatment Plan Template",
    });
    await expect(readyPlan).toBeDisabled();
    await expect(template).toBeEnabled();
    await expect(template.locator("option")).toHaveText(
      ar
        ? ["Plan · الإصدار 1", "Alternate · الإصدار 3"]
        : ["Plan · Version 1", "Alternate · Version 3"],
    );
    const desktop = page.viewportSize()!;
    expect((await template.boundingBox())!.y).toBe(
      (await readyPlan.boundingBox())!.y,
    );
    await page.setViewportSize({ width: 390, height: desktop.height });
    expect((await template.boundingBox())!.y).toBeGreaterThan(
      (await readyPlan.boundingBox())!.y,
    );
    await page.setViewportSize(desktop);
    await template.selectOption("alternate-template");
    await expect(edit).toBeEnabled();
    await expect(print).toBeEnabled();
    const printRequest = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        request.url().endsWith("/staff/records/editable-plan/print"),
    );
    await print.click();
    expect((await printRequest).postDataJSON()).toMatchObject({
      templateId: "alternate-template",
    });
    await expect(plan.frameLocator("iframe").locator("body")).toHaveAttribute(
      "data-printed",
      "true",
    );
    await expect(
      plan.getByRole("link", {
        name: ar ? "فتح ملف الطباعة" : "Open Print Output",
      }),
    ).toHaveCount(0);
    for (const [index, instructions] of [
      "First corrected treatment plan",
      "Second corrected treatment plan",
    ].entries()) {
      await edit.click();
      await expect(readyPlan).toBeEnabled();
      if (index === 0) {
        await readyPlan.selectOption("ready-plan");
        await expect(text).toHaveValue(/Ready plan instructions/);
      }
      await text.fill(instructions);
      await plan
        .getByRole("button", {
          name: ar ? "حفظ" : "Save",
          exact: true,
        })
        .click();
      if (index === 0) {
        await expect(
          plan.getByText("Review the required data and try again", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(text).toHaveValue(instructions);
        await expect(text).toBeEnabled();
        await plan
          .getByRole("button", {
            name: ar ? "حفظ" : "Save",
            exact: true,
          })
          .click();
      }
      await expect(edit).toBeEnabled();
      await expect(text).toBeDisabled();
      await expect(text).toHaveValue(instructions);
      const request = f.writes.at(-1)!;
      expect(request.path).toBe(
        index === 0
          ? "/staff/records/editable-plan"
          : "/staff/records/editable-plan-revision",
      );
      expect(request.body).toMatchObject({
        version: index === 0 ? 3 : 1,
        reason: ar ? "تحديث خطة العلاج" : "Update treatment plan",
        body: { instructions, additionalDetail: "Preserve existing detail" },
      });
      await page.reload();
      await selectPlan();
      await expect(text).toHaveValue(instructions);
      await expect(text).toBeDisabled();
    }
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} treatment plan replaces old doctor tabs and finish consultation acts on the chosen room card`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs");
    await expect(
      tabs.getByRole("button", {
        name: ar ? "السجلات الطبية" : "Medical Records",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      tabs.getByRole("button", {
        name: ar ? "التوثيق السريري" : "Clinical documentation",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      tabs.getByRole("button", {
        name: ar ? "مراجعة وإنهاء الزيارة" : "Review & finalize visit",
        exact: true,
      }),
    ).toHaveCount(0);
    await tabs
      .getByRole("button", {
        name: ar ? "خطة العلاج" : "Treatment Plan",
        exact: true,
      })
      .click();
    const plan = page.locator(".clinical-treatment-plan");
    await plan.getByRole("textbox").fill("Physician entered treatment plan");
    await plan
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      plan.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await expect(page.locator(".clinical-plan-summary")).toContainText(
      "Physician entered treatment plan",
    );
    expect(
      f.writes.find((w) => w.body.kind === "treatment_plan")?.body,
    ).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: { instructions: "Physician entered treatment plan" },
    });
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await tabs
      .getByRole("button", {
        name: ar ? "خطة العلاج" : "Treatment Plan",
        exact: true,
      })
      .click();
    await expect(plan.getByRole("textbox")).toHaveValue(
      "Physician entered treatment plan",
    );
    await expect(plan.getByRole("textbox")).toBeDisabled();
    const finish = page.getByRole("button", {
      name:
        (ar ? "إنهاء الكشف: " : "Finish Consultation: ") + f.patients[1].name,
      exact: true,
    });
    await finish.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(f.patients[1].name);
    await dialog
      .getByRole("button", {
        name: ar ? "إنهاء الكشف" : "Finish Consultation",
        exact: true,
      })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(f.writes.find((w) => w.path.endsWith("/finish"))).toMatchObject({
      path: "/staff/visits/v2/finish",
      body: { version: 1 },
    });
    await expect(
      page.locator('.clinical-room-list [data-visit-id="v1"]'),
    ).toBeVisible();
  });

test("doctor examination tabs omit the previous visits and examination save dividers", async ({
  page,
}) => {
  await fixture(page, {
    lang: "ar",
    examinationFields: [
      { id: "finding", type: "text", nameAr: "نتيجة الفحص", enabled: true },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator("#clinical-tab-panel");
  const navigation = page.getByRole("navigation", {
    name: "أقسام رعاية المريض",
  });
  const history = panel.getByRole("region", {
    name: "بيانات الزيارات السابقة",
  });
  const examinationTab = "الفحص الطبى";
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const name of [
      "القياسات والعلامات الحيوية",
      "التاريخ المرضى",
      examinationTab,
      "التشخيص",
      "خطة العلاج",
      "الروشتة",
      "متابعة",
      "الفحوصات",
    ]) {
      const tab = navigation.getByRole("button", { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-pressed", "true");
      await expect(panel).toHaveAttribute("aria-busy", "false");
      await expect(history.locator("..")).toHaveCSS("border-top-width", "0px");
      if (name === examinationTab) {
        const actions = panel.locator(
          ".medical-examination-card .record-action-row",
        );
        await expect(
          actions.getByRole("button", { name: "حفظ", exact: true }),
        ).toBeVisible();
        await expect(actions).toHaveCSS("border-top-width", "0px");
      }
    }
  }
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} configured examination renders typed fields and preserves typed visit answers`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const definitions = [
      ["text", "نص قصير", "Short text"],
      ["textarea", "نص طويل", "Long Text"],
      ["number", "درجة الفحص", "Examination score"],
      ["select", "القائمة", "Selection"],
      ["radio", "تقييم الفحص", "Assessment"],
      ["multiselect", "اختيارات الفحص", "Examination choices"],
      ["checkbox", "تم فحص البند", "Item reviewed"],
      ["date", "تاريخ الفحص", "Examination date"],
      ["time", "وقت الفحص", "Examination Time"],
      ["datetime-local", "تاريخ ووقت", "Date and Time"],
      ["email", "البريد", "Email"],
      ["tel", "الهاتف", "Telephone"],
      ["url", "الرابط", "URL"],
    ].map(([type, nameAr, nameEn]) => ({
      id: type,
      type,
      nameAr,
      nameEn,
      enabled: true,
      required: type === "textarea",
      options: [
        { id: "a", nameAr: "اختيار أ", nameEn: "Choice A" },
        { id: "b", nameAr: "اختيار ب", nameEn: "Choice B" },
      ],
    }));
    const f = await fixture(page, {
      lang,
      examinationFields: [
        ...definitions,
        {
          id: "additional-finding",
          nameAr: "نتيجة إضافية",
          nameEn: "Additional finding",
          type: "text",
          required: true,
          enabled: true,
          showWhen: { fieldId: "radio", values: ["a"] },
        },
        {
          id: "hidden",
          nameAr: "بند معطل",
          nameEn: "Disabled field",
          type: "text",
          enabled: false,
        },
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical Examination",
        exact: true,
      })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    await expect(panel).toHaveAttribute("aria-busy", "false");
    await expect(
      panel.getByRole("heading", {
        name: ar ? "فحص الزيارة الحالية" : "Current Visit Examination",
      }),
    ).toHaveCount(0);
    await expect(panel.locator(".medical-examination-progress")).toHaveCount(0);
    const grid = panel.locator(
      ".configured-examination-form .examination-fields-grid",
    );
    for (const [width, columns] of [
      [1440, 3],
      [800, 2],
      [390, 1],
    ]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() =>
          grid.evaluate((element) => {
            const tracks =
              getComputedStyle(element).gridTemplateColumns.split(" ");
            // No item — long text, choice group or checkbox — is wider than
            // one column, i.e. a third of the row on wide screens.
            const fields = [...element.children];
            return {
              columns: tracks.length,
              oneColumn:
                fields.length > 0 &&
                fields.every(
                  (field) =>
                    Math.abs(
                      field.getBoundingClientRect().width -
                        parseFloat(tracks[0]),
                    ) <= 1,
                ),
            };
          }),
        )
        .toEqual({ columns, oneColumn: true });
    }
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    await expect(
      panel.getByRole("button", {
        name: ar ? "إضافة بند" : "Add Item",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      panel.getByLabel(ar ? "بند معطل" : "Disabled field"),
    ).toHaveCount(0);
    const values: Record<string, string> = {
      text: "Manual short finding",
      textarea: "Manual detailed finding",
      number: "0",
      date: "2026-10-18",
      time: "09:30",
      "datetime-local": "2026-10-18T09:30",
      email: "test@example.test",
      tel: "01000000001",
      url: "https://example.test/examination",
    };
    for (const field of definitions)
      if (values[field.type] !== undefined)
        await panel
          .getByLabel(ar ? field.nameAr : field.nameEn, { exact: true })
          .fill(values[field.type]);
    await panel
      .getByLabel(ar ? "القائمة" : "Selection", { exact: true })
      .selectOption("a");
    const assessment = panel.getByRole("group", {
      name: ar ? "تقييم الفحص" : "Assessment",
      exact: true,
    });
    const additional = panel.getByLabel(
      ar ? "نتيجة إضافية" : "Additional finding",
    );
    await expect(additional).toHaveCount(0);
    await assessment
      .getByRole("radio", { name: ar ? "اختيار أ" : "Choice A" })
      .check();
    await additional.fill("Conditional finding");
    await assessment
      .getByRole("radio", { name: ar ? "اختيار ب" : "Choice B" })
      .check();
    await expect(additional).toHaveCount(0);
    expect(
      await panel
        .getByRole("group", {
          name: ar ? "تقييم الفحص" : "Assessment",
          exact: true,
        })
        .getByRole("radio")
        .first()
        .evaluate((el) => el.getBoundingClientRect().width),
    ).toBeLessThanOrEqual(24);
    const multiple = panel.getByRole("group", {
      name: ar ? "اختيارات الفحص" : "Examination choices",
      exact: true,
    });
    await multiple
      .getByRole("checkbox", {
        name: ar ? "اختيار أ" : "Choice A",
        exact: true,
      })
      .check();
    await multiple
      .getByRole("checkbox", {
        name: ar ? "اختيار ب" : "Choice B",
        exact: true,
      })
      .check();
    await panel
      .getByRole("checkbox", {
        name: ar ? "تم فحص البند" : "Item reviewed",
        exact: true,
      })
      .check();
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long Text", { exact: true }),
    ).toHaveValue("");
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long Text", { exact: true }),
    ).toHaveValue(values.textarea);
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    const savedExamination = f.writes.find(
      (w) => w.body.kind === "medical_examination",
    )?.body;
    expect(savedExamination).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: {
        answers: {
          ...values,
          number: 0,
          select: "a",
          radio: "b",
          multiselect: ["a", "b"],
          checkbox: true,
        },
      },
    });
    expect(savedExamination.body.answers).not.toHaveProperty(
      "additional-finding",
    );
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long Text", { exact: true }),
    ).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".clinical-tabbed-surface").screenshot({
      path: test
        .info()
        .outputPath(`configured-examination-${ar ? 390 : 1440}.png`),
    });
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await panel
      .getByLabel(ar ? "نص طويل" : "Long Text", { exact: true })
      .fill("Corrected physician finding");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical Examination",
        exact: true,
      })
      .click();
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long Text", { exact: true }),
    ).toHaveValue("Corrected physician finding");
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} diagnosis create and update keep page and field positions stable while saving at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const ar = lang === "ar";
      const f = await fixture(page, { lang, longContent: true });
      let pendingCatalogs = 0;
      await page.route(
        "**/api/v1/staff/clinical-master-data**",
        async (route) => {
          if (!f.writes.length) return route.fallback();
          pendingCatalogs++;
          try {
            await new Promise((resolve) => setTimeout(resolve, 550));
            await route.fallback();
          } finally {
            pendingCatalogs--;
          }
        },
      );
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", {
          name: ar ? "التشخيص" : "Diagnosis",
          exact: true,
        })
        .click();
      const editor = page.locator("#clinical-tab-panel .encounter-card");
      const description = editor.getByLabel(
        ar ? "الوصف التفصيلي" : "Detailed Description",
        { exact: true },
      );
      await editor
        .getByLabel(ar ? "التشخيص" : "Configured Diagnosis", {
          exact: true,
        })
        .selectOption("d1");
      await page.evaluate(() => document.fonts.ready);
      for (const stage of ["create", "update"] as const) {
        if (stage === "update")
          await editor
            .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
            .click();
        const text = Array.from(
          { length: 8 },
          (_, line) => `${stage}: Detailed diagnosis line ${line + 1}`,
        ).join("\n");
        await description.fill(text);
        const save = editor.getByRole("button", {
          name: ar ? "حفظ" : "Save",
          exact: true,
        });
        await save.scrollIntoViewIfNeeded();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await startLayoutSampling(page, {
          description:
            '#clinical-tab-panel .encounter-card [name="description"]',
          actions: "#clinical-tab-panel .encounter-card .record-action-row",
        });
        await save.click();
        await expect
          .poll(() => f.writes.length)
          .toBe(stage === "create" ? 1 : 2);
        await expect(
          editor.getByRole("button", {
            name: ar ? "تعديل" : "Edit",
            exact: true,
          }),
        ).toBeEnabled();
        await expect.poll(() => pendingCatalogs).toBe(0);
        const frames = await finishLayoutSampling(page);
        await attachLayoutFrames(testInfo, `${stage}-save-layout`, frames);
        expect(frames.every((frame) => !!frame.anchors.description)).toBe(true);
        const before = frames[0];
        expect(
          Math.max(...frames.map((frame) => Math.abs(frame.y - before.y))),
          `${stage}: document scroll`,
        ).toBeLessThanOrEqual(1);
        expect(
          Math.max(
            ...frames.map((frame) =>
              Math.abs(
                frame.anchors.description!.top -
                  before.anchors.description!.top,
              ),
            ),
          ),
          `${stage}: description position`,
        ).toBeLessThanOrEqual(1);
        await expect(description).toHaveValue(text);
        await editor.screenshot({
          path: testInfo.outputPath(
            `${stage}-stable-diagnosis-${lang}-${width}.png`,
          ),
        });
      }
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} diagnosis saves and clears an optional detailed description`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    await page.evaluate(() => document.fonts.ready);
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      page.locator('.clinical-patient-summary[data-empty="true"]'),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    const editor = panel.locator(".encounter-card");
    const description = editor.getByLabel(
      ar ? "الوصف التفصيلي" : "Detailed Description",
      { exact: true },
    );
    const diagnosis = editor.getByLabel(
      ar ? "التشخيص" : "Configured Diagnosis",
      { exact: true },
    );
    const save = editor.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    await expect(diagnosis).toBeFocused();
    expect(f.writes).toEqual([]);
    await diagnosis.selectOption("d1");
    await save.click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body.body).toMatchObject({
      diagnosisType: "provisional",
      diagnosisId: "d1",
      description: "",
    });
    await expect(description).toBeDisabled();
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await description.fill("Optional diagnostic details");
    await save.click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1].body.body.description).toBe(
      "Optional diagnostic details",
    );
    await expect(description).toBeDisabled();
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await description.fill("");
    await save.click();
    await expect.poll(() => f.writes.length).toBe(3);
    expect(f.writes[2].body.body.description).toBe("");
    await expect(description).toBeDisabled();
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} doctor adds a typed diagnosis to the catalog and it is selected at once`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      diagnosisCatalog: [
        {
          id: "resp",
          nameAr: "أمراض تنفسية",
          nameEn: "Respiratory diseases",
          enabled: true,
        },
        {
          id: "uri",
          nameAr: "عدوى تنفسية علوية",
          nameEn: "Upper respiratory infection",
          parentId: "resp",
          enabled: true,
        },
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    const editor = page.locator("#clinical-tab-panel .encounter-card");
    const diagnosis = editor.getByLabel(
      ar ? "التشخيص" : "Configured Diagnosis",
      { exact: true },
    );
    const options = diagnosis.locator("option:not([data-field-placeholder])");
    // Catalog levels: the sub-diagnosis follows its parent, indented.
    // Options read like the Diagnosis Catalog side tree: "number. · code · name".
    const treeLabel = (...parts: string[]) =>
      parts.map((part) => `⁨${part}⁩`).join(" · ");
    await expect(options).toHaveText(
      ar
        ? [
            treeLabel("1.", "أمراض تنفسية"),
            treeLabel("1.1.", "عدوى تنفسية علوية"),
          ]
        : [
            treeLabel("1.", "Respiratory diseases"),
            treeLabel("1.1.", "Upper respiratory infection"),
          ],
    );
    await editor
      .getByRole("button", {
        name: ar ? "إضافة تشخيص" : "Add Diagnosis",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog", {
      name: ar ? "إضافة تشخيص جديد" : "Add New Diagnosis",
    });
    const typed = ar ? "التهاب البلعوم" : "Pharyngitis";
    const name = dialog.getByLabel(ar ? "اسم التشخيص" : "Diagnosis Name", {
      exact: true,
    });
    const add = dialog.getByRole("button", {
      name: ar ? "إضافة واختيار" : "Add and Select",
      exact: true,
    });
    await expect(name).toBeFocused();
    await expect(add).toBeDisabled();
    await expect(dialog.locator(".modal-title-icon")).toHaveCount(0);
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 360 });
    await expect(add).toBeInViewport({ ratio: 1 });
    const content = dialog.locator(".modal-content");
    const body = (await content.boundingBox())!;
    const action = (await add.boundingBox())!;
    expect(action.y).toBeGreaterThanOrEqual(body.y + body.height - 1);
    expect(
      await content.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.setViewportSize(viewport);
    await name.fill(typed);
    await dialog
      .getByLabel(ar ? "يندرج تحت التشخيص" : "Parent Diagnosis", {
        exact: true,
      })
      .selectOption("uri");
    await add.click();
    await expect(dialog).toHaveCount(0);
    expect(
      f.writes.find(
        (write: any) => write.path === "/staff/clinical-master-data/diagnoses",
      )?.body,
    ).toEqual({ [ar ? "nameAr" : "nameEn"]: typed, parentId: "uri" });
    // The new diagnosis is listed under its parent and already selected.
    await expect(diagnosis).toHaveValue("added-3");
    await expect(options).toHaveText(
      ar
        ? [
            treeLabel("1.", "أمراض تنفسية"),
            treeLabel("1.1.", "عدوى تنفسية علوية"),
            treeLabel("1.1.1.", "التهاب البلعوم"),
          ]
        : [
            treeLabel("1.", "Respiratory diseases"),
            treeLabel("1.1.", "Upper respiratory infection"),
            treeLabel("1.1.1.", "Pharyngitis"),
          ],
    );
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect
      .poll(
        () =>
          f.writes.filter((write: any) => write.path === "/staff/records")
            .length,
      )
      .toBe(1);
    expect(
      f.writes.find((write: any) => write.path === "/staff/records").body.body,
    ).toMatchObject({ diagnosisType: "provisional", diagnosisId: "added-3" });
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} separate examination and diagnosis preserve visit drafts and saved catalog choices`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs");
    await expect(tabs.locator("button").nth(1)).toHaveText(
      ar ? "التاريخ المرضى" : "Medical History",
    );
    await expect(tabs.locator("button").nth(2)).toHaveText(
      ar ? "الفحص الطبى" : "Medical Examination",
    );
    await expect(tabs.locator("button").nth(3)).toHaveText(
      ar ? "التشخيص" : "Diagnosis",
    );
    const panel = page.locator("#clinical-tab-panel");
    await tabs
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical Examination",
        exact: true,
      })
      .click();
    await panel
      .getByLabel(ar ? "نتيجة الفحص" : "Examination Finding", { exact: true })
      .fill("Doctor-entered examination");
    await tabs
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await panel
      .getByLabel(ar ? "نوع التشخيص" : "Diagnosis Type", { exact: true })
      .selectOption("provisional");
    await panel
      .getByLabel(ar ? "التشخيص" : "Configured Diagnosis", {
        exact: true,
      })
      .selectOption("d1");
    await panel
      .getByLabel(ar ? "الوصف التفصيلي" : "Detailed Description", {
        exact: true,
      })
      .fill("Doctor-entered diagnostic details");
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(
      panel.getByLabel(ar ? "الوصف التفصيلي" : "Detailed Description", {
        exact: true,
      }),
    ).toHaveValue("");
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      panel.getByLabel(ar ? "الوصف التفصيلي" : "Detailed Description", {
        exact: true,
      }),
    ).toHaveValue("Doctor-entered diagnostic details");
    await page
      .getByRole("button", {
        name:
          (ar ? "إنهاء الكشف: " : "Finish Consultation: ") + f.patients[0].name,
        exact: true,
      })
      .click();
    const finishDialog = page.getByRole("dialog");
    await expect(
      finishDialog.getByRole("button", {
        name: ar ? "إنهاء الكشف" : "Finish Consultation",
        exact: true,
      }),
    ).toBeDisabled();
    await finishDialog
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    expect(f.writes.some((w) => w.path.endsWith("/finish"))).toBe(false);
    await tabs
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical Examination",
        exact: true,
      })
      .click();
    await expect(
      panel.getByLabel(ar ? "نتيجة الفحص" : "Examination Finding", {
        exact: true,
      }),
    ).toHaveValue("Doctor-entered examination");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "نتيجة الفحص" : "Examination Finding", {
        exact: true,
      }),
    ).toBeDisabled();
    expect(
      f.writes.find((w) => w.body.kind === "medical_examination")?.body,
    ).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: {
        answers: { examination: "Doctor-entered examination" },
      },
    });
    await tabs
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis Type", { exact: true }),
    ).toBeDisabled();
    await expect(page.locator(".clinical-diagnosis-summary")).toContainText(
      "Doctor-entered diagnostic details",
    );
    expect(
      f.writes.find((w) => w.body.kind === "diagnosis")?.body,
    ).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: {
        diagnosisType: "provisional",
        diagnosisId: "d1",
        description: "Doctor-entered diagnostic details",
      },
    });
    await f.updateDiagnosisCatalog();
    await panel
      .locator(".encounter-card")
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "التشخيص" : "Configured Diagnosis", {
        exact: true,
      }),
    ).toHaveValue("d1");
    await expect(
      panel.getByRole("option", { name: /Second diagnosis|تشخيص ثان/ }),
    ).toHaveCount(1);
    await panel
      .getByLabel(ar ? "نوع التشخيص" : "Diagnosis Type", { exact: true })
      .selectOption("final");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    // Disabled inputs also occur while saving; Edit proves the saved form settled.
    await expect(
      panel
        .locator(".encounter-card")
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await expect(
      panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis Type", { exact: true }),
    ).toBeDisabled();
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis Type", { exact: true }),
    ).toHaveValue("final");
    await expect(
      panel.getByRole("heading", {
        name: ar ? "مراجعة وإنهاء الزيارة" : "Review & finalize visit",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(f.runtimeErrors).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} finish lives on room cards and summary cards retain separate labelled icons`, async ({
    page,
  }) => {
    await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      page.locator(".clinical-patient-summary .clinical-complaint-label svg"),
    ).toHaveCount(2);
    await expect(
      page.locator(
        ".clinical-patient-summary :is(.clinical-complaint, .clinical-measurements).clinical-intake-summary-card",
      ),
    ).toHaveCount(2);
    const tabs = page.locator(".clinical-workflow-tabs button");
    await expect(tabs).toHaveText(
      lang === "ar"
        ? [
            "القياسات والعلامات الحيوية",
            "التاريخ المرضى",
            "الفحص الطبى",
            "التشخيص",
            "النمو",
            "التطعيم",
            "الفحوصات",
            "الروشتة",
            "خطة العلاج",
            "متابعة",
          ]
        : [
            "Measurements and Vital Signs",
            "Medical History",
            "Medical Examination",
            "Diagnosis",
            "Growth",
            "Vaccination",
            "Tests",
            "Prescription",
            "Treatment Plan",
            "Follow-Up",
          ],
    );
    for (let i = 0; i < (await tabs.count()); i++) {
      const label = (await tabs.nth(i).innerText()).trim();
      await tabs.nth(i).click();
      if (
        [
          "الفحص الطبى",
          "التشخيص",
          "خطة العلاج",
          "متابعة",
          "Medical Examination",
          "Diagnosis",
          "Treatment Plan",
          "Follow-Up",
        ].includes(label)
      )
        await expect(
          page
            .locator("#clinical-tab-panel")
            .getByRole("heading", { name: label, exact: true }),
        ).toHaveCount(0);
      await expect(
        page.locator("#clinical-tab-panel").getByRole("heading", {
          name:
            lang === "ar"
              ? "توثيق تطعيم سابق أو توصية"
              : "Historical vaccination or recommendation",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        page
          .locator("#clinical-tab-panel")
          .getByRole("heading", { name: "مراجعة وإنهاء الزيارة", exact: true }),
      ).toHaveCount(0);
    }
    await expect(
      page.locator(".clinical-room-list .clinical-finish-action"),
    ).toHaveCount(3);
    await expect(page.locator("button button")).toHaveCount(0);
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} room header timer follows the selected patient across ticks, reloads and re-entry`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      roomDetails: true,
      roomSessions: [
        [
          {
            enteredAt: "2026-10-17T06:00:00Z",
            exitedAt: "2026-10-17T06:05:00Z",
          },
          { enteredAt: "2026-10-17T10:28:58+03:00", exitedAt: null },
        ],
        [{ enteredAt: "2026-10-17T06:30:01Z", exitedAt: null }],
        [],
      ],
    });
    const cards = page.locator(".clinical-room-option");
    const patientCard = (index: number) =>
      page.locator(`.clinical-room-option[data-visit-id="v${index + 1}"]`);
    const selectPatient = async (index: number) => {
      await patientCard(index).click();
      await expect(patientCard(index)).toHaveAttribute("aria-pressed", "true", {
        timeout: 15000,
      });
    };
    const header = page.locator(".clinical-room-list > header");
    const timer = header.getByRole("timer");
    await expect(timer).toHaveCount(0);
    await selectPatient(0);
    await expect(page.getByRole("timer")).toHaveCount(1);
    await expect(cards.getByRole("timer")).toHaveCount(0);
    await expect(timer).toHaveAccessibleName(
      ar ? "الوقت بالغرفة" : "Time in Room",
    );
    await expect(patientCard(0)).toHaveAttribute("aria-pressed", "true");
    await expect(timer).toHaveText("00:06:02");
    await page.clock.setFixedTime(new Date("2026-10-17T07:30:02Z"));
    await expect(timer).toHaveText("00:06:04");
    await selectPatient(1);
    await expect(patientCard(1)).toHaveAttribute("aria-pressed", "true");
    await expect(timer).toHaveText("01:00:01");
    await page.reload();
    await expect(timer).toHaveCount(0);
    await selectPatient(1);
    await expect(timer).toHaveText("01:00:01");
    Object.assign(f.visits[1], {
      roomSessions: [
        { enteredAt: "2026-10-17T06:30:01Z", exitedAt: "2026-10-17T07:30:01Z" },
        { enteredAt: "2026-10-17T07:30:02Z", exitedAt: null },
      ],
      version: 2,
    });
    await f.arrival();
    await expect(timer).toHaveText("01:00:00");
    await page.clock.setFixedTime(new Date("2026-10-17T07:30:04Z"));
    await expect(timer).toHaveText("01:00:02");
    await selectPatient(2);
    await expect(timer).toHaveText("—");
    await selectPatient(0);
    await expect(timer).toHaveText("00:06:06");
    for (const width of [1440, 390, 768]) {
      await page.setViewportSize({ width, height: 1000 });
      const measureHeader = () =>
        timer.evaluate((timer) => {
          const bounds = timer.getBoundingClientRect();
          const badge = timer.parentElement!;
          const header = timer.closest("header")!;
          const card = header.getBoundingClientRect();
          const heading = header.querySelector("h2")!.getBoundingClientRect();
          const count = header
            .querySelector(".clinical-room-count")!
            .getBoundingClientRect();
          return {
            inside:
              bounds.left >= card.left &&
              bounds.right <= card.right &&
              bounds.top >= card.top &&
              bounds.bottom <= card.bottom,
            contrast:
              getComputedStyle(badge).backgroundColor !==
              getComputedStyle(header.parentElement!).backgroundColor,
            noOverflow: header.scrollWidth <= header.clientWidth + 1,
            aligned:
              Math.abs(
                heading.top + heading.height / 2 - count.top - count.height / 2,
              ) <= 2,
            adjacent:
              Math.min(
                Math.abs(heading.left - count.right),
                Math.abs(count.left - heading.right),
              ) <= 12,
          };
        });
      await expect
        .poll(measureHeader, { message: `${lang} room header at ${width}px` })
        .toEqual({
          inside: true,
          contrast: true,
          noOverflow: true,
          aligned: true,
          adjacent: true,
        });
      await page.locator(".clinical-room-list").screenshot({
        path: test.info().outputPath(`room-header-timer-${lang}-${width}.png`),
      });
    }
    Object.assign(f.visits[0], { status: "post_consultation", version: 2 });
    await f.arrival();
    await expect(cards).toHaveCount(2);
    await expect(timer).toHaveCount(0);
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

  test(`${lang} room visit types use current and inactive names without exposing internal IDs`, async ({
    page,
  }) => {
    const typeId = "6579fcd1-8fac-4032-b810-cab82faea15a";
    const fallbackId = "7579fcd1-8fac-4032-b810-cab82faea15a";
    const missingId = "8579fcd1-8fac-4032-b810-cab82faea15a";
    const f = await fixture(page, {
      lang,
      roomDetails: true,
      visitTypes: [{ id: typeId, nameAr: "اسم قديم", nameEn: "Old name" }],
    });
    for (const [index, id] of [typeId, fallbackId, missingId].entries())
      Object.assign(f.visits[index], { visitType: id });
    await expect(page.locator(".clinical-room-option")).toHaveCount(3);
    await f.arrival();
    const badges = page.locator(".room-patient-visit-type");
    await expect(badges.first()).toHaveText(
      lang === "ar" ? "اسم قديم" : "Old name",
    );
    await f.updateFollowupTypes([
      {
        id: typeId,
        nameAr: "كشف خاص",
        nameEn: "Special consultation",
        enabled: false,
      },
      { id: fallbackId, nameAr: "", nameEn: "Follow-Up", enabled: true },
    ]);
    await expect(badges.first()).toHaveText(
      lang === "ar" ? "كشف خاص" : "Special consultation",
    );
    await expect(badges.nth(1)).toHaveText("Follow-Up");
    await expect(badges.nth(2)).toHaveText(
      lang === "ar" ? "نوع زيارة غير متاح" : "Visit Type Unavailable",
    );
    for (const id of [typeId, fallbackId, missingId])
      await expect(page.locator(".clinical-room-list")).not.toContainText(id);
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

  test(`${lang} room cards show patient details and origin time in wrapped badges`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      roomDetails: true,
      visitTypes: [
        { id: "consultation", nameAr: "كشف", nameEn: "Consultation" },
        { id: "review", nameAr: "متابعة", nameEn: "Follow-Up" },
      ],
    });
    const cards = page.locator(".clinical-room-option");
    const first = cards.first();
    const tiles = page.locator(".clinical-room-item");
    await first.click();
    await expect(first).toHaveAttribute("aria-pressed", "true", {
      timeout: 15000,
    });
    const badges = tiles.first().locator(".clinical-room-badges");
    await expect(badges.locator(".reception-pill")).toHaveCount(7);
    await expect(badges.locator(".room-patient-visit-type")).toHaveText(
      ar ? "كشف" : "Consultation",
    );
    await expect(badges.locator(".room-patient-visit-type")).toHaveAttribute(
      "data-tooltip",
      ar ? "نوع الزيارة" : "Visit Type",
    );
    await expect(tiles.nth(1).locator(".room-patient-visit-type")).toHaveText(
      ar ? "متابعة" : "Follow-Up",
    );
    await expect(badges.locator(".room-patient-file")).toHaveText("2046");
    await expect(badges.locator(".room-patient-dob time")).toHaveAttribute(
      "datetime",
      "2021-05-17",
    );
    await expect(badges.locator(".room-patient-gender")).toHaveText(
      ar ? "أنثى" : "Female",
    );
    await expect(badges.locator(".room-patient-address")).toHaveText(
      f.visits[0].patientAddress,
    );
    await expect(badges.locator(".room-patient-time")).toHaveAttribute(
      "data-tooltip",
      ar ? "وقت التسجيل" : "Registration Time",
    );
    await expect(badges.locator(".room-patient-time time")).toHaveAttribute(
      "datetime",
      f.visits[0].slotAt,
    );
    await expect(tiles.nth(1).locator(".room-patient-time")).toHaveAttribute(
      "data-tooltip",
      ar ? "وقت الحضور" : "Arrival Time",
    );
    await expect(
      tiles.nth(1).locator(".room-patient-time time"),
    ).toHaveAttribute("datetime", f.visits[1].arrivedAt);
    await expect(
      tiles.nth(2).locator(".room-patient-time time"),
    ).toHaveAttribute("datetime", f.visits[2].arrivedAt);
    await expect(badges).not.toContainText(ar ? "بالغرفة" : "In Room");
    await expect(badges).not.toContainText(ar ? "عاجل" : "Urgent");
    await expect(badges.locator('[data-field="nationalId"]')).toHaveCount(0);
    for (const width of [1440, 390, 768]) {
      await page.setViewportSize({ width, height: 1000 });
      const geometry = await tiles.first().evaluate((card) => {
        const bounds = card.getBoundingClientRect();
        const selected = card
          .querySelector(".clinical-room-selected")!
          .getBoundingClientRect();
        const finish = card
          .querySelector(".clinical-finish-action")!
          .getBoundingClientRect();
        const name = card
          .querySelector(".clinical-room-name")!
          .getBoundingClientRect();
        const pills = [
          ...card.querySelectorAll(".clinical-room-badges .reception-pill"),
        ].map((pill) => pill.getBoundingClientRect());
        const strip = card
          .querySelector(".clinical-room-badges")!
          .getBoundingClientRect();
        return {
          lines: new Set(pills.map((pill) => Math.round(pill.top))).size,
          badgeContentsFit: [
            ...card.querySelectorAll(".clinical-room-badges .reception-pill"),
          ].every((pill) => pill.scrollWidth <= pill.clientWidth + 1),
          contained:
            strip.left >= bounds.left &&
            strip.right <= bounds.right + 1 &&
            pills.every(
              (pill) =>
                pill.top >= bounds.top && pill.bottom <= bounds.bottom + 1,
            ),
          horizontalOverflow: card.scrollWidth - card.clientWidth,
          selectedBesideFinish:
            (selected.right <= finish.left || finish.right <= selected.left) &&
            Math.abs(
              selected.top +
                selected.height / 2 -
                finish.top -
                finish.height / 2,
            ) <= 2 &&
            Math.abs(
              selected.top + selected.height / 2 - name.top - name.height / 2,
            ) <= 2 &&
            Math.min(
              Math.abs(selected.left - finish.right),
              Math.abs(finish.left - selected.right),
            ) <= 10 &&
            selected.left >= bounds.left &&
            selected.right <= bounds.right &&
            selected.bottom <= bounds.bottom,
        };
      });
      expect(geometry.lines).toBeGreaterThan(1);
      expect(geometry.badgeContentsFit).toBe(true);
      expect(geometry.contained).toBe(true);
      expect(geometry.horizontalOverflow).toBeLessThanOrEqual(1);
      expect(geometry.selectedBesideFinish).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await cards.nth(1).click();
    await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "true", {
      timeout: 15000,
    });
    await expect(
      page
        .locator(".clinical-room-item")
        .nth(1)
        .locator(".clinical-finish-action"),
    ).toBeEnabled();
    await page.locator(".clinical-room-list").screenshot({
      path: test.info().outputPath(`room-patient-details-${lang}.png`),
    });
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });
  test(`${lang} room badges wrap and stay visible without arrows while patient cards scroll vertically`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const ar = lang === "ar";
    const f = await fixture(page, { lang, roomDetails: true });
    const room = page.locator(".clinical-room-list");
    const selected = room.locator('[data-visit-id="v1"]');
    await selected.click();
    const card = room.locator(".clinical-room-item").first();
    const strip = card.locator(".clinical-room-badges");
    await expect(strip.locator(".reception-pill")).toHaveCount(7);
    for (const name of [
      "visit-type",
      "file",
      "age",
      "dob",
      "gender",
      "address",
      "time",
    ])
      await expect(strip.locator(`.room-patient-${name}`)).toBeVisible();
    await expect(card.locator(".reception-badge-arrow")).toHaveCount(0);
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    await expect(room.locator("button button")).toHaveCount(0);
    const viewport = room.locator(".clinical-room-scroll");
    const patientNext = room.getByRole("button", {
      name: ar ? "إظهار المرضى جهة اليسار" : "Show patients to the right",
      exact: true,
    });
    const patientPrevious = room.getByRole("button", {
      name: ar ? "إظهار المرضى جهة اليمين" : "Show patients to the left",
      exact: true,
    });
    await expect(patientNext).toHaveCount(0);
    await expect(patientPrevious).toHaveCount(0);
    await viewport.evaluate((node) => (node.scrollTop = node.scrollHeight));
    expect(await viewport.evaluate((node) => node.scrollLeft)).toBe(0);
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    expect(
      await viewport.evaluate((element) => getComputedStyle(element).overflowX),
    ).toBe("hidden");
    expect(
      await strip.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await room.screenshot({
      path: test.info().outputPath(`room-vertical-${lang}-390.png`),
    });
    await room
      .locator(".clinical-room-item")
      .nth(1)
      .locator(".room-patient-file")
      .click();
    await expect(room.locator('[data-visit-id="v2"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });
}

test("room header timer does not substitute arrival time for missing or invalid room entry", async ({
  page,
}) => {
  const f = await fixture(page, {
    roomSessions: [
      [],
      [{ enteredAt: "invalid", exitedAt: null }],
      [{ enteredAt: "2026-10-17T07:00:00Z", exitedAt: "2026-10-17T07:05:00Z" }],
    ],
  });
  const cards = page.locator(".clinical-room-option");
  const timer = page.locator(".clinical-room-list > header").getByRole("timer");
  for (let index = 0; index < 3; index++) {
    await cards.nth(index).click();
    await expect(timer).toHaveText(index === 2 ? "00:05:00" : "—");
  }
  await cards.nth(1).click();
  Object.assign(f.visits[1], {
    roomSessions: [{ enteredAt: "2026-10-17T07:30:02Z", exitedAt: null }],
    version: 2,
  });
  await f.arrival();
  await expect(timer).toHaveText("00:00:00");
  await page.clock.setFixedTime(new Date("2026-10-17T07:30:03Z"));
  await expect(timer).toHaveText("00:00:01");
  expect(f.writes).toEqual([]);
  expect(f.runtimeErrors).toEqual([]);
});

test("encounter conflict retains physician findings", async ({ page }) => {
  await fixture(page, { savedEncounters: true, encounterConflict: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "الفحص الطبى", exact: true }).click();
  const panel = page.locator("#clinical-tab-panel");
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await panel
    .getByLabel("نتيجة الفحص", { exact: true })
    .fill("Unsaved findings after conflict");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(page.locator('.toast[role="alert"]')).toContainText(
    "Synthetic encounter changed",
  );
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: /تحديث البنود والسجل|تحديث السجل/ }),
  ).toHaveCount(0);
  await expect(panel.getByLabel("نتيجة الفحص", { exact: true })).toHaveValue(
    "Unsaved findings after conflict",
  );
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(panel.getByLabel("نتيجة الفحص", { exact: true })).toHaveValue(
    "Unsaved findings after conflict",
  );
});

test("read-only encounter tabs show recorded findings and diagnosis without mutation controls", async ({
  page,
}) => {
  const f = await fixture(page, {
    savedEncounters: true,
    permissions: ["patients.read", "clinical.read"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  for (const name of ["الفحص الطبى", "التشخيص"]) {
    await page.getByRole("button", { name, exact: true }).click();
    const panel = page.locator("#clinical-tab-panel");
    await expect(panel.locator("form")).toHaveCount(0);
    await expect(panel).toContainText(
      name === "التشخيص"
        ? "Saved diagnosis details"
        : "Saved examination finding",
    );
  }
  expect(f.writes).toEqual([]);
});

for (const width of [390, 768, 1440])
  test(`structured encounter tabs fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page, { savedEncounters: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      page.locator('.clinical-room-list [data-visit-id="v1"]'),
    ).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
    await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
      "aria-busy",
      "false",
      { timeout: 15000 },
    );
    for (const name of ["الفحص الطبى", "التشخيص"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(
        page
          .locator("#clinical-tab-panel .record-action-row")
          .getByRole("button", { name: "تعديل", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.locator(".clinical-tabbed-surface").screenshot({
        path: test
          .info()
          .outputPath(
            `${name === "التشخيص" ? "diagnosis" : "examination"}-${width}.png`,
          ),
      });
    }
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} medical history has independent locked sections after intake without a review tab`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang, savedConditions: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs");
    await expect(tabs.locator("button").nth(0)).toHaveText(
      ar ? "القياسات والعلامات الحيوية" : "Measurements and Vital Signs",
    );
    await expect(tabs.locator("button").nth(1)).toHaveText(
      ar ? "التاريخ المرضى" : "Medical History",
    );
    await expect(tabs.locator("button").nth(4)).toHaveText(
      ar ? "خطة العلاج" : "Treatment Plan",
    );
    await tabs
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    const form = panel.locator(".medical-history-section-history");
    await expect(form).toHaveCount(1);
    await expect(form.locator("textarea")).toHaveCount(4);
    await expect(form.locator('[name="allergyAssessment"]')).toHaveCount(0);
    await expect(form.locator('[name="conditionAssessment"]')).toHaveCount(0);
    await expect(form.locator('[name="birthHistory"]')).toBeDisabled();
    await expect(
      panel.getByLabel(ar ? "المسبب" : "Allergen", { exact: true }).first(),
    ).toHaveValue("Penicillin");
    await expect(
      panel.getByRole("heading", {
        name: ar ? "مراجعة وإنهاء الزيارة" : "Review & finalize visit",
        exact: true,
      }),
    ).toHaveCount(0);
    await form
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    for (const key of [
      "birthHistory",
      "medicalHistory",
      "surgicalHistory",
      "familyHistory",
    ])
      await form.locator(`[name="${key}"]`).fill(`Reviewed ${key}`);
    await expect(form.locator('[name="reason"]')).toHaveCount(0);
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(form.locator('[name="birthHistory"]')).toBeDisabled();
    expect(
      f.writes.find((w) => w.path === "/staff/records/profile")?.body.body,
    ).toMatchObject({
      profile: {
        allergyAssessment: "recorded",
        allergies: [
          { name: "Penicillin", reaction: "Rash", severity: "unknown" },
        ],
        conditionAssessment: "recorded",
        chronicConditions: expect.arrayContaining([
          {
            name: "Asthma",
            status: "active",
            sinceDate: "2020-01-02",
            notes: "Regular follow-up",
          },
        ]),
        birthHistory: "Reviewed birthHistory",
        medicalHistory: "Reviewed medicalHistory",
        surgicalHistory: "Reviewed surgicalHistory",
        familyHistory: "Reviewed familyHistory",
      },
    });
    // Wait for save completion before switching patients; disabled fields alone
    // also describe a request that is still in flight.
    await expect(
      form.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await tabs
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    await expect(form.locator('[name="birthHistory"]')).toBeEnabled();
    await expect(panel).not.toContainText(
      ar
        ? "لم تُسجل مراجعة موقعة للحساسية أو الأمراض المزمنة"
        : "No signed allergy or chronic-condition assessment is recorded",
    );
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} medical history row actions add only on the last row and preserve other entries`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1487, height: 1100 });
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    await page.evaluate(() => document.fonts.ready);
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await expect(
      page.locator('.clinical-patient-summary[data-empty="true"]'),
    ).toHaveCount(0);
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    const form = page.locator(".medical-history-card");
    const allergies = form.locator('[data-kind="allergy"]');
    const conditions = form.locator('[data-kind="condition"]');
    const rows = (section: ReturnType<Page["locator"]>) =>
      section.locator(".medical-history-entry-row");
    const addAllergy = ar ? "إضافة حساسية جديدة" : "Add New Allergy";
    const addCondition = ar
      ? "إضافة مرض مزمن جديد"
      : "Add New Chronic Condition";
    const name = ar ? "المرض" : "Condition";
    const reaction = ar ? "التفاعل" : "Reaction";
    const fillAllergy = async (i: number, value: string) => {
      await rows(allergies)
        .nth(i)
        .getByLabel(ar ? "المسبب" : "Allergen", { exact: true })
        .fill(value);
      await rows(allergies)
        .nth(i)
        .getByLabel(reaction, { exact: true })
        .fill(`Reaction ${value}`);
    };
    const expectLastAdd = async (
      section: ReturnType<Page["locator"]>,
      label: string,
    ) => {
      await expect(
        section.getByRole("button", { name: label, exact: true }),
      ).toHaveCount(1);
      await expect(
        rows(section).last().getByRole("button", { name: label, exact: true }),
      ).toBeVisible();
    };
    await expect(
      allergies.getByRole("button", { name: addAllergy, exact: true }),
    ).toBeVisible();
    await expect(
      rows(allergies).first().locator(".medical-history-remove"),
    ).toHaveCount(0);
    await expect(
      rows(conditions).first().locator(".medical-history-remove"),
    ).toHaveCount(0);
    await fillAllergy(0, "Allergen A");
    await rows(allergies)
      .nth(0)
      .getByRole("button", { name: addAllergy, exact: true })
      .click();
    await fillAllergy(1, "Allergen B");
    await expectLastAdd(allergies, addAllergy);
    await rows(allergies)
      .last()
      .getByRole("button", { name: addAllergy, exact: true })
      .click();
    await fillAllergy(2, "Allergen C");
    await expectLastAdd(allergies, addAllergy);
    await expect(
      allergies.getByLabel(ar ? "المسبب" : "Allergen", { exact: true }).nth(1),
    ).toHaveValue("Allergen B");
    await rows(allergies)
      .last()
      .getByRole("button", {
        name: `${ar ? "حذف" : "Remove"}: Allergen C`,
        exact: true,
      })
      .click();
    await expect(rows(allergies)).toHaveCount(2);
    await expectLastAdd(allergies, addAllergy);
    const fillCondition = async (i: number, value: string) => {
      await rows(conditions)
        .nth(i)
        .getByLabel(name, { exact: true })
        .fill(value);
      await rows(conditions)
        .nth(i)
        .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
        .fill(`Notes ${value}`);
    };
    await fillCondition(0, "Condition A");
    await rows(conditions)
      .nth(0)
      .getByRole("button", { name: addCondition, exact: true })
      .click();
    await fillCondition(1, "Condition B");
    await expectLastAdd(conditions, addCondition);
    await rows(conditions)
      .last()
      .getByRole("button", { name: addCondition, exact: true })
      .click();
    await fillCondition(2, "Condition C");
    await expectLastAdd(conditions, addCondition);
    await rows(conditions)
      .nth(1)
      .getByRole("button", {
        name: `${ar ? "حذف" : "Remove"}: Condition B`,
        exact: true,
      })
      .click();
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await expect(
      allergies.getByLabel(ar ? "المسبب" : "Allergen", { exact: true }).nth(0),
    ).toHaveValue("Allergen A");
    await expect(
      allergies.getByLabel(ar ? "المسبب" : "Allergen", { exact: true }).nth(1),
    ).toHaveValue("Allergen B");
    await expect(
      conditions.getByLabel(name, { exact: true }).nth(0),
    ).toHaveValue("Condition A");
    await expect(
      conditions.getByLabel(name, { exact: true }).nth(1),
    ).toHaveValue("Condition C");
    await expect(form.locator("button button")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".clinical-tabbed-surface").screenshot({
      path: test.info().outputPath(`history-row-actions-${lang}.png`),
    });
    await rows(allergies)
      .nth(1)
      .getByRole("button", { name: addAllergy, exact: true })
      .click();
    await rows(conditions)
      .nth(1)
      .getByRole("button", { name: addCondition, exact: true })
      .click();
    await form
      .locator(".medical-history-section-allergies")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      rows(allergies)
        .last()
        .getByLabel(ar ? "المسبب" : "Allergen", { exact: true }),
    ).toBeFocused();
    expect(f.writes).toEqual([]);
    // Empty rows added explicitly must be removed before saving existing entries.
    await rows(allergies).last().locator(".medical-history-remove").click();
    await rows(conditions).last().locator(".medical-history-remove").click();
    await form
      .locator(".medical-history-section-allergies")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      allergies.getByLabel(ar ? "المسبب" : "Allergen", { exact: true }).first(),
    ).toBeDisabled();
    await form
      .locator(".medical-history-section-chronic_conditions")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    expect(
      f.writes.at(-1)?.body.body?.profile || f.writes.at(-1)?.body.profile,
    ).toMatchObject({
      allergyAssessment: "recorded",
      allergies: [
        { name: "Allergen A", reaction: "Reaction Allergen A", severity: "" },
        { name: "Allergen B", reaction: "Reaction Allergen B", severity: "" },
      ],
      conditionAssessment: "recorded",
      chronicConditions: [
        {
          name: "Condition A",
          status: "unknown",
          sinceDate: "",
          notes: "Notes Condition A",
        },
        {
          name: "Condition C",
          status: "unknown",
          sinceDate: "",
          notes: "Notes Condition C",
        },
      ],
    });
    await expect(
      allergies.getByRole("button", { name: addAllergy, exact: true }).first(),
    ).not.toBeVisible();
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  for (const kind of ["allergy", "condition"] as const)
    test(`${lang} ${kind} requires complete rows before adding or saving another entry`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const f = await fixture(page, { lang });
      await page.evaluate(() => document.fonts.ready);
      await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
      await expect(
        page.locator('.clinical-patient-summary[data-empty="true"]'),
      ).toHaveCount(0);
      await page
        .getByRole("button", {
          name: ar ? "التاريخ المرضى" : "Medical History",
          exact: true,
        })
        .click();
      const form = page.locator(
        kind === "allergy"
          ? ".medical-history-section-allergies"
          : ".medical-history-section-chronic_conditions",
      );
      const section = form.locator(`[data-kind="${kind}"]`);
      const rows = section.locator(".medical-history-entry-row");
      const name =
        kind === "allergy"
          ? ar
            ? "المسبب"
            : "Allergen"
          : ar
            ? "المرض"
            : "Condition";
      const detail =
        kind === "allergy"
          ? ar
            ? "التفاعل"
            : "Reaction"
          : ar
            ? "ملاحظات"
            : "Notes";
      const add = section.getByRole("button", {
        name:
          kind === "allergy"
            ? ar
              ? "إضافة حساسية جديدة"
              : "Add New Allergy"
            : ar
              ? "إضافة مرض مزمن جديد"
              : "Add New Chronic Condition",
        exact: true,
      });
      const save = form.getByRole("button", {
        name: ar ? "حفظ" : "Save",
        exact: true,
      });
      await expect(add).toBeDisabled();
      if (kind === "allergy") {
        await expect(
          rows.first().getByLabel(detail, { exact: true }),
        ).not.toHaveAttribute("required");
        await expect(
          rows
            .first()
            .getByLabel(detail, { exact: true })
            .locator("..")
            .locator(".required"),
        ).toHaveCount(0);
      } else {
        await rows
          .first()
          .getByLabel(detail, { exact: true })
          .fill("Entry details");
      }
      await rows.first().getByLabel(name, { exact: true }).fill("   ");
      await expect(add).toBeDisabled();
      await save.click();
      await expect(
        rows.first().getByLabel(name, { exact: true }),
      ).toBeFocused();
      expect(f.writes).toEqual([]);
      await rows.first().getByLabel(name, { exact: true }).fill("First entry");
      await expect(add).toBeEnabled();
      await add.click();
      await expect(rows).toHaveCount(2);
      await expect(add).toBeDisabled();
      await save.click();
      await expect(rows.last().getByLabel(name, { exact: true })).toBeFocused();
      expect(f.writes).toEqual([]);
      await rows.last().getByLabel(name, { exact: true }).fill("Second entry");
      await expect(add).toBeEnabled();
      // Completing the last row must not allow another row while an earlier one is incomplete.
      await rows.first().getByLabel(name, { exact: true }).fill("");
      await expect(add).toBeDisabled();
      await save.click();
      await expect(
        rows.first().getByLabel(name, { exact: true }),
      ).toBeFocused();
      expect(f.writes).toEqual([]);
      await rows.first().getByLabel(name, { exact: true }).fill("First entry");
      await save.click();
      await expect.poll(() => f.writes.length).toBe(1);
      const profile = f.writes[0].body.profile;
      expect(
        profile[kind === "allergy" ? "allergies" : "chronicConditions"].map(
          (row: any) => row.name,
        ),
      ).toEqual(["First entry", "Second entry"]);
      if (kind === "allergy")
        expect(profile.allergies.map((row: any) => row.reaction)).toEqual([
          "",
          "",
        ]);
    });

test("medical history can clear the protected first row and save unknown assessments", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en", savedConditions: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  const form = page.locator(".medical-history-card");
  for (const section of ["allergies", "chronic_conditions"])
    await form
      .locator(`.medical-history-section-${section}`)
      .getByRole("button", { name: "Edit", exact: true })
      .click();
  for (const kind of ["allergy", "condition"]) {
    const section = form.locator(`[data-kind="${kind}"]`);
    while ((await section.locator(".medical-history-entry-row").count()) > 1)
      await section
        .getByRole("button", { name: /^Remove:/ })
        .first()
        .click();
    await expect(section.locator(".medical-history-remove")).toHaveCount(0);
    for (const input of await section.locator("input").all())
      await input.fill("");
    if (kind === "condition")
      await section
        .getByLabel("Status", { exact: true })
        .selectOption("unknown");
    await expect(section.locator(".medical-history-entry-row")).toHaveCount(1);
    await expect(
      section.getByLabel(kind === "allergy" ? "Allergen" : "Condition", {
        exact: true,
      }),
    ).toHaveValue("");
    await expect(
      section.getByRole("button", {
        name:
          kind === "allergy" ? "Add New Allergy" : "Add New Chronic Condition",
        exact: true,
      }),
    ).toBeVisible();
  }
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await expect(
    form.getByRole("button", { name: "Cancel", exact: true }),
  ).toHaveCount(0);
  await expect(form).toBeVisible();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(form.getByLabel("Allergen", { exact: true }).nth(0)).toHaveValue(
    "",
  );
  await expect(
    form.getByLabel("Condition", { exact: true }).nth(0),
  ).toHaveValue("");
  for (const section of ["allergies", "chronic_conditions"])
    await form
      .locator(`.medical-history-section-${section}`)
      .getByRole("button", { name: "Edit", exact: true })
      .click();
  for (const section of ["allergies", "chronic_conditions"])
    await form
      .locator(`.medical-history-section-${section}`)
      .getByRole("button", { name: "Save", exact: true })
      .click();
  await expect(
    form.getByLabel("Condition", { exact: true }).first(),
  ).toBeDisabled();
  expect(f.writes.at(-1)?.body.body.profile).toMatchObject({
    allergyAssessment: "unknown",
    allergies: [],
    conditionAssessment: "unknown",
    chronicConditions: [],
  });
});

test("medical history requires a condition name when only its nondefault status was entered", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  const form = page.locator(".medical-history-section-chronic_conditions");
  const condition = form.locator('[data-kind="condition"]');
  await condition.getByLabel("Status", { exact: true }).selectOption("active");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    condition.getByLabel("Condition", { exact: true }),
  ).toBeFocused();
  expect(f.writes).toEqual([]);
});

test("medical history remains readable without edit permission", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "clinical.read"],
    savedConditions: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  const panel = page.locator("#clinical-tab-panel");
  await expect(panel).toContainText("Penicillin");
  await expect(panel).toContainText("Asthma");
  await expect(panel.locator("form")).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

for (const width of [390, 768, 1487]) {
  test(`medical history stays readable inside ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page, {
      savedConditions: true,
      longContent: true,
      designPreview: width === 1487,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: "التاريخ المرضى", exact: true })
      .click();
    const form = page.locator(".medical-history-section-history");
    await expect(
      form.getByLabel("تاريخ الولادة", { exact: true }),
    ).toBeDisabled();
    await form.getByRole("button", { name: "تعديل", exact: true }).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: test.info().outputPath(`medical-history-${width}.png`),
      fullPage: true,
    });
    await page.locator(".clinical-tabbed-surface").screenshot({
      path: test.info().outputPath(`medical-history-component-${width}.png`),
    });
  });
}

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} encounter summary stays below history and follows the selected patient at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1100 });
      const instructions =
        lang === "ar"
          ? "خطة علاج تجريبية للزيارة الحالية مع متابعة الأعراض.\n"
              .repeat(5)
              .trim()
          : "Synthetic treatment plan for the current visit, including symptom follow-up.\n"
              .repeat(5)
              .trim();
      await fixture(page, {
        lang,
        savedEncounters: true,
        summaryRecords: [
          {
            id: "current-plan",
            patientId: "p1",
            visitId: "v1",
            kind: "treatment_plan",
            status: "saved",
            body: JSON.stringify({ instructions }),
          },
          {
            id: "old-diagnosis",
            patientId: "p1",
            visitId: "old-visit",
            kind: "diagnosis",
            status: "saved",
            body: JSON.stringify({
              description: "Other visit diagnosis must not appear",
            }),
          },
          {
            id: "old-plan",
            patientId: "p2",
            visitId: "old-visit",
            kind: "treatment_plan",
            status: "saved",
            body: JSON.stringify({
              instructions: "Recorded plan from another visit",
            }),
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      const row = page.locator(".clinical-summary-care-grid");
      const diagnosis = row.locator(".clinical-diagnosis-summary");
      const plan = row.locator(".clinical-plan-summary");
      await expect(diagnosis).toContainText(
        lang === "ar" ? "تشخيص اختبار" : "Test diagnosis",
      );
      await expect(diagnosis).toContainText("Saved diagnosis details");
      await expect(plan).toContainText(instructions);
      await expect(row).not.toContainText("Other visit");
      const box = async (selector: string) =>
        (await page.locator(selector).first().boundingBox())!;
      const history = await box(
        ".clinical-history-summary-row:not(.clinical-note-summary-row)",
      );
      const note = await box(".clinical-doctor-note");
      const complaint = await box(".clinical-complaint");
      const diagnosisBox = (await diagnosis.boundingBox())!;
      const planBox = (await plan.boundingBox())!;
      const tests = await box(".clinical-overview-tests");
      const measurements = await box(".clinical-measurements");
      const vaccines = await box(".clinical-overview-vaccines");
      // The doctor note and the chief complaint open the summary, ahead of
      // the history row; the diagnosis follows it.
      expect(history.y).toBeGreaterThanOrEqual(note.y + note.height);
      expect(history.y).toBeGreaterThanOrEqual(complaint.y + complaint.height);
      expect(diagnosisBox.y).toBeGreaterThanOrEqual(history.y + history.height);
      expect(planBox.y).toBeGreaterThanOrEqual(
        diagnosisBox.y + diagnosisBox.height,
      );
      if (width >= 600) {
        // Note beside complaint, diagnosis beside tests, and the plan beside
        // measurements and the next vaccination, as tall as both.
        expect(Math.abs(note.y - complaint.y)).toBeLessThan(2);
        expect(Math.abs(diagnosisBox.y - tests.y)).toBeLessThan(2);
        expect(Math.abs(planBox.y - measurements.y)).toBeLessThan(2);
        expect(
          Math.abs(planBox.y + planBox.height - (vaccines.y + vaccines.height)),
        ).toBeLessThan(2);
        expect(Math.abs(planBox.x - diagnosisBox.x)).toBeLessThan(2);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath(`encounter-summary-${lang}-${width}.png`),
        fullPage: true,
      });
      await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
      await expect(diagnosis).toContainText(
        lang === "ar"
          ? "لم يُسجل تشخيص للمريض."
          : "No diagnosis has been recorded for this patient.",
      );
      await expect(plan).toContainText("Recorded plan from another visit");
      await expect(row).not.toContainText("Saved diagnosis details");
      await expect(row).not.toContainText(instructions);
      await expect(row).not.toContainText("Other visit");
    });

test("encounter summary shows failed reads and can retry without claiming empty records", async ({
  page,
}) => {
  await fixture(page, { savedEncounters: true });
  let fail = true;
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const kind = new URL(route.request().url()).searchParams.get("kind");
    if (fail && ["diagnosis", "treatment_plan"].includes(kind || ""))
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Synthetic encounter summary unavailable",
          },
        },
      });
    await route.fallback();
  });
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const row = page.locator(".clinical-encounter-summary-row");
  await expect(row.getByRole("alert")).toHaveCount(2);
  await expect(row).not.toContainText("لا يوجد تشخيص مسجل");
  await expect(row).not.toContainText("لا توجد خطة علاج مسجلة");
  fail = false;
  for (const card of [".clinical-diagnosis-summary", ".clinical-plan-summary"])
    await row.locator(card).getByRole("button").click();
  await expect(row).toContainText("Saved diagnosis details");
  await expect(row.getByRole("alert")).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} clinical tab rail reveals the active tab without scrolling the page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(page.locator(".clinical-intake-layout")).toBeVisible();
    const button = page.locator(".clinical-workflow-tabs").getByRole("button", {
      name: lang === "ar" ? "الفحوصات" : "Tests",
      exact: true,
    });
    // Phones keep the bottom of the page clear of the fixed tab bar and the
    // pinned save bar (scroll-padding); place the tab just above that area.
    await button.evaluate((element) => {
      const clear =
        parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingBottom,
        ) || 0;
      window.scrollTo(
        0,
        scrollY +
          element.getBoundingClientRect().bottom -
          innerHeight +
          clear +
          24,
      );
    });
    const before = await page.evaluate(() => scrollY);
    await button.click();
    const selected = page.locator(
      '.clinical-workflow-tabs button[aria-pressed="true"]',
    );
    await expect(selected).toHaveText(lang === "ar" ? "الفحوصات" : "Tests");
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    const after = await page.evaluate(() => {
      const nav = document
        .querySelector(".clinical-workflow-tabs")!
        .getBoundingClientRect();
      const tab = document
        .querySelector('.clinical-workflow-tabs button[aria-pressed="true"]')!
        .getBoundingClientRect();
      return {
        y: scrollY,
        nav: { left: nav.left, right: nav.right },
        tab: { left: tab.left, right: tab.right },
      };
    });
    expect(Math.abs(after.y - before)).toBeLessThanOrEqual(1);
    expect(after.tab.left).toBeGreaterThanOrEqual(after.nav.left - 1);
    expect(after.tab.right).toBeLessThanOrEqual(after.nav.right + 1);
  });

test("clinical tab loading preserves page scroll until complaint and measurements finish loading", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const tabs = page.locator(".clinical-workflow-tabs");
  await tabs
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  await expect(page.locator(".medical-history-section-history")).toBeVisible();
  await tabs.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
    y: scrollY,
    panel: document
      .querySelector(".clinical-tab-content")!
      .getBoundingClientRect().height,
  }));
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/v1/staff/reception/visits/v1/preparation",
    async (route) => {
      await gate;
      await route.fallback();
    },
  );
  await tabs
    .getByRole("button", { name: "القياسات والعلامات الحيوية", exact: true })
    .click();
  const during = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
    y: scrollY,
    panel: document
      .querySelector(".clinical-tab-content")!
      .getBoundingClientRect().height,
    text: document.querySelector(".clinical-tab-content")!.textContent,
  }));
  release();
  await expect(page.locator(".clinical-intake-layout")).toBeVisible();
  const after = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
    y: scrollY,
    panel: document
      .querySelector(".clinical-tab-content")!
      .getBoundingClientRect().height,
  }));
  await testInfo.attach("tab-scroll-measurements", {
    body: JSON.stringify({ before, during, after }, null, 2),
    contentType: "application/json",
  });
  expect(before.height).toBeGreaterThan(before.viewport);
  expect(during.height).toBeGreaterThanOrEqual(before.height - 1);
  expect(during.panel).toBeGreaterThanOrEqual(before.panel - 1);
  expect(Math.abs(during.y - before.y)).toBeLessThanOrEqual(1);
  expect(during.text).not.toContain("جار تحميل البيانات...");
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} all clinical tab clicks keep scroll stable through loading at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 1000 });
      await fixture(page, { lang });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await expect(page.locator(".clinical-intake-layout")).toBeVisible();
      await page.route("**/api/v1/**", async (route) => {
        if (route.request().method() === "GET")
          await new Promise((resolve) => setTimeout(resolve, 120));
        await route.fallback();
      });
      const tabs = page.locator(".clinical-workflow-tabs button");
      const panel = page.locator(".clinical-tab-content");
      const count = await tabs.count();
      expect(count).toBe(10);
      for (const index of [
        ...Array.from({ length: count - 1 }, (_, i) => i + 1),
        0,
      ]) {
        const tab = tabs.nth(index);
        await tab.scrollIntoViewIfNeeded();
        const before = await page.evaluate(() => ({
          y: scrollY,
          overflow: document.documentElement.scrollHeight > innerHeight,
        }));
        await page.evaluate(() => {
          const state = ((window as any).__clinicalScroll = {
            active: true,
            samples: [] as {
              y: number;
              overflow: boolean;
              busy: boolean;
              loadingText: boolean;
            }[],
          });
          const sample = () => {
            if (!state.active) return;
            state.samples.push({
              y: scrollY,
              overflow: document.documentElement.scrollHeight > innerHeight,
              busy:
                document
                  .querySelector(".clinical-tab-content")
                  ?.getAttribute("aria-busy") === "true",
              loadingText: /جار تحميل البيانات\.\.\.|Loading data\.\.\./.test(
                document.querySelector(".clinical-tab-content")?.textContent ||
                  "",
              ),
            });
            requestAnimationFrame(sample);
          };
          sample();
        });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-pressed", "true");
        await expect(panel).toHaveAttribute("aria-busy", "false");
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        const after = await page.evaluate(() => {
          const state = (window as any).__clinicalScroll;
          state.active = false;
          return {
            y: scrollY,
            overflow: document.documentElement.scrollHeight > innerHeight,
            samples: state.samples as {
              y: number;
              overflow: boolean;
              busy: boolean;
              loadingText: boolean;
            }[],
          };
        });
        const name = await tab.textContent();
        expect(
          after.samples.every((sample) => !sample.loadingText),
          `${name}: no loading text inside the tab`,
        ).toBe(true);
        if (before.overflow && after.overflow)
          expect(
            after.samples.every((sample) => sample.overflow),
            `${name}: scrollbar during loading`,
          ).toBe(true);
        expect(
          after.samples
            .filter((sample) => sample.busy)
            .every((sample) => Math.abs(sample.y - before.y) <= 1),
          `${name}: scroll position during loading`,
        ).toBe(true);
        expect(
          await panel.evaluate(
            (element) => (element as HTMLElement).style.minHeight,
          ),
        ).toBe("");
        await tab.press("Enter");
        await expect(tab).toHaveAttribute("aria-pressed", "true");
        expect(
          await page.evaluate(() => scrollY),
          `${name}: repeated activation`,
        ).toBe(after.y);
      }
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} vaccination tab keeps page position while all history pages load at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const f = await fixture(page, {
        lang,
        vaccinationSchedule: Array.from({ length: 30 }, (_, index) => ({
          id: `dose-${index}`,
          nameAr: `تطعيم تجريبي ${index + 1}`,
          nameEn: `Synthetic vaccine ${index + 1}`,
          doseAr: "أولى",
          doseEn: "First",
          age: index,
          ageUnit: "months",
          enabled: true,
        })),
      });
      await page.evaluate(() => document.fonts.ready);
      await page
        .locator('.clinical-room-list [data-visit-id="v1"]')
        .press("Enter");
      await expect(page.locator(".clinical-intake-layout")).toBeVisible({
        timeout: 15000,
      });
      const tabs = page.locator(".clinical-workflow-tabs");
      const panel = page.locator(".clinical-tab-content");
      await tabs
        .getByRole("button", {
          name: lang === "ar" ? "التاريخ المرضى" : "Medical History",
          exact: true,
        })
        .press("Enter");
      await expect(
        page.locator(".medical-history-section-history"),
      ).toBeVisible({ timeout: 15000 });
      await expect(panel).toHaveAttribute("aria-busy", "false");
      await page.route("**/api/v1/staff/records?**", async (route) => {
        const query = new URL(route.request().url()).searchParams;
        if (!query.get("kind")?.includes("vaccination"))
          return route.fallback();
        await new Promise((resolve) => setTimeout(resolve, 350));
        const later = Number(query.get("offset") || 0) > 0;
        await route.fulfill({
          headers: { "X-Has-More": String(!later), "X-Page-Limit": "1" },
          json: {
            data: later
              ? [
                  {
                    id: "recorded-dose",
                    patientId: "p1",
                    kind: "vaccination_history",
                    status: "saved",
                    body: { scheduleDoseId: "dose-0" },
                  },
                ]
              : [],
          },
        });
      });
      const vaccine = tabs.getByRole("button", {
        name: lang === "ar" ? "التطعيم" : "Vaccination",
        exact: true,
      });
      await vaccine.scrollIntoViewIfNeeded();
      await tabs.evaluate((element) =>
        window.scrollTo(0, scrollY + element.getBoundingClientRect().top - 120),
      );
      await startLayoutSampling(page, {
        tabs: ".clinical-workflow-tabs",
        panel: ".clinical-tab-content",
      });
      await vaccine.click();
      await expect(
        panel.locator(".vaccination-schedule-table tbody tr"),
      ).toHaveCount(30);
      await expect(panel.locator('tr[data-dose-id="dose-0"]')).toHaveAttribute(
        "data-recorded",
        "true",
      );
      await expect(panel).toHaveAttribute("aria-busy", "false");
      const frames = await finishLayoutSampling(page);
      await attachLayoutFrames(testInfo, "vaccination-tab-layout", frames);
      expect(
        Math.max(...frames.map((frame) => Math.abs(frame.y - frames[0].y))),
        "page position throughout vaccination loading",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.max(
          ...frames.map((frame) =>
            Math.abs(frame.anchors.tabs!.top - frames[0].anchors.tabs!.top),
          ),
        ),
        "tab rail position throughout vaccination loading",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.min(...frames.map((frame) => frame.anchors.panel!.height)),
        "the panel keeps its previous height until the full schedule is ready",
      ).toBeGreaterThanOrEqual(frames[0].anchors.panel!.height - 1);
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("clinical tab loading releases cancelled and failed reads", async ({
  page,
}) => {
  await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-intake-layout")).toBeVisible({
    timeout: 15000,
  });
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = false;
  await page.route("**/api/v1/staff/clinical-profiles?**", async (route) => {
    if (fail)
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "Synthetic tab read failed" },
        },
      });
    await gate;
    await route.fallback();
  });
  const tabs = page.locator(".clinical-workflow-tabs");
  const panel = page.locator(".clinical-tab-content");
  try {
    await tabs
      .getByRole("button", { name: "التاريخ المرضى", exact: true })
      .click();
    await expect(panel).toHaveAttribute("aria-busy", "true");
    await tabs
      .getByRole("button", { name: "القياسات والعلامات الحيوية", exact: true })
      .click();
    await expect(page.locator(".clinical-intake-layout")).toBeVisible();
    await expect.poll(() => panel.evaluate((node) => node.inert)).toBe(false);
    await expect(panel).toHaveAttribute("aria-busy", "false");
  } finally {
    release();
  }
  fail = true;
  await tabs
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  await expect(panel.getByRole("alert")).toContainText(
    "Synthetic tab read failed",
  );
  await expect(panel).toHaveAttribute("aria-busy", "false");
  expect(
    await panel.evaluate((element) => (element as HTMLElement).style.minHeight),
  ).toBe("");
});

test("clinical tab loading waits for the growth tab reference request", async ({
  page,
}) => {
  await fixture(page);
  let release = () => {};
  let intercepted = false;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/staff/growth-standards", async (route) => {
    intercepted = true;
    await gate;
    await route.fulfill({
      json: {
        data: {
          value: {
            defaultReference: "who",
            defaultMetric: "weight",
            references: [],
          },
          version: 0,
        },
      },
    });
  });
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-intake-layout")).toBeVisible();
  const tabs = page.locator(".clinical-workflow-tabs");
  const panel = page.locator(".clinical-tab-content");
  await tabs
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  await expect(page.locator(".medical-history-section-history")).toBeVisible();
  const before = await panel.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  try {
    await tabs.getByRole("button", { name: "النمو", exact: true }).click();
    await expect.poll(() => intercepted).toBe(true);
    await expect(panel).toHaveAttribute("aria-busy", "true");
    await expect(
      panel.getByText("جار تحميل البيانات...", { exact: true }),
    ).toHaveCount(0);
    const during = await panel.evaluate(
      (element) => element.getBoundingClientRect().height,
    );
    expect(during).toBeGreaterThanOrEqual(before - 1);
  } finally {
    release();
  }
  await expect(
    panel.getByText("جار تحميل البيانات...", { exact: true }),
  ).toHaveCount(0);
  await expect(panel).toHaveAttribute("aria-busy", "false");
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous medical history shows narrative and configured answers without changing the current visit`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const arabicHistory = "أعراض سابقة مسجلة\nتفاصيل محفوظة بالعربية";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await fixture(page, {
      lang,
      previousVisits: [
        {
          id: "narrative-visit",
          patientId: "p1",
          arrivedAt: "2026-09-10T08:00:00Z",
          status: "completed",
        },
        {
          id: "configured-visit",
          patientId: "p1",
          arrivedAt: "2026-10-10T08:00:00Z",
          status: "completed",
        },
      ],
      summaryRecords: [
        {
          id: "current-history",
          patientId: "p1",
          visitId: "v1",
          kind: "longitudinal_history",
          status: "saved",
          version: 1,
          body: { profile: { medicalHistory: "Current visit history" } },
        },
        {
          id: "narrative-history",
          patientId: "p1",
          visitId: "narrative-visit",
          kind: "longitudinal_history",
          status: "saved",
          createdAt: "2026-10-18T10:00:00Z",
          body: {
            profile: {
              medicalHistory: "Saved previous illness\nSecond history line",
              surgicalHistory: arabicHistory,
              allergyAssessment: "recorded",
              conditionAssessment: "recorded",
              allergies: [
                { name: "Saved allergen", reaction: "Saved reaction" },
              ],
              chronicConditions: [
                {
                  name: "Saved chronic condition",
                  notes: "Saved condition note",
                },
              ],
            },
          },
        },
        {
          id: "configured-history",
          patientId: "p1",
          visitId: "configured-visit",
          kind: "longitudinal_history",
          status: "saved",
          createdAt: "2026-10-18T11:00:00Z",
          body: {
            profile: {
              historyFields: [
                {
                  id: "symptoms",
                  nameAr: "التاريخ المسجل",
                  nameEn: "Recorded history",
                  type: "textarea",
                },
                {
                  id: "count",
                  nameAr: "المرات السابقة",
                  nameEn: "Previous count",
                  type: "number",
                },
                {
                  id: "exposure",
                  nameAr: "تعرض سابق",
                  nameEn: "Previous exposure",
                  type: "checkbox",
                },
                {
                  id: "arabicNotes",
                  nameAr: "ملاحظات بالعربية",
                  nameEn: "Arabic notes",
                  type: "textarea",
                },
              ],
              historyAnswers: {
                symptoms: "Saved configured illness\nSecond configured line",
                count: 0,
                exposure: false,
                arabicNotes: arabicHistory,
              },
            },
          },
        },
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    const current = page.locator(
      '.medical-history-form [name="medicalHistory"]',
    );
    await expect(current).toHaveValue("Current visit history");
    await expect(current).toBeDisabled();
    const history = page.getByRole("region", {
      name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
      exact: true,
    });
    await expect(history.locator(".clinical-history-strip")).toHaveCount(2);
    await expect(history).not.toContainText("Current visit history");
    const narrative = history.locator('[data-visit-id="narrative-visit"]');
    await expect(narrative).not.toContainText("Saved previous illness");
    await expect(narrative).not.toContainText(arabicHistory);
    await expect(narrative.locator("time")).toHaveText("10/09/2026");
    const configured = history.locator('[data-visit-id="configured-visit"]');
    await expect(configured).not.toContainText("Saved configured illness");
    await expect(configured.locator("time")).toHaveText("10/10/2026");
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const first = (await configured.boundingBox())!;
      const second = (await narrative.boundingBox())!;
      if (width === 1440)
        expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
      else expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
      expect(
        await history.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await history.screenshot({
        path: test.info().outputPath(`compact-history-${lang}-${width}.png`),
      });
    }
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    for (const [strip, expected, absent] of [
      [narrative, "Saved previous illness", "Saved configured illness"],
      [configured, "Saved configured illness", "Saved previous illness"],
    ] as const) {
      await strip
        .getByRole("button", {
          name: ar ? "عرض التفاصيل" : "View Details",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(expected);
      await expect(dialog).not.toContainText(absent);
      await expect(dialog).not.toContainText("Current visit history");
      await expect(
        dialog.getByRole("heading", {
          name: ar ? "الحساسية" : "Allergies",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("heading", {
          name: ar ? "الأمراض المزمنة" : "Chronic Conditions",
          exact: true,
        }),
      ).toBeVisible();
      await expect(dialog).not.toContainText(
        ar ? /الحساسية:\s*غير معلوم/ : /Allergies:\s*Unknown/,
      );
      if (expected === "Saved previous illness") {
        await expect(dialog).toContainText("Saved allergen");
        await expect(dialog).toContainText("Saved reaction");
        await expect(dialog).toContainText("Saved chronic condition");
        await expect(dialog).toContainText("Saved condition note");
        await expect(dialog).not.toContainText(
          ar ? /الحساسية:\s*مسجل/ : /Allergies:\s*Recorded/,
        );
        await expect(dialog).not.toContainText(
          ar ? /الأمراض المزمنة:\s*مسجل/ : /Chronic Conditions:\s*Recorded/,
        );
      } else {
        await expect(dialog).toContainText(
          ar ? "المرات السابقة" : "Previous count",
        );
        await expect(dialog).toContainText("0");
        await expect(dialog).toContainText(
          ar ? "تعرض سابق" : "Previous exposure",
        );
        await expect(dialog).toContainText(ar ? "لا" : "No");
      }
      await expect(
        dialog.locator("form,input,textarea,select,[contenteditable=true]"),
      ).toHaveCount(0);
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        const fields = dialog.locator(".medical-history-summary-field");
        await expect(fields).toHaveCount(4);
        const englishValue = fields
          .locator(":scope > p")
          .filter({ hasText: expected });
        const arabicValue = fields
          .locator(":scope > p")
          .filter({ hasText: "أعراض سابقة مسجلة" });
        await expect(englishValue).toHaveAttribute("dir", "auto");
        await expect(englishValue).toHaveCSS("direction", "ltr");
        await expect(arabicValue).toHaveAttribute("dir", "auto");
        await expect(arabicValue).toHaveCSS("direction", "rtl");
        for (const value of [englishValue, arabicValue]) {
          await expect(value).toHaveCSS("text-align", "start");
          await expect(value).toHaveCSS("white-space", "pre-wrap");
          await expect(value.locator("strong")).toHaveCount(0);
        }
        const layout = await fields.evaluateAll((nodes) =>
          nodes.map((field) => {
            const label = field.querySelector(":scope > strong")!;
            const value = field.querySelector(":scope > p")!;
            return {
              labelBottom: label.getBoundingClientRect().bottom,
              valueTop: value.getBoundingClientRect().top,
              fieldBorder: getComputedStyle(field).borderTopWidth,
              valueBorder: getComputedStyle(value).borderTopWidth,
            };
          }),
        );
        for (const field of layout) {
          expect(field.labelBottom).toBeLessThanOrEqual(field.valueTop);
          expect(field.fieldBorder).toBe("0px");
          expect(field.valueBorder).toBe("1px");
        }
        expect(
          await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
        ).toBe(true);
        await englishValue.scrollIntoViewIfNeeded();
        await dialog.screenshot({
          path: test
            .info()
            .outputPath(
              `medical-history-detail-${lang}-${strip === narrative ? "narrative" : "configured"}-${width}.png`,
            ),
        });
      }
      await page.keyboard.press("Escape");
    }
    await expect(current).toHaveValue("Current visit history");
    await history.screenshot({
      path: test.info().outputPath(`previous-medical-history-${lang}.png`),
    });
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} medical history revisions show only the latest saved correction in read-only details`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      previousVisits: [
        {
          id: "history-visit",
          patientId: "p1",
          arrivedAt: "2026-10-10T08:00:00Z",
          status: "completed",
        },
      ],
      summaryRecords: [
        {
          id: "history-latest",
          patientId: "p1",
          visitId: "history-visit",
          kind: "longitudinal_history",
          sourceId: "history-middle",
          status: "saved",
          version: 1,
          createdAt: "2026-10-10T11:00:00Z",
          body: { profile: { familyHistory: "Latest history detail" } },
        },
        {
          id: "history-middle",
          patientId: "p1",
          visitId: "history-visit",
          kind: "longitudinal_history",
          sourceId: "history-original",
          status: "superseded",
          version: 2,
          createdAt: "2026-10-10T10:00:00Z",
          body: { profile: { familyHistory: "Middle history detail" } },
        },
        {
          id: "history-original",
          patientId: "p1",
          visitId: "history-visit",
          kind: "longitudinal_history",
          status: "superseded",
          version: 2,
          createdAt: "2026-10-10T09:00:00Z",
          body: { profile: { familyHistory: "Original history detail" } },
        },
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    const history = page.getByRole("region", {
      name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
    });
    await expect(history.locator(".clinical-history-strip")).toHaveCount(1);
    await expect(history).not.toContainText("Latest history detail");
    await expect(history).not.toContainText("Original history detail");
    await expect(history).not.toContainText("Middle history detail");
    const details = history.getByRole("button", {
      name: ar ? "عرض التفاصيل" : "View Details",
      exact: true,
    });
    await details.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(".clinical-history-detail-record")).toHaveCount(
      1,
    );
    await expect(dialog).toContainText("Latest history detail");
    await expect(dialog).not.toContainText("Middle history detail");
    await expect(dialog).not.toContainText("Original history detail");
    await expect(
      dialog.locator("form,input,textarea,select,[contenteditable=true]"),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(details).toBeFocused();
    await history.screenshot({
      path: test.info().outputPath(`medical-history-one-entry-${lang}.png`),
    });
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous diagnosis history shows complete saved identity and legacy categories`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const category =
      "Saved classification that remains readable with a long diagnosis name";
    const f = await fixture(page, {
      lang,
      diagnosisCatalog: [
        {
          id: "d1",
          nameAr: "اسم جديد",
          nameEn: "Renamed diagnosis",
          code: "NEW",
          category: "Current category",
          enabled: false,
        },
      ],
      previousVisits: ["snapshot", "legacy"].map((id) => ({
        id,
        patientId: "p1",
        status: "completed",
        arrivedAt: "2026-09-10T08:00:00Z",
      })),
      summaryRecords: ["snapshot", "legacy"].map((visitId) => ({
        id: `diagnosis-${visitId}`,
        patientId: "p1",
        visitId,
        kind: "diagnosis",
        status: "saved",
        createdAt: "2026-09-10T09:00:00Z",
        body: {
          diagnosisId: "d1",
          diagnosisType: visitId === "snapshot" ? "final" : "provisional",
          diagnosisNameAr: "اسم التشخيص المسجل قبل تغيير القائمة",
          diagnosisNameEn: "Saved diagnosis name before catalogue changes",
          diagnosisCode: "50581",
          ...(visitId === "snapshot"
            ? {
                diagnosisCategory: category,
                description: "Saved detailed description\nSecond saved line",
              }
            : {}),
        },
      })),
    });
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    const history = page.getByRole("region", {
      name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
    });
    const saved = history.locator('[data-visit-id="snapshot"]');
    const legacy = history.locator('[data-visit-id="legacy"]');
    await expect(saved.locator("time")).toHaveText("10/09/2026");
    await expect(saved).not.toContainText("50581");
    await expect(saved).not.toContainText(category);
    await expect(saved).not.toContainText("Saved detailed description");
    await expect(legacy).not.toContainText("Current category");
    await expect(legacy).not.toContainText("Renamed diagnosis");
    await saved
      .getByRole("button", { name: ar ? "عرض التفاصيل" : "View Details" })
      .click();
    await expect(page.getByRole("dialog")).toContainText(category);
    await expect(page.getByRole("dialog")).toContainText("50581");
    await expect(page.getByRole("dialog")).toContainText(
      "Saved detailed description\nSecond saved line",
    );
    await expect(page.getByRole("dialog")).not.toContainText(
      "Current category",
    );
    const identityOrder = await page
      .getByRole("dialog")
      .locator(".clinical-summary-diagnosis-details dd")
      .nth(1)
      .evaluate((element) => {
        const bounds = (text: string) => {
          const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
          );
          while (walker.nextNode()) {
            const node = walker.currentNode;
            const index = node.textContent?.indexOf(text) ?? -1;
            if (index < 0) continue;
            const range = document.createRange();
            range.setStart(node, index);
            range.setEnd(node, index + text.length);
            const rect = range.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top };
          }
          throw Error(`Missing diagnosis segment: ${text}`);
        };
        return { code: bounds("50581"), separator: bounds("·") };
      });
    if (ar)
      expect(identityOrder.code.right).toBeLessThanOrEqual(
        identityOrder.separator.left + 1,
      );
    else
      expect(identityOrder.separator.right).toBeLessThanOrEqual(
        identityOrder.code.left + 1,
      );
    await page.getByRole("dialog").screenshot({
      path: test.info().outputPath(`diagnosis-direction-${lang}.png`),
    });
    await page.keyboard.press("Escape");
    await legacy
      .getByRole("button", { name: ar ? "عرض التفاصيل" : "View Details" })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Current category");
    await expect(page.getByRole("dialog")).toContainText(
      ar ? "مبدئى" : "Provisional",
    );
    await expect(page.getByRole("dialog")).not.toContainText(
      "Renamed diagnosis",
    );
    await page.keyboard.press("Escape");
    await history.screenshot({
      path: test.info().outputPath(`complete-diagnosis-${lang}.png`),
    });
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

test("previous visit diagnosis strips group visits and open immutable full details", async ({
  page,
}) => {
  const prior = (
    id: string,
    visitId: string,
    description: string,
    extra = {},
  ) => ({
    id,
    patientId: "p1",
    visitId,
    kind: "diagnosis",
    status: "saved",
    version: 1,
    createdAt: "2026-10-10T09:00:00Z",
    body: {
      diagnosisType: "final",
      diagnosisNameAr: "تشخيص سابق",
      diagnosisNameEn: "Previous diagnosis",
      description,
    },
    ...extra,
  });
  const f = await fixture(page, {
    lang: "en",
    savedEncounters: true,
    previousVisits: [
      {
        id: "previous-1",
        patientId: "p1",
        arrivedAt: "2026-10-10T08:00:00Z",
        status: "completed",
      },
      {
        id: "previous-2",
        patientId: "p1",
        arrivedAt: "2026-09-10T08:00:00Z",
        status: "completed",
      },
    ],
    summaryRecords: [
      prior("old-1", "previous-1", "Full first diagnosis", {
        sourceId: "old-revision",
      }),
      prior(
        "old-revision",
        "previous-1",
        "Original diagnosis before correction",
        { status: "superseded" },
      ),
      prior("old-2", "previous-2", "Full second diagnosis"),
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "Diagnosis", exact: true }).click();
  const form = page.locator(".encounter-card form");
  await expect(form).toHaveCount(1);
  await page
    .locator(".encounter-card")
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await form
    .getByRole("textbox", { name: "Detailed Description", exact: true })
    .fill("Unsaved current diagnosis");
  const history = page.getByRole("region", {
    name: "Data from Previous Visits",
  });
  await expect(history.locator(".clinical-history-strip")).toHaveCount(2);
  await expect(history).toContainText("10/10/2026");
  await expect(history).not.toContainText("Test diagnosis");
  const trigger = history
    .locator('.clinical-history-strip[data-visit-id="previous-1"]')
    .getByRole("button", { name: "View Details", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Full first diagnosis");
  await expect(dialog).not.toContainText(
    "Original diagnosis before correction",
  );
  await expect(dialog.locator(".clinical-history-detail-record")).toHaveCount(
    1,
  );
  await expect(dialog).not.toContainText("Full second diagnosis");
  await expect(
    dialog.locator("form, input, textarea, select, [contenteditable=true]"),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(
    form.getByRole("textbox", { name: "Detailed Description", exact: true }),
  ).toHaveValue("Unsaved current diagnosis");
  expect(f.writes).toEqual([]);
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await expect(
    page.locator('.clinical-room-list [data-visit-id="v2"]'),
  ).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
  await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
    "aria-busy",
    "false",
    { timeout: 15000 },
  );
  await expect(history.locator(".clinical-history-strip")).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} previous diagnosis details include only the selected visit complaint at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const complaint = ar
        ? "حرارة وسعال\nمنذ ثلاثة أيام"
        : "Fever and cough\nFor three days";
      await page.setViewportSize({ width, height: 900 });
      const f = await fixture(page, {
        lang,
        chiefComplaint: "Current visit complaint must stay separate",
        previousVisits: [
          {
            id: "previous-diagnosis",
            patientId: "p1",
            arrivedAt: "2026-09-10T08:00:00Z",
            chiefComplaint: complaint,
            status: "completed",
          },
          {
            id: "previous-empty-complaint",
            patientId: "p1",
            arrivedAt: "2026-08-10T08:00:00Z",
            chiefComplaint: "",
            status: "completed",
          },
        ],
        summaryRecords: ["previous-diagnosis", "previous-empty-complaint"].map(
          (visitId) => ({
            id: `diagnosis-${visitId}`,
            patientId: "p1",
            visitId,
            kind: "diagnosis",
            status: "saved",
            createdAt: "2026-09-11T09:00:00Z",
            body: {
              diagnosisType: "final",
              diagnosisNameAr: "تشخيص سابق",
              diagnosisNameEn: "Previous diagnosis",
              description: "Recorded diagnosis details\nSecond line",
            },
          }),
        ),
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", {
          name: ar ? "التشخيص" : "Diagnosis",
          exact: true,
        })
        .click();
      const history = page.getByRole("region", {
        name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
      });
      await history
        .locator('[data-visit-id="previous-diagnosis"]')
        .getByRole("button")
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(complaint);
      await expect(dialog).not.toContainText(
        "Current visit complaint must stay separate",
      );
      await expect(dialog.locator("dt")).toHaveText(
        ar
          ? ["نوع التشخيص", "التشخيص", "الوصف التفصيلي"]
          : ["Diagnosis Type", "Recorded Diagnosis", "Detailed Description"],
      );
      await expect(dialog.locator("dd")).toHaveText([
        ar ? "نهائى" : "Final",
        ar ? "تشخيص سابق" : "Previous diagnosis",
        "Recorded diagnosis details\nSecond line",
      ]);
      await expect(dialog.locator(".clinical-summary-full-text")).toHaveCSS(
        "white-space",
        "pre-wrap",
      );
      await expect(dialog.locator(".modal-subtitle")).toBeVisible();
      await expect(dialog.locator("form, input, textarea, select")).toHaveCount(
        0,
      );
      expect(
        await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await dialog.screenshot({
        path: test.info().outputPath(`previous-diagnosis-${lang}-${width}.png`),
      });
      await page.keyboard.press("Escape");
      await history
        .locator('[data-visit-id="previous-empty-complaint"]')
        .getByRole("button")
        .click();
      await expect(dialog).toContainText(
        ar
          ? "لم تُسجل شكوى لهذه الزيارة."
          : "A complaint has not been recorded for this visit.",
      );
      await expect(dialog).not.toContainText(complaint);
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} historical measurement details match the current dialog without a date badge at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const visitDate = "2026-09-10T09:45:00Z";
      const measuredAt = "2026-09-11T09:45:00Z";
      await page.setViewportSize({ width, height: 900 });
      const f = await fixture(page, {
        lang,
        fullIntake: true,
        previousVisits: [
          {
            id: "previous",
            patientId: "p1",
            arrivedAt: visitDate,
            status: "completed",
            observations: {
              weight: { value: 20, unit: "kg", measuredAt },
              height: { value: 80, unit: "cm", posture: "recumbent" },
              note: {
                value: "Line A\nLine B",
                type: "textarea",
                nameAr: "ملاحظة قياس",
                nameEn: "Measurement note",
              },
            },
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').focus();
      await page.keyboard.press("Enter");
      const dialogPresentation = () =>
        page.getByRole("dialog").evaluate((element) => {
          const properties = (selector: string, keys: string[]) => {
            const css = getComputedStyle(element.querySelector(selector)!);
            return keys.map((key) => css.getPropertyValue(key));
          };
          return {
            width: element.getBoundingClientRect().width,
            radius: getComputedStyle(element).borderRadius,
            heading: properties(".modal-heading", [
              "padding",
              "border-top-width",
            ]),
            title: properties(".modal-heading h2", [
              "font-size",
              "line-height",
            ]),
            content: properties(".modal-content", [
              "padding",
              "background-color",
            ]),
            card: properties(".clinical-measurement-detail", [
              "padding",
              "border-radius",
              "background-color",
            ]),
          };
        });
      await page
        .locator(".clinical-measurements")
        .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
        .click();
      const reference = await dialogPresentation();
      await page.keyboard.press("Escape");
      const history = page.getByRole("region", {
        name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
      });
      const strip = history.locator('[data-visit-id="previous"]');
      await expect(strip.locator("time")).toHaveText("10/09/2026");
      await expect(strip).not.toContainText("12:45");
      const timestampBox = (await strip.locator("time").boundingBox())!;
      const buttonBox = (await strip.getByRole("button").boundingBox())!;
      expect(
        buttonBox.y >= timestampBox.y + timestampBox.height ||
          timestampBox.y >= buttonBox.y + buttonBox.height ||
          (ar
            ? timestampBox.x >= buttonBox.x + buttonBox.width
            : buttonBox.x >= timestampBox.x + timestampBox.width),
      ).toBe(true);
      await strip.screenshot({
        path: test.info().outputPath("localized-history-strip.png"),
      });
      await strip
        .getByRole("button", { name: ar ? "عرض التفاصيل" : "View Details" })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".clinical-measurement-detail")).toHaveCount(
        3,
      );
      expect(await dialogPresentation()).toEqual(reference);
      await expect(dialog.locator(".modal-subtitle")).toBeVisible();
      await expect(
        dialog.getByRole("img", {
          name: ar ? "وضع قياس الطول: مستلقي" : "Height Posture: Recumbent",
          exact: true,
        }),
      ).toHaveCount(1);
      await expect(dialog.locator("dd .localized-date-time")).toHaveCount(0);
      const note = dialog
        .locator(".clinical-measurement-details dd > bdi")
        .filter({ hasText: "Line A" });
      const renderedLines = await note.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set(
          Array.from(range.getClientRects()).map((rect) => rect.top),
        ).size;
      });
      expect(renderedLines).toBeGreaterThanOrEqual(2);
      await expect(dialog).not.toContainText(ar ? "للعرض فقط" : "Read Only");
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await dialog.screenshot({
        path: test.info().outputPath("localized-measurements.png"),
      });
      await page.keyboard.press("Escape");
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} historical record strips keep the visit date after section saves and revisions`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      previousVisits: [
        {
          id: "previous",
          patientId: "p1",
          arrivedAt: "2026-09-10T09:45:00Z",
          status: "completed",
        },
      ],
      summaryRecords: [
        {
          id: "old-plan",
          patientId: "p1",
          visitId: "previous",
          kind: "treatment_plan",
          status: "superseded",
          createdAt: "2026-09-10T09:46:00Z",
          body: { instructions: "Original plan" },
        },
        {
          id: "new-plan",
          sourceId: "old-plan",
          patientId: "p1",
          visitId: "previous",
          kind: "treatment_plan",
          status: "saved",
          createdAt: "2026-09-11T10:12:00Z",
          body: { instructions: "Updated plan\nSecond line" },
        },
        {
          id: "followup",
          patientId: "p1",
          visitId: "previous",
          kind: "followup",
          status: "saved",
          createdAt: "2026-09-12T10:20:00Z",
          body: { type: "review", targetDate: "2026-09-17" },
        },
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').focus();
    await page.keyboard.press("Enter");
    for (const tab of [
      ar ? "خطة العلاج" : "Treatment Plan",
      ar ? "متابعة" : "Follow-Up",
    ]) {
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", { name: tab, exact: true })
        .focus();
      await page.keyboard.press("Enter");
      const history = page.getByRole("region", {
        name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
      });
      await expect(
        history.locator(".clinical-history-date time"),
      ).toHaveAttribute("datetime", "2026-09-10T09:45:00Z");
      await history
        .getByRole("button", { name: ar ? "عرض التفاصيل" : "View Details" })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".modal-subtitle")).toBeVisible();
      await expect(dialog).not.toContainText(
        ar ? "بيانات الزيارة السابقة" : "Previous visit data",
      );
      await expect(
        dialog.getByText(ar ? "المرفقات" : "Attachments", { exact: true }),
      ).toHaveCount(0);
      if (tab === (ar ? "خطة العلاج" : "Treatment Plan")) {
        await expect(
          dialog.getByRole("heading", { name: tab, exact: true }),
        ).toBeVisible();
        await expect(
          dialog.locator(".clinical-history-detail-record"),
        ).toHaveCount(1);
        await expect(dialog).not.toContainText("Original plan");
        await expect(
          dialog.getByText("Updated plan\nSecond line", { exact: true }),
        ).toHaveCount(1);
        await expect(
          dialog.locator("[data-record-field=instructions] > strong"),
        ).toHaveCount(0);
        await expect(dialog.locator("time")).toHaveCount(0);
        for (const width of [390, 1440]) {
          await page.setViewportSize({ width, height: 1000 });
          await dialog.screenshot({
            path: test
              .info()
              .outputPath(`latest-treatment-plan-${lang}-${width}.png`),
          });
        }
      }
      await page.keyboard.press("Escape");
    }
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} historical requested tests keep their visit date and show only static request metadata`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      previousVisits: [
        {
          id: "previous",
          patientId: "p1",
          arrivedAt: "2026-09-10T08:00:00Z",
          status: "completed",
        },
      ],
      summaryRecords: [
        {
          id: "result",
          patientId: "p1",
          visitId: "previous",
          kind: "test_result",
          status: "superseded",
          createdAt: "2026-09-10T10:05:00Z",
          body: {
            testOrderId: "historical-order",
            result: { text: "First result" },
          },
        },
        {
          id: "corrected-result",
          sourceId: "result",
          patientId: "p1",
          visitId: "previous",
          kind: "test_result",
          status: "saved",
          createdAt: "2026-09-11T10:25:00Z",
          body: {
            testOrderId: "historical-order",
            result: { text: "Corrected result" },
          },
        },
      ],
    });
    f.orders.push({
      id: "historical-order",
      patientId: "p1",
      visitId: "previous",
      name: "Historical blood count",
      category: "imaging",
      instructions: "Previous request notes",
      status: "resulted",
      version: 3,
      createdAt: "2026-09-10T09:05:00Z",
      result: { text: "Corrected result" },
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').focus();
    await page.keyboard.press("Enter");
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    const history = page.getByRole("region", {
      name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
    });
    const strip = history.locator('[data-visit-id="previous"]');
    await expect(strip.locator("time")).toHaveAttribute(
      "datetime",
      "2026-09-10T08:00:00Z",
    );
    await strip
      .getByRole("button", { name: ar ? "عرض التفاصيل" : "View Details" })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(".modal-subtitle")).toBeVisible();
    await expect(dialog).not.toContainText(
      ar ? "بيانات الزيارة السابقة" : "Previous visit data",
    );
    const requested = dialog.getByRole("region", {
      name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
      exact: true,
    });
    const testStrip = requested.locator(".clinical-history-test-request");
    await expect(testStrip).toHaveCount(1);
    await expect(
      testStrip.getByRole("heading", { name: "Historical blood count" }),
    ).toBeVisible();
    await expect(testStrip.locator("dt")).toHaveText(
      ar ? ["الفئة:", "ملاحظات:"] : ["Category:", "Notes:"],
    );
    await expect(testStrip.locator("dd")).toHaveText([
      ar ? "أشعة" : "Imaging",
      "Previous request notes",
    ]);
    await expect(
      dialog.getByText("Corrected result", { exact: true }),
    ).toHaveCount(0);
    await expect(
      requested.locator(
        "details, summary, button, time, .clinical-history-test-status",
      ),
    ).toHaveCount(0);
    await expect(dialog.locator(".clinical-history-detail-record")).toHaveCount(
      1,
    );
    await expect(
      dialog.getByText(ar ? "المرفقات" : "Attachments", { exact: true }),
    ).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(testStrip).toBeVisible();
      expect(
        await testStrip.evaluate(
          (node) => node.scrollWidth <= node.clientWidth,
        ),
      ).toBe(true);
      await dialog.screenshot({
        path: test
          .info()
          .outputPath(`requested-test-strip-${lang}-${width}.png`),
      });
    }
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} historical details contain long narratives and prescription tables at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const instructionsText =
        width === 390
          ? "3 أشهر متابعة\n3 months follow-up"
          : "3 months follow-up\n3 أشهر متابعة";
      await page.setViewportSize({ width, height: 850 });
      const f = await fixture(page, {
        lang,
        previousVisits: [
          {
            id: "previous",
            patientId: "p1",
            arrivedAt: "2026-09-10T08:00:00Z",
            status: "completed",
          },
        ],
        summaryRecords: [
          {
            id: "long-diagnosis",
            patientId: "p1",
            visitId: "previous",
            kind: "diagnosis",
            status: "saved",
            createdAt: "2026-09-10T09:15:00Z",
            body: {
              diagnosisType: "final",
              diagnosisNameAr: "تشخيص سابق",
              diagnosisNameEn: "Previous diagnosis",
              description:
                (ar
                  ? "تفاصيل التشخيص والملاحظات المسجلة للمريض. "
                  : "Saved diagnosis details and patient observations. "
                ).repeat(90) +
                "\n" +
                "long-recorded-word".repeat(35) +
                "\nNarrative end",
            },
          },
          {
            id: "long-prescription",
            patientId: "p1",
            visitId: "previous",
            kind: "prescription",
            status: "saved",
            createdAt: "2026-09-10T09:25:00Z",
            body: {
              medicines: Array.from({ length: 12 }, (_, i) => ({
                nameAr: `دواء ${i + 1}`,
                nameEn: `Medicine ${i + 1}`,
                ...(i === 11
                  ? { amount: 5, unit: "ml", schedule: "Twice daily" }
                  : {
                      doseNameAr: "نص الجرعة المحفوظة. ".repeat(4).trim(),
                      doseNameEn: "Saved dose description. ".repeat(4).trim(),
                    }),
              })),
              instructions: instructionsText,
            },
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').focus();
      await page.keyboard.press("Enter");
      for (const [tab, end, name] of [
        [ar ? "التشخيص" : "Diagnosis", "Narrative end", "diagnosis"],
        [ar ? "الروشتة" : "Prescription", instructionsText, "prescription"],
      ]) {
        await page
          .locator(".clinical-workflow-tabs")
          .getByRole("button", { name: tab, exact: true })
          .focus();
        await page.keyboard.press("Enter");
        const history = page.getByRole("region", {
          name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
        });
        const trigger = history.getByRole("button", {
          name: ar ? "عرض التفاصيل" : "View Details",
        });
        await trigger.click();
        const dialog = page.getByRole("dialog");
        const content = dialog.locator(".modal-content");
        await expect(dialog).toContainText(end);
        if (name === "prescription") {
          await expect(dialog).toHaveAccessibleName(
            ar ? "الروشتة" : "Prescription",
          );
          await expect(dialog.getByRole("columnheader")).toHaveText(
            ar ? ["الدواء", "الجرعة"] : ["Medicine", "Dose"],
          );
          await expect(
            dialog.locator("tbody tr").first().locator("td"),
          ).toHaveText([
            ar ? "دواء 1" : "Medicine 1",
            (ar ? "نص الجرعة المحفوظة. " : "Saved dose description. ")
              .repeat(4)
              .trim(),
          ]);
          await expect(
            dialog.locator("tbody tr").last().locator("td"),
          ).toHaveText([
            ar ? "دواء 12" : "Medicine 12",
            "5 · ml · Twice daily",
          ]);
          const instructions = dialog.locator(".prescription-instructions");
          await expect(instructions.locator("dt")).toHaveText(
            ar ? "التعليمات" : "Instructions",
          );
          await expect(instructions.locator("dd")).toHaveText(instructionsText);
          await expect(instructions.locator("dt")).toHaveCSS(
            "direction",
            ar ? "rtl" : "ltr",
          );
          await expect(instructions.locator("dd")).toHaveCSS(
            "direction",
            width === 390 ? "rtl" : "ltr",
          );
          await expect(instructions.locator("dd")).toHaveCSS(
            "text-align",
            "start",
          );
          const paragraphs = await instructions.locator("dd").evaluate((el) => {
            const text = el.firstChild!;
            const css = getComputedStyle(el);
            const box = el.getBoundingClientRect();
            const left =
              box.left +
              parseFloat(css.borderLeftWidth) +
              parseFloat(css.paddingLeft);
            const right =
              box.right -
              parseFloat(css.borderRightWidth) -
              parseFloat(css.paddingRight);
            let offset = 0;
            return (el.textContent || "").split("\n").map((line) => {
              const range = document.createRange();
              range.setStart(text, offset);
              range.setEnd(text, offset + line.length);
              offset += line.length + 1;
              const rect = range.getBoundingClientRect();
              return {
                arabic: /[\u0600-\u06ff]/.test(line),
                leftGap: Math.abs(rect.left - left),
                rightGap: Math.abs(rect.right - right),
              };
            });
          });
          for (const paragraph of paragraphs)
            expect(
              paragraph.arabic ? paragraph.rightGap : paragraph.leftGap,
            ).toBeLessThan(2);
          await expect(instructions.locator("dd")).toHaveCSS(
            "border-style",
            "solid",
          );
          const label = (await instructions.locator("dt").boundingBox())!;
          const field = (await instructions.locator("dd").boundingBox())!;
          expect(field.y).toBeGreaterThanOrEqual(label.y + label.height);
          await instructions.screenshot({
            path: test.info().outputPath("prescription-instructions.png"),
          });
        }
        await expect(dialog).not.toContainText(ar ? "للعرض فقط" : "Read Only");
        await expect(dialog).not.toContainText(
          ar ? "آخر تسجيل للبيانات" : "Latest recording",
        );
        await expect(dialog.locator("form,input,textarea,select")).toHaveCount(
          0,
        );
        await expect(
          dialog.getByText(ar ? "المرفقات" : "Attachments", { exact: true }),
        ).toHaveCount(0);
        expect(
          await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
        expect(
          await content.evaluate((el) => el.scrollHeight > el.clientHeight),
        ).toBe(true);
        await content.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await expect(
          dialog.getByRole("button", {
            name: ar ? "إغلاق" : "Close",
            exact: true,
          }),
        ).toBeInViewport();
        await expect(
          dialog.getByRole("button", { name: ar ? "تم" : "Done", exact: true }),
        ).toBeInViewport();
        if (name === "prescription") {
          const table = dialog.getByRole("region", {
            name: ar ? "أدوية الروشتة" : "Prescription Medicines",
          });
          await table.focus();
          await expect(table).toBeFocused();
          expect(
            await table.evaluate((el) => el.scrollWidth > el.clientWidth),
          ).toBe(false);
        }
        await content.evaluate((el) => {
          el.scrollTop = 0;
        });
        await dialog.screenshot({
          path: test.info().outputPath(`history-detail-${name}.png`),
        });
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
      }
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

for (const width of [390, 1440])
  test(`every doctor examination tab shows compact previous visit dates with read-only details at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    let recordingMinute = 0;
    const make = (kind: string, body: any) => ({
      id: `history-${kind}`,
      patientId: "p1",
      visitId: "previous",
      kind,
      status: "saved",
      createdAt: `2026-09-10T09:${String((recordingMinute += 5)).padStart(2, "0")}:00Z`,
      signedAt: "2026-09-11T08:00:00Z",
      body,
    });
    const f = await fixture(page, {
      previousVisits: [
        {
          id: "previous",
          patientId: "p1",
          arrivedAt: "2026-09-10T08:00:00Z",
          status: "completed",
          chiefComplaint: "شكوى سابقة",
          observations: {
            weight: {
              value: 16,
              unit: "kg",
              measuredAt: "2026-09-10T09:01:00Z",
            },
            temperature: {
              value: 37,
              unit: "°C",
              measuredAt: "2026-09-10T09:03:00Z",
            },
          },
          observationHistory: [
            {
              observations: {
                weight: {
                  value: 16,
                  unit: "kg",
                  measuredAt: "2026-09-10T09:01:00Z",
                },
                temperature: {
                  value: 36,
                  unit: "°C",
                  measuredAt: "2026-09-10T09:02:00Z",
                },
              },
              createdAt: "2026-09-10T09:04:00Z",
            },
          ],
        },
      ],
      summaryRecords: [
        make("longitudinal_history", {
          profile: {
            allergies: [{ name: "حساسية سابقة" }],
            chronicConditions: [],
          },
        }),
        make("medical_examination", {
          fields: [
            { id: "chest", nameAr: "الصدر", nameEn: "Chest", type: "textarea" },
            { id: "heart", nameAr: "القلب", nameEn: "Heart", type: "checkbox" },
            { id: "score", nameAr: "التقييم", nameEn: "Score", type: "number" },
            {
              id: "notes",
              nameAr: "الملاحظات",
              nameEn: "Notes",
              type: "textarea",
            },
          ],
          answers: {
            chest: "فحص سابق\nتفاصيل الفحص المسجلة",
            heart: false,
            score: 0,
            notes: "Previous examination\nSaved notes",
          },
        }),
        make("diagnosis", {
          diagnosisNameAr: "تشخيص سابق",
          description: "تفاصيل التشخيص السابق",
        }),
        make("treatment_plan", { instructions: "خطة سابقة" }),
        make("prescription", {
          medicines: [
            { name: "دواء سابق", amount: 5, unit: "ml", schedule: "يوميا" },
          ],
        }),
        make("vaccination_history", {
          vaccineName: "تطعيم سابق",
          administeredDate: "2026-09-10",
        }),
        make("followup", {
          targetDate: "2026-09-17",
          instructions: "متابعة سابقة",
          type: "review",
          typeNameAr: "إعادة الكشف",
          typeNameEn: "Review visit",
          notes: "ملاحظات المتابعة السابقة\nالسطر الثاني",
        }),
        make("external_test_result", {
          name: "فحص خارجي سابق",
          result: { text: "نتيجة سابقة" },
        }),
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    let detailIndex = 0;
    const fieldPresentation = (field: Element) => {
      const style = (node: Element, properties: string[]) => {
        const computed = getComputedStyle(node);
        return Object.fromEntries(
          properties.map((property) => [
            property,
            computed.getPropertyValue(property),
          ]),
        );
      };
      return {
        field: style(field, [
          "display",
          "flex-direction",
          "align-items",
          "gap",
          "padding",
          "border-width",
          "border-radius",
          "background-color",
        ]),
        label: style(field.querySelector("strong")!, [
          "color",
          "font-size",
          "font-weight",
          "line-height",
          "text-align",
        ]),
        value: style(field.querySelector("p")!, [
          "padding",
          "border-width",
          "border-style",
          "border-radius",
          "background-color",
          "color",
          "font-size",
          "font-weight",
          "line-height",
          "text-align",
          "white-space",
          "overflow-wrap",
          "unicode-bidi",
        ]),
      };
    };
    let examinationPresentation:
      ReturnType<typeof fieldPresentation> | undefined;
    let examinationColumns = 0;
    for (const [tab, detail] of [
      ["القياسات والعلامات الحيوية", "16 كيلوجرام"],
      ["التاريخ المرضى", "حساسية سابقة"],
      ["الفحص الطبى", "فحص سابق"],
      ["التشخيص", "تفاصيل التشخيص السابق"],
      ["خطة العلاج", "خطة سابقة"],
      ["النمو", "16 كيلوجرام"],
      ["الروشتة", "دواء سابق"],
      ["التطعيم", "تطعيم سابق"],
      ["متابعة", "متابعة سابقة"],
      ["الفحوصات", "نتيجة سابقة"],
    ]) {
      const tabButton = page
        .getByRole("navigation", { name: "أقسام رعاية المريض" })
        .getByRole("button", { name: tab, exact: true });
      await tabButton.click();
      await expect(tabButton).toHaveAttribute("aria-pressed", "true", {
        timeout: 30000,
      });
      await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
        "aria-busy",
        "false",
        { timeout: 30000 },
      );
      const history = page.getByRole("region", {
        name: "بيانات الزيارات السابقة",
      });
      if (tab === "النمو") {
        await expect(history).toHaveCount(0);
        await expect(page.locator(".growth-panel")).toBeVisible();
        continue;
      }
      if (tab === "التطعيم") {
        await expect(history).toHaveCount(0);
        await expect(
          page.locator(".vaccination-patient-schedule"),
        ).toBeVisible();
        continue;
      }
      await expect(history).not.toContainText("للعرض فقط");
      const strip = history
        .locator(".clinical-history-strip")
        .filter({ hasText: "10/09/2026" });
      await expect(strip.locator("time")).toHaveText("10/09/2026");
      await expect(strip).toHaveText("10/09/2026عرض التفاصيل");
      await expect(strip.locator("dl, .record-body")).toHaveCount(0);
      await expect(strip).not.toContainText(
        tab === "الفحوصات" ? "فحص خارجي سابق" : detail,
      );
      expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(50);
      await history.screenshot({
        path: testInfo.outputPath(`previous-strip-${detailIndex}.png`),
      });
      if (tab === "متابعة") {
        await history.screenshot({
          path: testInfo.outputPath("previous-followup-strip.png"),
        });
      }
      await strip
        .getByRole("button", { name: "عرض التفاصيل", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".modal-title-icon")).toHaveCount(0);
      if (tab === "الفحوصات") {
        await dialog.screenshot({
          path: testInfo.outputPath("historical-test-collapsed.png"),
        });
        await dialog
          .locator(".external-result-card .visit-result-heading")
          .click();
        await expect(dialog.getByText(detail, { exact: true })).toBeVisible();
      }
      await expect(dialog).toContainText(detail);
      await expect(dialog.locator(".modal-subtitle")).toBeVisible();
      await expect(dialog).not.toContainText("بيانات الزيارة السابقة");
      await expect(dialog.getByText("المرفقات", { exact: true })).toHaveCount(
        tab === "الفحوصات" ? 1 : 0,
      );
      await expect(dialog).not.toContainText("للعرض فقط");
      await expect(dialog).not.toContainText("وقت التوثيق");
      await expect(dialog).not.toContainText("تاريخ الاعتماد");
      await expect(
        dialog.locator(".clinical-history-detail-record > header .badge"),
      ).toHaveCount(0);
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      if (tab === "الفحص الطبى") {
        const fields = dialog.locator(".examination-saved-fields");
        examinationPresentation = await fields
          .locator(":scope > div")
          .first()
          .evaluate(fieldPresentation);
        examinationColumns = await fields.evaluate(
          (node) =>
            getComputedStyle(node).gridTemplateColumns.split(" ").length,
        );
      }
      if (tab === "متابعة") {
        await expect(strip.locator(":scope > p")).toHaveCount(0);
        await expect(dialog).toContainText("نوع الزيارة");
        await expect(dialog).toContainText("إعادة الكشف");
        await expect(
          dialog.locator('[data-record-field="notes"]'),
        ).toContainText("ملاحظات المتابعة السابقة\nالسطر الثاني");
        await expect(dialog).not.toContainText("typeNameAr");
        const fields = dialog.locator(".record-body > [data-record-field]");
        expect(examinationPresentation).toBeDefined();
        await expect(fields).toHaveCount(4);
        for (const field of await fields.all()) {
          expect(await field.evaluate(fieldPresentation)).toEqual(
            examinationPresentation,
          );
          const label = (await field.locator(":scope > strong").boundingBox())!;
          const value = (await field.locator(":scope > p").boundingBox())!;
          expect(value.y).toBeGreaterThanOrEqual(label.y + label.height);
        }
        const container = dialog.locator(".record-body");
        expect(
          await container.evaluate(
            (node) =>
              getComputedStyle(node).gridTemplateColumns.split(" ").length,
          ),
        ).toBe(examinationColumns);
        expect(
          (await dialog.locator('[data-record-field="notes"]').boundingBox())!
            .width,
        ).toBeCloseTo((await container.boundingBox())!.width, 0);
        await dialog.screenshot({
          path: testInfo.outputPath("previous-followup-details.png"),
        });
      }
      await expect(
        dialog.locator("form, input, textarea, select, [contenteditable=true]"),
      ).toHaveCount(0);
      await dialog.screenshot({
        path: testInfo.outputPath(`history-detail-tab-${detailIndex++}.png`),
      });
      if (tab === "التشخيص")
        await dialog.screenshot({
          path: testInfo.outputPath("previous-diagnosis-details.png"),
        });
      await dialog.getByRole("button", { name: "إغلاق", exact: true }).click();
      if (tab === "التشخيص") {
        await history.screenshot({
          path: testInfo.outputPath("previous-diagnosis-strips.png"),
        });
        await page.setViewportSize({ width: 390, height: 844 });
        await history.screenshot({
          path: testInfo.outputPath("previous-diagnosis-mobile.png"),
        });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        await page.setViewportSize({ width, height: 1000 });
      }
    }
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

test("previous follow-up details keep the notes field when the visit recorded none", async ({
  page,
}, testInfo) => {
  const f = await fixture(page, {
    previousVisits: [
      {
        id: "previous",
        patientId: "p1",
        arrivedAt: "2026-09-10T08:00:00Z",
        status: "completed",
        chiefComplaint: "شكوى سابقة",
      },
    ],
    summaryRecords: [
      {
        id: "history-followup",
        patientId: "p1",
        visitId: "previous",
        kind: "followup",
        status: "saved",
        createdAt: "2026-09-10T09:05:00Z",
        body: {
          targetDate: "2026-09-17",
          type: "review",
          typeNameAr: "إعادة الكشف",
          typeNameEn: "Review visit",
        },
      },
      {
        id: "history-followup-notes",
        patientId: "p1",
        visitId: "previous",
        kind: "followup",
        status: "saved",
        createdAt: "2026-09-10T09:10:00Z",
        body: {
          targetDate: "2026-09-24",
          type: "consult",
          typeNameAr: "كشف",
          typeNameEn: "Consultation",
          notes: "ملاحظات محفوظة\nالسطر الثاني",
        },
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const followupTab = page
    .getByRole("navigation", { name: "أقسام رعاية المريض" })
    .getByRole("button", { name: "متابعة", exact: true });
  await followupTab.click();
  await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
    "aria-busy",
    "false",
    { timeout: 30000 },
  );
  const history = page.getByRole("region", {
    name: "بيانات الزيارات السابقة",
  });
  await history
    .getByRole("button", { name: "عرض التفاصيل", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog
      .locator('[data-record-field="type"]')
      .filter({ hasText: "إعادة الكشف" }),
  ).toHaveCount(1);
  await expect(dialog.locator('[data-record-field="targetDate"]')).toHaveCount(
    2,
  );
  const notes = dialog.locator('[data-record-field="notes"]');
  await expect(notes).toHaveCount(2);
  await expect(notes.locator(":scope > strong").first()).toHaveText("ملاحظات");
  const emptyNotes = notes.filter({ hasText: "—" });
  await expect(emptyNotes).toHaveCount(1);
  await expect(emptyNotes.locator(":scope > p")).toHaveText("—");
  await expect(notes.filter({ hasText: "ملاحظات محفوظة" })).toContainText(
    "ملاحظات محفوظة\nالسطر الثاني",
  );
  await dialog.screenshot({
    path: testInfo.outputPath("previous-followup-notes-field.png"),
  });
  await dialog.getByRole("button", { name: "إغلاق", exact: true }).click();
  expect(f.writes).toEqual([]);
  expect(f.runtimeErrors).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const sameTime of [false, true])
    test(`medical history strips isolate each visit on matching dates${sameTime ? " and times" : ""} in ${lang}`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const f = await fixture(page, {
        lang,
        previousVisits: [
          {
            id: "morning",
            patientId: "p1",
            arrivedAt: "2026-09-10T08:00:00Z",
            status: "completed",
          },
          {
            id: "evening",
            patientId: "p1",
            arrivedAt: sameTime
              ? "2026-09-10T08:00:00Z"
              : "2026-09-10T16:00:00Z",
            status: "completed",
          },
        ],
        summaryRecords: [
          {
            id: "morning-history",
            patientId: "p1",
            visitId: "morning",
            kind: "longitudinal_history",
            status: "saved",
            createdAt: sameTime
              ? "2026-09-10T17:00:00Z"
              : "2026-09-10T08:15:00Z",
            body: { profile: { familyHistory: "Morning visit history" } },
          },
          {
            id: "evening-history",
            patientId: "p1",
            visitId: "evening",
            kind: "longitudinal_history",
            status: "saved",
            createdAt: "2026-09-10T17:00:00Z",
            body: { profile: { familyHistory: "Evening visit history" } },
          },
          {
            id: "unlinked-history",
            patientId: "p1",
            kind: "longitudinal_history",
            status: "saved",
            createdAt: "2026-09-10T17:00:00Z",
            body: { profile: { familyHistory: "Unlinked history" } },
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .getByRole("button", {
          name: ar ? "التاريخ المرضى" : "Medical History",
          exact: true,
        })
        .click();
      const visits = page.getByRole("region", {
        name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
        exact: true,
      });
      await expect(visits.locator(".clinical-history-strip")).toHaveCount(2);
      await expect(visits).not.toContainText("تاريخ التسجيل");
      await expect(visits).not.toContainText("Unlinked history");
      const dates = await visits
        .locator(".clinical-history-date")
        .allTextContents();
      expect(dates[0]).toBe(dates[1]);
      expect(
        await visits
          .locator(".clinical-history-strip")
          .evaluateAll((strips) =>
            strips.map((strip) => strip.getAttribute("data-visit-id")).sort(),
          ),
      ).toEqual(["evening", "morning"]);
      for (const [id, own, other] of [
        ["morning", "Morning visit history", "Evening visit history"],
        ["evening", "Evening visit history", "Morning visit history"],
      ]) {
        const strip = visits.locator(`[data-visit-id="${id}"]`);
        await expect(strip).not.toContainText(own);
        await expect(strip).not.toContainText(other);
        const details = strip.getByRole("button", {
          name: ar ? "عرض التفاصيل" : "View Details",
          exact: true,
        });
        await details.click();
        await expect(page.getByRole("dialog")).toContainText(own);
        await expect(page.getByRole("dialog")).not.toContainText(other);
        expect(
          f.reads.some((path) => {
            const url = new URL(path, "http://localhost");
            return (
              url.pathname === "/staff/records" &&
              url.searchParams.get("visitId") === id &&
              url.searchParams.get("kind") === "longitudinal_history"
            );
          }),
        ).toBe(true);
        await page.keyboard.press("Escape");
        await expect(details).toBeFocused();
      }
      await expect(
        page.getByRole("region", {
          name: ar
            ? "سجلات سابقة غير مرتبطة بزيارة"
            : "Previous records without a linked visit",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(page.locator("#clinical-tab-panel")).not.toContainText(
        "Unlinked history",
      );
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("previous visit intake preserves configured labels, linked units, false and zero values", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en", typedIntake: true });
  await page.route("**/api/v1/staff/reception/intake-settings", (route) =>
    route.fulfill({
      json: {
        data: {
          fields: [
            {
              key: "weight",
              nameEn: "Weight",
              linkedFields: [
                {
                  key: "offset",
                  nameEn: "Scale correction",
                  unit: "g",
                  type: "number",
                },
              ],
            },
            { key: "fasting", nameEn: "Fasting", type: "boolean" },
            {
              key: "device",
              nameEn: "Reading device",
              type: "select",
              options: [{ value: "manual", nameEn: "Manual scale" }],
            },
          ],
        },
      },
    }),
  );
  f.visits.push({
    id: "typed-history",
    patientId: "p1",
    arrivedAt: "2026-09-10T08:00:00Z",
    status: "completed",
    chiefComplaint: "Previous typed complaint",
    observations: {
      weight: { value: 16, unit: "kg", linkedValues: { offset: 0 } },
      fasting: { value: false, unit: "" },
      device: { value: "manual", unit: "" },
    },
  } as any);
  await page.reload();
  const history = page.getByRole("region", {
    name: "Data from Previous Visits",
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await history
    .getByRole("button", { name: "View Details", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Fasting");
  await expect(dialog).toContainText("No");
  await expect(dialog).toContainText("Reading device");
  await expect(dialog).toContainText("Manual scale");
  await expect(dialog).toContainText("Scale correction: 0 g");
  await expect(dialog.locator("form, input, textarea, select")).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("previous visit history retries failures and automatically reads all strips and full visit details", async ({
  page,
}) => {
  await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const make = (id: string, visitId: string, description: string) => ({
    id,
    patientId: "p1",
    visitId,
    kind: "diagnosis",
    status: "saved",
    createdAt: "2026-09-10T09:00:00Z",
    body: { diagnosisNameEn: id, description },
  });
  const first = {
    ...make("First history", "old-1", "First full details"),
    sourceId: "Earlier revision",
  };
  const second = make("Second history", "old-2", "Second full details");
  const current = make("Current history", "v1", "Current visit details");
  const revision = {
    ...make("Earlier revision", "old-1", "Remaining earlier details"),
    status: "superseded",
  };
  const independent = make(
    "Additional diagnosis",
    "old-1",
    "Independent earlier details",
  );
  let fail = true;
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("kind") !== "diagnosis" || query.get("visitId") === "v1")
      return route.fallback();
    if (fail) {
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "History unavailable" },
        },
      });
    }
    const offset = Number(query.get("offset") || 0);
    const data = query.get("visitId")
      ? [offset === 0 ? first : offset === 1 ? revision : independent]
      : [offset === 0 ? current : offset === 1 ? first : second];
    await route.fulfill({
      headers: {
        "X-Has-More": String(offset < 2),
        "X-Page-Limit": "1",
      },
      json: { data },
    });
  });
  await page.getByRole("button", { name: "Diagnosis", exact: true }).click();
  const history = page.getByRole("region", {
    name: "Data from Previous Visits",
  });
  await expect(history.getByRole("alert")).toContainText("History unavailable");
  await expect(history).not.toContainText(
    "No diagnoses are recorded in previous visits.",
  );
  fail = false;
  await history.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(history.locator(".clinical-history-strip")).toHaveCount(2);
  await history
    .locator('.clinical-history-strip[data-visit-id="old-1"]')
    .getByRole("button")
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("First full details");
  await expect(dialog).toContainText("Independent earlier details");
  await expect(dialog).not.toContainText("Remaining earlier details");
  await expect(dialog.locator(".clinical-history-detail-record")).toHaveCount(
    2,
  );
  await expect(dialog).not.toContainText("Second full details");
});

test("previous visit history resolves dates outside the loaded visit page and excludes future visits", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    previousVisits: [
      {
        id: "old-late",
        patientId: "p1",
        arrivedAt: "2026-08-01T09:00:00Z",
        status: "completed",
      },
      {
        id: "future",
        patientId: "p1",
        arrivedAt: "2026-10-22T09:00:00Z",
        status: "waiting",
      },
    ],
    summaryRecords: [
      {
        id: "late-documentation",
        patientId: "p1",
        visitId: "old-late",
        kind: "diagnosis",
        status: "saved",
        createdAt: "2026-10-18T09:00:00Z",
        body: {
          diagnosisNameEn: "Late documented diagnosis",
          description: "Old visit, later documentation",
        },
      },
      {
        id: "future-record",
        patientId: "p1",
        visitId: "future",
        kind: "diagnosis",
        status: "saved",
        createdAt: "2026-10-10T09:00:00Z",
        body: { diagnosisNameEn: "Future diagnosis" },
      },
    ],
  });
  await page.route("**/api/v1/staff/visits?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (!query.has("patientId")) return route.fallback();
    return route.fulfill({
      headers: { "X-Has-More": "false", "X-Page-Limit": "25" },
      json: { data: f.visits.filter((v) => v.id === "v1") },
    });
  });
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "Diagnosis", exact: true }).click();
  const history = page.getByRole("region", {
    name: "Data from Previous Visits",
  });
  await expect(history.locator(".clinical-history-strip")).toHaveCount(1);
  await expect(history).not.toContainText("Late documented diagnosis");
  await expect(history).toContainText("01/08/2026");
  await expect(history).not.toContainText("18/10/2026");
  await expect(history).not.toContainText("Future diagnosis");
  await history
    .getByRole("button", { name: "View Details", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Late documented diagnosis",
  );
  await expect(page.getByRole("dialog")).not.toContainText("Future diagnosis");
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} historical external results use read-only summary strips with their documents`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "results.create",
        "results.capture",
        "attachments.upload",
        "attachments.delete",
      ],
      previousVisits: [
        {
          id: "old-tests",
          patientId: "p1",
          arrivedAt: "2026-09-10T08:00:00Z",
          status: "completed",
        },
      ],
      summaryRecords: [
        {
          id: "external-record",
          patientId: "p1",
          visitId: "old-tests",
          kind: "external_test_result",
          status: "saved",
          createdAt: "2026-09-10T08:00:00Z",
          body: {
            name: "Previous external test",
            externalResultId: "history-external",
            category: "laboratory",
            testDate: "2026-09-10",
            source: "Uploaded report",
            provider: "Previous lab",
            result: { text: "External full result" },
          },
        },
      ],
    });
    f.orders.push({
      id: "history-order",
      patientId: "p1",
      visitId: "old-tests",
      name: "Previous requested test",
      category: "laboratory",
      status: "resulted",
      instructions: "Previous test instructions",
      result: { text: "Previous test result" },
      createdAt: "2026-09-10T08:00:00Z",
      version: 1,
    } as any);
    await page.route(
      "**/api/v1/staff/external-results/history-external",
      (route) =>
        route.fulfill({
          json: {
            data: {
              id: "history-external",
              patientId: "p1",
              visitId: "old-tests",
              name: "Previous external test",
              category: "laboratory",
              status: "captured",
              testDate: "2026-09-10",
              provider: "Previous lab",
              source: "Uploaded report",
              result: { text: "External full result" },
              attachmentIds: ["previous-upload"],
            },
          },
        }),
    );
    await page.route("**/api/v1/staff/attachments?**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "previous-upload",
              patientId: "p1",
              recordId: "external-record",
              name: "uploaded-report.pdf",
            },
            {
              id: "record-file",
              patientId: "p1",
              recordId: "external-record",
              name: "record-report.pdf",
            },
            {
              id: "unrelated-file",
              patientId: "p1",
              recordId: "another-record",
              name: "unrelated-report.pdf",
            },
          ],
        },
      }),
    );
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
      .click();
    const history = page.getByRole("region", {
      name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
    });
    const previousTests = history.locator(
      '.clinical-history-strip[data-visit-id="old-tests"]',
    );
    await expect(previousTests).toHaveCount(1);
    await previousTests
      .getByRole("button", {
        name: ar ? "عرض التفاصيل" : "View Details",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Previous test instructions");
    const requested = dialog.getByRole("region", {
      name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
      exact: true,
    });
    await expect(requested.locator("dd")).toHaveText([
      "Previous requested test",
      ar ? "تحليل" : "Laboratory",
      "Previous test instructions",
    ]);
    await expect(requested.locator("details, summary, button")).toHaveCount(0);
    await expect(dialog).not.toContainText("Previous test result");
    const external = dialog.getByRole("region", {
      name: ar ? "نتائج الفحوصات الخارجية" : "External Test Results",
      exact: true,
    });
    const card = external.locator(".external-result-card");
    const heading = card.locator(".visit-result-heading");
    await expect(heading.locator(".visit-result-symbol")).toHaveText(
      ar ? "<" : ">",
    );
    for (const value of [
      "Previous external test",
      ar ? "تحليل" : "Laboratory",
      "10/09/2026",
      "Previous lab",
      "Uploaded report",
    ])
      await expect(heading).toContainText(value);
    await expect(card.locator(".clinical-result-text")).toBeHidden();
    await heading.focus();
    await heading.press("Enter");
    await expect(dialog).toContainText("External full result");
    await expect(card.locator(".clinical-result-text")).toBeVisible();
    await expect(
      card.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toHaveCount(0);
    await expect(card.locator(".external-result-attachments li")).toHaveCount(
      2,
    );
    await expect(card).toContainText("record-report.pdf");
    await expect(card).not.toContainText("unrelated-report.pdf");
    await expect(
      card.getByRole("button", {
        name: ar ? "تنزيل" : "Download",
        exact: true,
      }),
    ).toHaveCount(2);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await dialog.screenshot({
        path: test
          .info()
          .outputPath(`historical-external-open-${lang}-${width}.png`),
      });
      await heading.click();
      await expect(card.locator(".clinical-result-text")).toBeHidden();
      await dialog.screenshot({
        path: test
          .info()
          .outputPath(`historical-external-closed-${lang}-${width}.png`),
      });
      await heading.click();
    }
    await expect(dialog.locator("form, input, textarea, select")).toHaveCount(
      0,
    );
    expect(f.writes).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1766])
    test(`${lang} follow-up calendar stays fully visible with outward arrows at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 792 });
      const f = await fixture(page, {
        lang,
        visitTypes: [
          {
            id: "review",
            nameAr: "متابعة",
            nameEn: "Review",
            enabled: true,
            doctorFollowup: true,
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .getByRole("button", { name: ar ? "متابعة" : "Follow-Up", exact: true })
        .click();
      const field = page.locator("#clinical-tab-panel .holiday-date-field");
      const input = field.locator("input");
      const trigger = field.locator(".holiday-date-control > button");
      await trigger.scrollIntoViewIfNeeded();
      const inputBox = (await input.boundingBox())!;
      const triggerBox = (await trigger.boundingBox())!;
      expect
        .soft(triggerBox.x)
        .toBeGreaterThanOrEqual(inputBox.x + inputBox.width);
      await trigger.click();
      const calendar = field.locator(".holiday-calendar");
      await expect(calendar.locator("[data-day]")).toHaveCount(42);
      // The footer and final week must be painted, even outside the rounded
      // clinical surface. A DOM bounding box alone cannot detect ancestor clipping.
      await expect
        .poll(() =>
          calendar.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return [0.1, 0.5, 0.95].every((fraction) => {
              const x = bounds.left + bounds.width / 2;
              const y = bounds.top + bounds.height * fraction;
              return (
                x >= 0 &&
                x < innerWidth &&
                y >= 0 &&
                y < innerHeight &&
                element.contains(document.elementFromPoint(x, y))
              );
            });
          }),
        )
        .toBe(true);
      // Compare the drawn chevron's tip with its endpoints in screen coordinates.
      // Each arrow must point away from the month title in both reading directions.
      for (const button of await calendar
        .locator(".holiday-calendar-heading button")
        .all()) {
        const outward = await button.evaluate((element) => {
          const path = element.querySelector("svg path") as SVGPathElement;
          const length = path.getTotalLength();
          const matrix = path.getScreenCTM()!;
          const tip = path.getPointAtLength(length / 2).matrixTransform(matrix);
          const end = path.getPointAtLength(0).matrixTransform(matrix);
          const title = element
            .parentElement!.querySelector("strong")!
            .getBoundingClientRect();
          return element.getBoundingClientRect().x < title.x
            ? tip.x < end.x
            : tip.x > end.x;
        });
        expect.soft(outward).toBe(true);
      }
      await page.screenshot({
        path: test.info().outputPath(`followup-calendar-${lang}-${width}.png`),
      });
      await calendar
        .getByRole("button", {
          name: ar ? "الشهر السابق" : "Previous month",
          exact: true,
        })
        .click();
      await expect(
        calendar.locator(".holiday-calendar-heading strong"),
      ).toContainText(ar ? "سبتمبر" : "September");
      await calendar
        .getByRole("button", {
          name: ar ? "الشهر التالي" : "Next month",
          exact: true,
        })
        .click();
      await expect(
        calendar.locator(".holiday-calendar-heading strong"),
      ).toContainText(ar ? "أكتوبر" : "October");
      await calendar.locator('[data-day="2026-10-20"]').click();
      await expect(input).toHaveValue("20/10/2026");
      await expect(calendar).toHaveCount(0);
      await input.press("Alt+ArrowDown");
      await expect(calendar).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(calendar).toHaveCount(0);
      await expect(input).toBeFocused();
      expect(f.writes).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} follow-up create and update keep page and field positions stable while saving at ${width}px`, async ({
      page,
    }, testInfo) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 720 });
      const f = await fixture(page, {
        lang,
        longContent: true,
        visitTypes: [
          {
            id: "review",
            nameAr: "متابعة",
            nameEn: "Review",
            enabled: true,
            doctorFollowup: true,
          },
        ],
      });
      let pendingClinic = 0;
      let clinicRefreshes = 0;
      await page.route("**/api/v1/public/clinic", async (route) => {
        if (!f.writes.length) return route.fallback();
        pendingClinic++;
        clinicRefreshes++;
        try {
          await new Promise((resolve) => setTimeout(resolve, 550));
          await route.fallback();
        } finally {
          pendingClinic--;
        }
      });
      const visit = page.locator('.clinical-room-list [data-visit-id="v1"]');
      await visit.click();
      await expect(visit).toHaveAttribute("aria-pressed", "true");
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", { name: ar ? "متابعة" : "Follow-Up", exact: true })
        .click();
      const panel = page.locator("#clinical-tab-panel");
      const notes = panel.locator('[name="followupNotes"]');
      await panel.locator('[name="followupType"]').selectOption("review");
      await panel
        .locator('.holiday-date-control input[type="text"]')
        .fill("25/10/2026");
      await page.evaluate(() => document.fonts.ready);
      for (const stage of ["create", "update"] as const) {
        if (stage === "update")
          await panel
            .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
            .click();
        const text = `${stage}: Follow-up instructions\nKeep these notes after saving`;
        await notes.fill(text);
        const save = panel.getByRole("button", {
          name: ar ? "حفظ" : "Save",
          exact: true,
        });
        await save.scrollIntoViewIfNeeded();
        await startLayoutSampling(page, {
          notes: '#clinical-tab-panel [name="followupNotes"]',
          actions: "#clinical-tab-panel .form-actions",
        });
        const readsBeforeSave = clinicRefreshes;
        await save.click();
        await expect
          .poll(() => f.writes.length)
          .toBe(stage === "create" ? 1 : 2);
        await expect(
          panel.getByRole("button", {
            name: ar ? "تعديل" : "Edit",
            exact: true,
          }),
        ).toBeEnabled();
        await expect
          .poll(() => clinicRefreshes)
          .toBeGreaterThan(readsBeforeSave);
        await expect.poll(() => pendingClinic).toBe(0);
        const frames = await finishLayoutSampling(page);
        await attachLayoutFrames(
          testInfo,
          `${stage}-followup-save-layout`,
          frames,
        );
        expect(
          frames.every((frame) => !!frame.anchors.notes),
          `${stage}: notes remain displayed`,
        ).toBe(true);
        const before = frames[0];
        expect(
          Math.max(...frames.map((frame) => Math.abs(frame.y - before.y))),
          `${stage}: document scroll`,
        ).toBeLessThanOrEqual(1);
        for (const anchor of ["notes", "actions"])
          expect(
            Math.max(
              ...frames.map((frame) =>
                Math.abs(
                  frame.anchors[anchor]!.top - before.anchors[anchor]!.top,
                ),
              ),
            ),
            `${stage}: ${anchor} position`,
          ).toBeLessThanOrEqual(1);
        await expect(notes).toHaveValue(text);
      }
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} follow-up saves visit type date and optional notes`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1766 : 390, height: 1000 });
    const f = await fixture(page, {
      lang,
      visitTypes: [
        {
          id: "exam",
          nameAr: "كشف جديد",
          nameEn: "New consultation",
          enabled: true,
          doctorFollowup: true,
        },
        {
          id: "review",
          nameAr: "متابعة",
          nameEn: "Review",
          enabled: true,
          doctorFollowup: true,
        },
        { id: "general", nameAr: "نوع عام", nameEn: "General", enabled: true },
        {
          id: "unlinked",
          nameAr: "غير مرتبط",
          nameEn: "Unlinked",
          enabled: true,
          doctorFollowup: false,
        },
        {
          id: "retired",
          nameAr: "نوع متوقف",
          nameEn: "Retired type",
          enabled: false,
          doctorFollowup: true,
        },
      ],
    });
    const rooms = page.locator(".clinical-room-list");
    await rooms.locator('[data-visit-id="v1"]').click();
    const followup = page.getByRole("button", {
      name: ar ? "متابعة" : "Follow-Up",
      exact: true,
    });
    await followup.click();
    const panel = page.locator("#clinical-tab-panel");
    const type = panel.getByRole("combobox", {
      name: ar ? "نوع الزيارة" : "Visit Type",
      exact: true,
    });
    const notes = panel.getByRole("textbox", {
      name: ar ? "ملاحظات" : "Notes",
      exact: true,
    });
    const savedNotes = ar
      ? "ملاحظات المتابعة\nالسطر الثاني"
      : "Follow-up notes\nSecond line";
    const updatedNotes = `${savedNotes}\nUpdated`;
    await expect(type.locator("option")).toHaveText(
      ar
        ? ["اختر نوع الزيارة", "كشف جديد", "متابعة"]
        : ["Choose visit type", "New consultation", "Review"],
    );
    await expect(
      panel.locator(
        '[name="diagnosis"], [name="timeframe"], [name="instructions"]',
      ),
    ).toHaveCount(0);
    await type.selectOption("review");
    await expect(notes).toBeVisible();
    await notes.fill(savedNotes);
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    expect(f.writes).toEqual([]);
    await panel
      .locator('.holiday-date-control input[type="text"]')
      .fill("25/10/2026");
    await rooms.locator('[data-visit-id="v3"]').click();
    await expect(type).toHaveValue("");
    await expect(
      panel.locator('.holiday-date-control input[type="text"]'),
    ).toHaveValue("");
    await expect(notes).toHaveValue("");
    await rooms.locator('[data-visit-id="v1"]').click();
    await expect(type).toHaveValue("review");
    await expect(
      panel.locator('.holiday-date-control input[type="text"]'),
    ).toHaveValue("25/10/2026");
    await expect(notes).toHaveValue(savedNotes);
    await panel.screenshot({
      path: test.info().outputPath(`followup-${lang}.png`),
    });
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0]).toEqual({
      path: "/staff/records",
      body: {
        patientId: "p1",
        visitId: "v1",
        kind: "followup",
        body: {
          type: "review",
          typeNameAr: "متابعة",
          typeNameEn: "Review",
          targetDate: "2026-10-25",
          notes: savedNotes,
        },
      },
    });
    await expect(type).toHaveValue("review");
    await expect(
      panel.locator('.holiday-date-control input[type="text"]'),
    ).toHaveValue("25/10/2026");
    const edit = panel.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    await expect(edit).toBeVisible();
    await expect(type).toBeDisabled();
    await expect(notes).toBeDisabled();
    await page.reload();
    await rooms.locator('[data-visit-id="v1"]').click();
    await followup.click();
    await expect(notes).toHaveValue(savedNotes);
    await expect(type).toHaveValue("review");
    await expect(
      panel.locator('.holiday-date-control input[type="text"]'),
    ).toHaveValue("25/10/2026");
    await edit.click();
    await type.selectOption("exam");
    await panel
      .locator('.holiday-date-control input[type="text"]')
      .fill("28/10/2026");
    await notes.fill(updatedNotes);
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(edit).toBeVisible();
    await expect(type).toHaveValue("exam");
    await expect(
      panel.locator('.holiday-date-control input[type="text"]'),
    ).toHaveValue("28/10/2026");
    expect(f.writes).toHaveLength(2);
    expect(f.writes[1].path).toBe("/staff/records/encounter-3");
    expect(f.writes[1].body).toMatchObject({
      version: 1,
      reason: ar ? "تحديث المتابعة" : "Update follow-up",
      body: {
        type: "exam",
        typeNameAr: "كشف جديد",
        typeNameEn: "New consultation",
        targetDate: "2026-10-28",
        notes: updatedNotes,
      },
    });
    await rooms.locator('[data-visit-id="v3"]').click();
    await expect(type).toHaveValue("");
    await expect(
      panel.locator('.holiday-date-control input[type="text"]'),
    ).toHaveValue("");
    await expect(notes).toHaveValue("");
    await rooms.locator('[data-visit-id="v1"]').click();
    await expect(type).toHaveValue("exam");
    await expect(notes).toHaveValue(updatedNotes);
    await expect(
      panel.locator('.holiday-date-control input[type="text"]'),
    ).toHaveValue("28/10/2026");
    await edit.click();
    await notes.fill("");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(edit).toBeVisible();
    expect(f.writes).toHaveLength(3);
    expect(f.writes[2].body.body).not.toHaveProperty("notes");
    await page.reload();
    await rooms.locator('[data-visit-id="v1"]').click();
    await followup.click();
    await expect(notes).toHaveValue("");
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} follow-up saves without a date and allows clearing a saved date`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      visitTypes: [
        {
          id: "review",
          nameAr: "متابعة",
          nameEn: "Review",
          enabled: true,
          doctorFollowup: true,
        },
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const followup = page.getByRole("button", {
      name: ar ? "متابعة" : "Follow-Up",
      exact: true,
    });
    const panel = page.locator("#clinical-tab-panel");
    await expect(panel).toHaveAttribute("aria-busy", "false", {
      timeout: 15000,
    });
    await followup.click();
    const date = panel.locator('.holiday-date-control input[type="text"]');
    const notes = panel.locator('[name="followupNotes"]');
    const save = panel.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    const edit = panel.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    await panel.locator('[name="followupType"]').selectOption("review");
    await notes.fill("Review symptoms when needed");
    await save.click();
    await expect(edit).toBeVisible();
    await expect(date).toHaveValue("");
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body.body).toMatchObject({
      type: "review",
      notes: "Review symptoms when needed",
    });
    expect(f.writes[0].body.body).not.toHaveProperty("targetDate");
    await edit.click();
    await date.fill(ar ? "2026/10/25" : "25/10/2026");
    await save.click();
    await expect(edit).toBeVisible();
    await edit.click();
    await date.fill("");
    await save.click();
    await expect(edit).toBeVisible();
    expect(f.writes).toHaveLength(3);
    expect(f.writes[2].body.body).not.toHaveProperty("targetDate");
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(panel).toHaveAttribute("aria-busy", "false", {
      timeout: 15000,
    });
    await followup.click();
    await expect(date).toHaveValue("");
    await expect(notes).toHaveValue("Review symptoms when needed");
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} follow-up rejects today and past dates and accepts tomorrow across a month boundary`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      visitTypes: [
        {
          id: "review",
          nameAr: "متابعة",
          nameEn: "Review",
          enabled: true,
          doctorFollowup: true,
        },
      ],
    });
    // The server civil day wins over both the workstation and operating day.
    await page.route("**/api/v1/staff/holidays/availability?**", (route) => {
      const data = allAllowedHolidayAvailability(
        new URL(route.request().url()),
        "2026-10-31",
      );
      Object.assign(data, {
        operatingDay: "2026-10-30",
        dayBasis: "workday",
        workdayConfigured: true,
      });
      return route.fulfill({ json: { data } });
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: ar ? "متابعة" : "Follow-Up", exact: true })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    const date = panel.locator('.holiday-date-control input[type="text"]');
    await panel
      .getByRole("combobox", {
        name: ar ? "نوع الزيارة" : "Visit Type",
        exact: true,
      })
      .selectOption("review");
    await expect(date).toHaveAttribute("min", "2026-11-01");
    for (const day of ["2026-10-30", "2026-10-31"]) {
      await date.fill(
        ar ? day.replaceAll("-", "/") : day.split("-").reverse().join("/"),
      );
      await expect(date).toHaveAttribute("aria-invalid", "true");
      await panel
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      expect(f.writes).toHaveLength(0);
    }
    await panel
      .getByRole("button", {
        name: ar ? "فتح تقويم التاريخ" : "Open Date calendar",
        exact: true,
      })
      .click();
    await expect(page.locator('[data-day="2026-10-30"]')).toBeDisabled();
    await expect(page.locator('[data-day="2026-10-31"]')).toBeDisabled();
    await page.locator('[data-day="2026-11-01"]').click();
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body.body.targetDate).toBe("2026-11-01");
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await date.fill(ar ? "2026/10/31" : "31/10/2026");
    await expect(date).toHaveAttribute("aria-invalid", "true");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    expect(f.writes).toHaveLength(1);
    await date.fill(ar ? "2026/11/02" : "02/11/2026");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1].body.body.targetDate).toBe("2026-11-02");
    expect(f.runtimeErrors).toEqual([]);
  });

test("follow-up retains entered changes when a saved record cannot be edited", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    encounterConflict: true,
    visitTypes: [
      {
        id: "review",
        nameAr: "متابعة",
        nameEn: "Review",
        enabled: true,
        doctorFollowup: true,
      },
    ],
    summaryRecords: [
      {
        id: "saved-followup",
        patientId: "p1",
        visitId: "v1",
        kind: "followup",
        status: "saved",
        version: 2,
        createdAt: "2026-10-17T07:31:00Z",
        body: JSON.stringify({
          type: "review",
          typeNameAr: "متابعة",
          typeNameEn: "Review",
          targetDate: "2026-10-25",
        }),
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const followup = page.getByRole("button", { name: "Follow-Up", exact: true });
  await followup.click();
  const panel = page.locator("#clinical-tab-panel");
  const type = panel.getByRole("combobox", { name: "Visit Type", exact: true });
  const date = panel.locator('.holiday-date-control input[type="text"]');
  await expect(type).toHaveValue("review");
  await expect(date).toHaveValue("25/10/2026");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await date.fill("29/10/2026");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Synthetic encounter changed", { exact: true }),
  ).toBeVisible();
  await expect(type).toHaveValue("review");
  await expect(date).toHaveValue("29/10/2026");
  await expect(date).toBeEnabled();
  await page.getByRole("button", { name: "Diagnosis", exact: true }).click();
  await followup.click();
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(date).toHaveValue("29/10/2026");
  expect(f.writes).toEqual([
    {
      path: "/staff/records/saved-followup",
      body: {
        version: 2,
        reason: "Update follow-up",
        body: {
          type: "review",
          typeNameAr: "متابعة",
          typeNameEn: "Review",
          targetDate: "2026-10-29",
        },
      },
    },
  ]);
  expect(f.runtimeErrors).toEqual([]);
});

test("follow-up displays the saved visit type after it has been disabled", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "ar",
    visitTypes: [
      {
        id: "retired",
        nameAr: "نوع متوقف",
        nameEn: "Retired type",
        enabled: false,
      },
    ],
    summaryRecords: [
      {
        id: "saved-followup",
        patientId: "p1",
        visitId: "v1",
        kind: "followup",
        status: "saved",
        version: 2,
        createdAt: "2026-10-17T07:31:00Z",
        body: JSON.stringify({
          type: "retired",
          typeNameAr: "متابعة محفوظة",
          typeNameEn: "Saved review",
          targetDate: "2026-10-25",
        }),
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "متابعة", exact: true }).click();
  const panel = page.locator("#clinical-tab-panel");
  const type = panel.getByRole("combobox", {
    name: "نوع الزيارة",
    exact: true,
  });
  await expect(type).toHaveValue("retired");
  await expect(type.locator("option:checked")).toHaveText("متابعة محفوظة");
  await expect(type).toBeDisabled();
  await expect(
    panel.locator('.holiday-date-control input[type="text"]'),
  ).toHaveValue("25/10/2026");
  expect(f.writes).toEqual([]);
  expect(f.runtimeErrors).toEqual([]);
});

test("follow-up explains missing enabled visit types and prevents an empty save", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en", visitTypes: [] });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "Follow-Up", exact: true }).click();
  const panel = page.locator("#clinical-tab-panel");
  await expect(panel).toContainText(
    "No visit types are available for doctor follow-up. Enable “Available for Doctor Follow-Up” in “Visit Types”.",
  );
  await expect(
    panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(f.writes).toEqual([]);
});

test("follow-up preserves saved unlinked types for display and requires an eligible replacement", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    visitTypes: [
      { id: "general", nameAr: "كشف", nameEn: "General", enabled: true },
      {
        id: "review",
        nameAr: "متابعة",
        nameEn: "Review",
        enabled: true,
        doctorFollowup: true,
      },
    ],
    summaryRecords: [
      {
        id: "old-followup",
        patientId: "p1",
        visitId: "v1",
        kind: "followup",
        status: "saved",
        version: 1,
        body: {
          type: "general",
          typeNameAr: "متابعة محفوظة",
          typeNameEn: "Saved type",
          targetDate: "2026-10-25",
        },
      },
    ],
  });
  const visit = page.locator('.clinical-room-list [data-visit-id="v1"]');
  await visit.click();
  await expect(visit).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Follow-Up", exact: true }).click();
  const panel = page.locator("#clinical-tab-panel");
  const type = panel.getByRole("combobox", { name: "Visit Type", exact: true });
  await expect(type).toHaveValue("general");
  await expect(type.locator("option:checked")).toHaveText("Saved type");
  await expect(type.locator('option[value="general"]')).toBeDisabled();
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel
    .locator('.holiday-date-control input[type="text"]')
    .fill("28/10/2026");
  const diagnosis = page.getByRole("button", {
    name: "Diagnosis",
    exact: true,
  });
  await diagnosis.click();
  // Complete the tab transition before testing the retained follow-up draft.
  await expect(diagnosis).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Follow-Up", exact: true }).click();
  await expect(type).toHaveValue("general");
  await expect(type.locator("option:checked")).toHaveText("Saved type");
  await expect(
    panel.locator('.holiday-date-control input[type="text"]'),
  ).toHaveValue("28/10/2026");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await type.selectOption("review");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/staff/records/old-followup",
    body: { body: { type: "review", targetDate: "2026-10-28" } },
  });
  await expect(type).toHaveValue("review");
  expect(f.runtimeErrors).toEqual([]);
});

test("follow-up refreshes linked visit types without losing the entered date", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    visitTypes: [
      {
        id: "review",
        nameAr: "متابعة",
        nameEn: "Review",
        enabled: true,
        doctorFollowup: true,
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "Follow-Up", exact: true }).click();
  const panel = page.locator("#clinical-tab-panel");
  const type = panel.getByRole("combobox", { name: "Visit Type", exact: true });
  await type.selectOption("review");
  await panel
    .locator('.holiday-date-control input[type="text"]')
    .fill("25/10/2026");
  const notes = panel.getByRole("textbox", { name: "Notes", exact: true });
  await notes.fill("Retained note\nSecond line");
  await f.updateFollowupTypes([
    { id: "general", nameAr: "كشف", nameEn: "General", enabled: true },
  ]);
  await expect(type.locator("option")).toHaveText(["Choose visit type"]);
  await expect(panel).toContainText(
    "No visit types are available for doctor follow-up. Enable “Available for Doctor Follow-Up” in “Visit Types”.",
  );
  await expect(
    panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await f.updateFollowupTypes([
    {
      id: "growth",
      nameAr: "متابعة نمو",
      nameEn: "Growth review",
      enabled: true,
      doctorFollowup: true,
    },
  ]);
  await expect(type.locator("option")).toHaveText([
    "Choose visit type",
    "Growth review",
  ]);
  await expect(type).toHaveValue("");
  await expect(
    panel.locator('.holiday-date-control input[type="text"]'),
  ).toHaveValue("25/10/2026");
  await expect(notes).toHaveValue("Retained note\nSecond line");
  await type.selectOption("growth");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.body).toMatchObject({
    type: "growth",
    targetDate: "2026-10-25",
    notes: "Retained note\nSecond line",
  });
  expect(f.runtimeErrors).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} compact summaries stay on one line and reveal complete read-only details at ${width}px`, async ({
      page,
    }) => {
      // This case now also checks two scrollable dialogs, focus loops and four captures.
      test.setTimeout(90000);
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const note =
        "ملاحظة كاملة للطبيب\n" + "تفاصيل طويلة محفوظة دون تغيير. ".repeat(25);
      const complaint =
        "الشكوى الرئيسية للمريض\n" + "وصف كامل للأعراض. ".repeat(25);
      const instructions =
        "خطة العلاج المسجلة\n" + "التفاصيل الكاملة للخطة. ".repeat(25);
      const f = await fixture(page, {
        lang,
        longContent: true,
        chiefComplaint: complaint,
        doctorNotes: [note],
        summaryProfile: {
          allergyAssessment: "recorded",
          allergies: Array.from({ length: 8 }, (_, i) => ({
            name:
              i === 7
                ? "Allergen 1"
                : i === 2
                  ? "مسبب حساسية Allergy trigger with a longer recorded name"
                  : `Allergen ${i + 1}`,
            reaction:
              `Full reaction ${i + 1}` +
              (i === 0 ? "\n" + "Recorded reaction detail. ".repeat(6) : ""),
            severity:
              i === 7 ? "Custom recorded severity" : ar ? "شديدة" : "Severe",
          })),
          conditionAssessment: "recorded",
          chronicConditions: Array.from({ length: 8 }, (_, i) => ({
            name:
              i === 7
                ? "Condition 1"
                : i === 2
                  ? "حالة مزمنة Chronic condition with a longer recorded name"
                  : `Condition ${i + 1}`,
            status: i === 7 ? "resolved" : "active",
            sinceDate: i === 6 ? "" : "2020-01-02",
            notes:
              i === 6
                ? ""
                : `Full condition notes ${i + 1}` +
                  (i === 0 ? "\nRecorded follow-up details." : ""),
          })),
        },
        summaryRecords: [
          {
            id: "long-plan",
            patientId: "p1",
            visitId: "v1",
            kind: "treatment_plan",
            status: "saved",
            body: { instructions },
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      const view = ar ? "عرض" : "View";
      for (const [selector, text] of [
        [".clinical-doctor-note", note],
        [".clinical-complaint", complaint],
        [".clinical-plan-summary", instructions],
      ]) {
        const card = page.locator(selector);
        await card.getByRole("button", { name: view, exact: true }).click();
        const dialog = page.getByRole("dialog");
        await expect(dialog.locator(".clinical-summary-full-text")).toHaveText(
          text,
        );
        await expect(
          dialog.locator("input,textarea,[contenteditable=true]"),
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(
          card.getByRole("button", { name: view, exact: true }),
        ).toBeFocused();
      }
      for (const [selector, names, full] of [
        [".clinical-allergies", "Allergen 1 · Allergen 2", "Full reaction 8"],
        [
          ".clinical-chronic-conditions",
          "Condition 1 · Condition 2",
          "Full condition notes 8",
        ],
      ]) {
        const card = page.locator(selector);
        await expect(card).toContainText(names);
        await expect(card).not.toContainText(full);
        await card
          .getByRole("button", {
            name: ar ? "التفاصيل" : "Details",
            exact: true,
          })
          .click();
        const dialog = page.getByRole("dialog");
        const allergy = selector === ".clinical-allergies";
        await expect(dialog).toContainText(full);
        const entries = dialog.locator("table tbody tr");
        await expect(entries).toHaveCount(8);
        await expect(dialog.locator(".modal-title-icon")).toHaveCount(0);
        await expect(dialog).toHaveAccessibleName(
          allergy
            ? ar
              ? "الحساسية"
              : "Allergies"
            : ar
              ? "الأمراض المزمنة"
              : "Chronic Conditions",
        );
        await expect(dialog.locator(".modal-subtitle")).toBeVisible();
        await expect(dialog.locator(".modal-subtitle")).toHaveText(
          ar ? "عدد العناصر المسجلة: 8" : "Recorded items: 8",
        );
        await expect(
          dialog.locator(".clinical-history-detail-heading"),
        ).toHaveCount(0);
        await expect(
          dialog.locator("input,textarea,[contenteditable=true]"),
        ).toHaveCount(0);
        await expect(dialog.locator("table thead th")).toHaveText(
          allergy
            ? ar
              ? ["المسبب", "التفاعل", "الشدة"]
              : ["Allergen", "Reaction", "Severity"]
            : ar
              ? ["المرض", "الحالة", "التاريخ", "ملاحظات"]
              : ["Condition", "Status", "Date", "Notes"],
        );
        if (allergy) {
          await expect(entries.nth(1).locator("td")).toHaveText([
            "Allergen 2",
            "Full reaction 2",
            ar ? "شديدة" : "Severe",
          ]);
          await expect(entries.last()).toContainText(
            "Custom recorded severity",
          );
        } else {
          await expect(entries.nth(1).locator("td")).toHaveText([
            "Condition 2",
            ar ? "نشط" : "Active",
            ar ? "2020/01/02" : "02/01/2020",
            "Full condition notes 2",
          ]);
          expect(
            await entries
              .first()
              .locator(".clinical-history-detail-notes")
              .textContent(),
          ).toBe("Full condition notes 1\nRecorded follow-up details.");
          await expect(entries.nth(6).locator("td").nth(2)).toHaveText("—");
          await expect(
            entries.nth(6).locator(".clinical-history-detail-notes"),
          ).toHaveText("—");
          await expect(
            entries.last().locator(".clinical-history-condition-status"),
          ).toContainText(ar ? "منتهٍ" : "Resolved");
        }
        const close = dialog.getByRole("button", {
          name: ar ? "إغلاق" : "Close",
          exact: true,
        });
        const done = dialog.getByRole("button", {
          name: ar ? "تم" : "Done",
          exact: true,
        });
        await close.focus();
        await page.keyboard.press("Shift+Tab");
        await expect(done).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(close).toBeFocused();
        const headerBefore = (await dialog
          .locator(".modal-heading")
          .boundingBox())!;
        const footerBefore = (await done.boundingBox())!;
        const content = dialog.locator(".modal-content");
        const scrollable = await content.evaluate(
          (node) => node.scrollHeight > node.clientHeight,
        );
        await content.evaluate((node) => node.scrollTo(0, node.scrollHeight));
        if (scrollable)
          await expect
            .poll(() => content.evaluate((node) => node.scrollTop))
            .toBeGreaterThan(0);
        else expect(await content.evaluate((node) => node.scrollTop)).toBe(0);
        expect(
          Math.abs(
            (await dialog.locator(".modal-heading").boundingBox())!.y -
              headerBefore.y,
          ),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs((await done.boundingBox())!.y - footerBefore.y),
        ).toBeLessThanOrEqual(1);
        await content.evaluate((node) => node.scrollTo(0, 0));
        await dialog.screenshot({
          path: test.info().outputPath(`${selector.slice(1)}-${width}.png`),
        });
        await page.evaluate(
          () => (document.documentElement.dataset.theme = "dark"),
        );
        await dialog.screenshot({
          path: test
            .info()
            .outputPath(`${selector.slice(1)}-${width}-dark.png`),
        });
        await page.evaluate(
          () => (document.documentElement.dataset.theme = "light"),
        );
        expect(
          await page
            .getByRole("dialog")
            .evaluate((node) => node.scrollWidth <= node.clientWidth),
        ).toBe(true);
        await done.click();
        await expect(dialog).toHaveCount(0);
        await expect(
          card.getByRole("button", {
            name: ar ? "التفاصيل" : "Details",
            exact: true,
          }),
        ).toBeFocused();
      }
      await page
        .locator(".clinical-measurements")
        .getByRole("button", { name: view, exact: true })
        .click();
      await expect(page.getByRole("dialog")).toContainText(
        ar ? "الوزن" : "Weight",
      );
      await expect(
        page.getByRole("dialog").locator(".clinical-measurement-detail"),
      ).toHaveCount(5);
      await page.keyboard.press("Escape");
      for (const selector of [
        ".clinical-doctor-note",
        ".clinical-complaint",
        ".clinical-plan-summary",
        ".clinical-measurements",
        ".clinical-allergies",
        ".clinical-chronic-conditions",
      ]) {
        const card = page.locator(selector);
        expect((await card.boundingBox())!.height).toBeLessThanOrEqual(56);
        await expect(card.locator(".clinical-summary-preview")).toHaveCSS(
          "white-space",
          "nowrap",
        );
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.locator(".clinical-patient-summary").screenshot({
        path: test
          .info()
          .outputPath(`single-line-summaries-${lang}-${width}.png`),
      });
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("a summary offers full text only when its saved content needs more space", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const note = "One complete saved note with several additional details.";
  const f = await fixture(page, { lang: "en", doctorNotes: [note] });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const card = page.locator(".clinical-doctor-note");
  await expect(card.locator(".clinical-summary-preview")).toHaveText(note);
  await expect(
    card.getByRole("button", { name: "View", exact: true }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 1000 });
  await card.getByRole("button", { name: "View", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(note);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(
    card.getByRole("button", { name: "View", exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("the latest diagnosis remains available after a page of superseded records", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  const diagnosisReads: number[] = [];
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("kind") !== "diagnosis" || query.has("visitId"))
      return route.fallback();
    const offset = Number(query.get("offset") || 0);
    diagnosisReads.push(offset);
    return route.fulfill({
      headers: {
        "X-Has-More": offset ? "false" : "true",
        "X-Page-Limit": "25",
      },
      json: {
        data: offset
          ? [
              {
                id: "last-active",
                patientId: "p1",
                kind: "diagnosis",
                status: "saved",
                createdAt: "2026-10-01T07:30:00Z",
                body: {
                  diagnosisType: "final",
                  diagnosisNameEn: "Last active diagnosis",
                  description: "Full saved details",
                },
              },
            ]
          : Array.from({ length: 25 }, (_, i) => ({
              id: `superseded-${i}`,
              patientId: "p1",
              kind: "diagnosis",
              status: "superseded",
              createdAt: "2026-10-02T07:30:00Z",
              body: { description: "Superseded" },
            })),
      },
    });
  });
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-diagnosis-summary")).toContainText(
    "Final · Last active diagnosis · Full saved details",
  );
  expect(diagnosisReads).toContain(25);
  expect(f.writes).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} diagnosis summary selects the latest patient record and displays three detail rows at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const description =
        "Latest detailed description\n" + "Full details. ".repeat(30);
      const diagnosisName = ar
        ? "تشخيص المريض الأحدث"
        : "Latest patient diagnosis";
      const f = await fixture(page, {
        lang,
        savedEncounters: true,
        summaryRecords: [
          {
            id: "older",
            patientId: "p1",
            visitId: "v1",
            kind: "diagnosis",
            status: "saved",
            createdAt: "2026-10-16T07:30:00Z",
            body: {
              diagnosisType: "provisional",
              diagnosisNameEn: "Older diagnosis",
              description: "Older details",
            },
          },
          {
            id: "latest",
            patientId: "p1",
            visitId: "previous-visit",
            kind: "diagnosis",
            status: "saved",
            createdAt: "2026-10-18T07:30:00Z",
            body: {
              diagnosisType: "final",
              diagnosisNameEn: "Latest patient diagnosis",
              diagnosisNameAr: "تشخيص المريض الأحدث",
              description,
            },
          },
          {
            id: "superseded",
            patientId: "p1",
            kind: "diagnosis",
            status: "superseded",
            createdAt: "2026-10-19T07:30:00Z",
            body: { description: "Superseded must not appear" },
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      const card = page.locator(".clinical-diagnosis-summary");
      await expect(card).toContainText(
        `${ar ? "نهائى" : "Final"} | ${diagnosisName} | Latest detailed description`,
      );
      await expect(card).not.toContainText("Older diagnosis");
      await expect(card).not.toContainText("Superseded must not appear");
      const view = card.getByRole("button", {
        name: ar ? "عرض" : "View",
        exact: true,
      });
      await view.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toHaveAccessibleName(
        ar
          ? "آخر تشخيص مسجل للمريض"
          : "Latest Recorded Diagnosis for This Patient",
      );
      await expect(dialog.locator("dt")).toHaveText(
        ar
          ? ["نوع التشخيص", "التشخيص", "الوصف التفصيلي"]
          : ["Diagnosis Type", "Recorded Diagnosis", "Detailed Description"],
      );
      await expect(dialog.locator("dd")).toHaveText([
        ar ? "نهائى" : "Final",
        diagnosisName,
        description,
      ]);
      expect(await dialog.locator("dd").last().textContent()).toBe(description);
      await expect(dialog.locator("dd").last()).toHaveCSS(
        "white-space",
        "pre-wrap",
      );
      await expect(
        dialog.locator("input,textarea,form,[contenteditable=true]"),
      ).toHaveCount(0);
      const rows = await dialog.locator("dl > div").evaluateAll((fields) =>
        fields.map((field) => {
          const box = field.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom };
        }),
      );
      expect(rows).toHaveLength(3);
      expect(rows[1].top).toBeGreaterThan(rows[0].bottom);
      expect(rows[2].top).toBeGreaterThan(rows[1].bottom);
      for (const field of await dialog.locator("dl > div").all()) {
        const label = (await field.locator("dt").boundingBox())!;
        const value = (await field.locator("dd").boundingBox())!;
        expect(value.y).toBeGreaterThanOrEqual(label.y + label.height);
        await expect(field.locator("dd")).toHaveCSS("border-style", "solid");
        await expect(field.locator("dd")).toHaveCSS("border-top-width", "1px");
        await expect(field.locator("dt")).toHaveCSS("border-top-width", "0px");
      }
      expect(
        await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await dialog.screenshot({
        path: test.info().outputPath(`diagnosis-details-${lang}-${width}.png`),
      });
      await page.keyboard.press("Escape");
      expect(
        f.reads.some(
          (path) =>
            path.includes("kind=diagnosis") && !path.includes("visitId="),
        ),
      ).toBe(true);
      await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
      await expect(card).not.toContainText(diagnosisName);
      await expect(card).toContainText(
        ar
          ? "لم يُسجل تشخيص للمريض."
          : "No diagnosis has been recorded for this patient.",
      );
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} clinical summary keeps intake visit-specific and shows the latest diagnosis and plan without All buttons at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const planTitle = ar ? "آخر تعليمات العلاج" : "Latest treatment plan";
      const planCell = ar ? "موعد المتابعة" : "Follow-up time";
      const planTime = ar ? "الأسبوع القادم" : "Next week";
      const f = await fixture(page, {
        lang,
        permissions: ["patients.read", "clinical.read"],
        doctorNotes: ["Current visit note", "Second patient's note"],
        chiefComplaint: "Current visit complaint",
        previousVisits: [
          {
            id: "earlier-p1",
            patientId: "p1",
            status: "post_consultation",
            arrivedAt: "2026-10-10T07:00:00Z",
            chiefComplaint: "Earlier recorded complaint",
            doctorNote: "Earlier note must not replace the current note",
            observations: {
              weight: { value: 10, unit: "kg" },
              fasting: { value: false },
              score: { value: 0 },
            },
            version: 1,
          },
          {
            id: "later-p1",
            patientId: "p1",
            status: "post_consultation",
            arrivedAt: "2026-10-19T07:00:00Z",
            chiefComplaint: "Another visit complaint",
            doctorNote: "Another visit note",
            observations: { weight: { value: 99, unit: "kg" } },
            version: 1,
          },
        ],
        summaryRecords: [
          {
            id: "diagnosis-old",
            patientId: "p1",
            visitId: "v1",
            kind: "diagnosis",
            status: "saved",
            createdAt: "2026-10-17T07:00:00Z",
            body: {
              diagnosisType: "provisional",
              diagnosisNameEn: "Older diagnosis",
              diagnosisNameAr: "تشخيص أقدم",
              description: "Earlier diagnosis details",
            },
          },
          {
            id: "diagnosis-latest",
            patientId: "p1",
            visitId: "earlier-p1",
            kind: "diagnosis",
            status: "saved",
            createdAt: "2026-10-20T07:00:00Z",
            body: {
              diagnosisType: "final",
              diagnosisNameEn: "Latest diagnosis",
              diagnosisNameAr: "التشخيص الأحدث",
              description: "Latest diagnosis details ".repeat(30),
            },
          },
          {
            id: "plan-old",
            patientId: "p1",
            visitId: "v1",
            kind: "treatment_plan",
            status: "saved",
            createdAt: "2026-10-17T07:00:00Z",
            body: { instructions: "Earlier treatment plan" },
          },
          {
            id: "plan-latest",
            patientId: "p1",
            visitId: "earlier-p1",
            kind: "treatment_plan",
            status: "saved",
            createdAt: "2026-10-20T07:00:00Z",
            body: {
              instructions: `${planTitle}\n${planCell}\t${planTime}`,
              document: JSON.stringify({
                blocks: [
                  {
                    type: "paragraph",
                    rtl: ar,
                    align: "center",
                    runs: [{ text: planTitle, bold: true }],
                  },
                  { type: "rule" },
                  {
                    type: "table",
                    rtl: ar,
                    borders: true,
                    widths: [50, 50],
                    rows: [
                      [planCell, planTime].map((text) => ({
                        blocks: [
                          { type: "paragraph", rtl: ar, runs: [{ text }] },
                        ],
                      })),
                    ],
                  },
                ],
              }),
            },
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await expect(page.locator(".clinical-doctor-note")).toContainText(
        "Current visit note",
      );
      await expect(page.locator(".clinical-doctor-note")).not.toContainText(
        "Earlier note",
      );
      await expect(page.locator(".clinical-complaint")).toContainText(
        "Current visit complaint",
      );
      await expect(page.locator(".clinical-complaint")).not.toContainText(
        "Another visit complaint",
      );
      await expect(
        page.locator(".clinical-measurements .clinical-summary-preview"),
      ).toContainText(ar ? "18 كيلوجرام" : "18 kg");
      await expect(
        page.locator(".clinical-measurements .clinical-summary-preview"),
      ).not.toContainText(ar ? "99 كيلوجرام" : "99 kg");
      await expect(page.locator(".clinical-diagnosis-summary")).toContainText(
        ar
          ? "نهائى · التشخيص الأحدث · Latest diagnosis details"
          : "Final · Latest diagnosis · Latest diagnosis details",
      );
      await expect(page.locator(".clinical-plan-summary")).toContainText(
        planTitle,
      );
      for (const [selector, text] of [
        [".clinical-diagnosis-summary", "Latest diagnosis details"],
        [".clinical-plan-summary", planTitle],
      ] as const) {
        const card = page.locator(selector);
        await expect(
          card.getByRole("button", { name: ar ? "الكل" : "All", exact: true }),
        ).toHaveCount(0);
        const button = card.getByRole("button", {
          name: ar ? "عرض" : "View",
          exact: true,
        });
        await button.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText(text);
        if (selector === ".clinical-plan-summary") {
          await expect(dialog).toHaveAccessibleName(
            ar
              ? "آخر خطة علاج مسجلة للمريض"
              : "Latest recorded treatment plan for this patient",
          );
          const table = dialog.getByRole("table");
          await expect(table.getByRole("cell")).toHaveText([
            planCell,
            planTime,
          ]);
          await expect(table).toHaveAttribute("dir", ar ? "rtl" : "ltr");
          await expect(dialog.getByText(planTitle, { exact: true })).toHaveCSS(
            "font-weight",
            "700",
          );
          await expect(dialog.getByRole("separator")).toBeVisible();
        }
        await expect(
          dialog.locator("input,textarea,form,[contenteditable=true]"),
        ).toHaveCount(0);
        expect(
          await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
        ).toBe(true);
        await page.keyboard.press("Escape");
        await expect(button).toBeFocused();
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.locator(".clinical-patient-summary").screenshot({
        path: test.info().outputPath(`summary-archives-${lang}-${width}.png`),
      });
      await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
      await expect(page.locator(".clinical-doctor-note")).toContainText(
        "Second patient's note",
      );
      await expect(page.locator(".clinical-plan-summary")).not.toContainText(
        planTitle,
      );
      await expect(
        page.locator(
          ".clinical-patient-summary .clinical-summary-history-trigger",
        ),
      ).toHaveCount(0);
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("clinical summary archive buttons are absent for one recording and a saved source revision is not counted twice", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    summaryRecords: [
      {
        id: "original-diagnosis",
        patientId: "p1",
        kind: "diagnosis",
        status: "saved",
        createdAt: "2026-10-16T07:00:00Z",
        body: { description: "Original signed diagnosis" },
      },
      {
        id: "revised-diagnosis",
        sourceId: "original-diagnosis",
        patientId: "p1",
        kind: "diagnosis",
        status: "saved",
        createdAt: "2026-10-17T07:00:00Z",
        body: {
          diagnosisType: "final",
          diagnosisNameEn: "Revised diagnosis",
          description: "Current correction",
        },
      },
      {
        id: "only-plan",
        patientId: "p1",
        kind: "treatment_plan",
        status: "saved",
        createdAt: "2026-10-17T07:00:00Z",
        body: { instructions: "Only patient treatment plan" },
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-diagnosis-summary")).toContainText(
    "Revised diagnosis",
  );
  await expect(page.locator(".clinical-plan-summary")).toContainText(
    "Only patient treatment plan",
  );
  await expect(
    page.locator(
      ".clinical-intake-summary-row .clinical-summary-history-trigger, .clinical-diagnosis-summary .clinical-summary-history-trigger, .clinical-plan-summary .clinical-summary-history-trigger",
    ),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("clinical summary finds the latest recording beyond sparse pages without an All button", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (
      q.get("kind") !== "diagnosis" ||
      q.has("visitId") ||
      q.get("patientId") !== "p1"
    )
      return route.fallback();
    const offset = Number(q.get("offset") || 0);
    await route.fulfill({
      headers: {
        "X-Has-More": offset < 75 ? "true" : "false",
        "X-Page-Limit": "25",
      },
      json: {
        data:
          offset === 0
            ? Array.from({ length: 25 }, (_, i) => ({
                id: `obsolete-${i}`,
                patientId: "p1",
                kind: "diagnosis",
                status: "superseded",
                createdAt: "2026-10-20T07:00:00Z",
                body: { description: "Obsolete" },
              }))
            : [
                {
                  id: `active-${offset}`,
                  patientId: "p1",
                  kind: "diagnosis",
                  status: "saved",
                  createdAt: `2026-10-${offset === 25 ? "19" : offset === 50 ? "18" : "17"}T07:00:00Z`,
                  body: {
                    diagnosisType: "final",
                    diagnosisNameEn: `Diagnosis ${offset}`,
                    description: `Details ${offset}`,
                  },
                },
              ],
      },
    });
  });
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const card = page.locator(".clinical-diagnosis-summary");
  await expect(card).toContainText("Diagnosis 25");
  await expect(
    card.getByRole("button", { name: "All", exact: true }),
  ).toHaveCount(0);
  await expect(card).not.toContainText("Obsolete");
  expect(f.writes).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const tab of ["visitIntake", "growth"] as const)
    test(`${lang} ${tab === "growth" ? "growth omits the previous visits section" : "previous visitIntake details read completed visits outside the reception queue"}`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const old = {
        id: "completed-tab-history",
        patientId: "p1",
        status: "completed",
        arrivedAt: "2026-09-10T08:00:00Z",
        chiefComplaint: "Saved historical complaint",
        observations: {
          weight: { value: 16, unit: "kg" },
          height: { value: 101, unit: "cm", posture: "standing" },
        },
        version: 3,
      };
      const complaintOnly = {
        id: "complaint-only-history",
        patientId: "p1",
        status: "completed",
        arrivedAt: "2026-09-11T08:00:00Z",
        chiefComplaint: "Separate complaint-only visit",
      };
      const f = await fixture(page, {
        lang,
        previousVisits: [old, complaintOnly],
      });
      let queueRequests = 0;
      await page.route(
        "**/api/v1/staff/reception/visits/completed-tab-history/preparation",
        (route) => {
          queueRequests++;
          return route.fulfill({
            status: 404,
            json: {
              error: { code: "not_found", message: "Outside today's queue" },
            },
          });
        },
      );
      await page.route("**/api/v1/staff/visits?**", (route) => {
        const query = new URL(route.request().url()).searchParams;
        if (query.get("id") !== old.id) return route.fallback();
        return route.fulfill({
          json: {
            data: [
              {
                ...old,
                observations: {
                  ...old.observations,
                  weight: { value: 17, unit: "kg" },
                },
                version: 4,
              },
            ],
          },
        });
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .getByRole("navigation", {
          name: ar ? "أقسام رعاية المريض" : "Patient Care Sections",
        })
        .getByRole("button", {
          name:
            tab === "growth"
              ? ar
                ? "النمو"
                : "Growth"
              : ar
                ? "القياسات والعلامات الحيوية"
                : "Measurements and Vital Signs",
          exact: true,
        })
        .click();
      const history = page.getByRole("region", {
        name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
      });
      if (tab === "growth") {
        await expect(history).toHaveCount(0);
        await expect(page.locator(".growth-panel")).toBeVisible();
        expect(queueRequests).toBe(0);
        expect(f.writes).toEqual([]);
        return;
      }
      await expect(history.locator(".clinical-history-strip")).toHaveCount(2, {
        timeout: 15000,
      });
      await expect(history).not.toContainText(old.chiefComplaint);
      await expect(history).not.toContainText(complaintOnly.chiefComplaint);
      await history
        .locator('[data-visit-id="completed-tab-history"]')
        .getByRole("button", {
          name: ar ? "عرض التفاصيل" : "View Details",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(ar ? "17 كيلوجرام" : "17 kg");
      await expect(dialog).toContainText(ar ? "101 سنتيمتر" : "101 cm");
      await expect(
        dialog.getByRole("img", {
          name: ar ? "وضع قياس الطول: واقف" : "Height Posture: Standing",
          exact: true,
        }),
      ).toBeVisible();
      await expect(dialog).not.toContainText(old.chiefComplaint);
      await expect(dialog).not.toContainText(
        ar ? "الشكوى الرئيسية" : "Chief Complaint",
      );
      await expect(dialog.getByRole("alert")).toHaveCount(0);
      await expect(dialog.locator("form, input, textarea, select")).toHaveCount(
        0,
      );
      expect(queueRequests).toBe(0);
      expect(f.writes).toEqual([]);
      await dialog.screenshot({
        path: test.info().outputPath(`completed-${tab}-${lang}.png`),
      });
      await page.keyboard.press("Escape");
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} examination history lists every previous visit across pages including empty sections`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const previousVisits = [1, 2, 3, 4].map((index) => ({
      id: `complete-old-${index}`,
      patientId: "p1",
      status: "completed",
      arrivedAt: `2026-09-${14 - index}T08:00:00Z`,
      chiefComplaint: `Saved complaint ${index}`,
      observations: {},
    }));
    const f = await fixture(page, {
      lang,
      previousVisits: [
        ...previousVisits,
        {
          id: "complete-future",
          patientId: "p1",
          status: "waiting",
          arrivedAt: "2026-10-21T08:00:00Z",
        },
      ],
    });
    const requests: string[] = [];
    const historicalRecords = [
      {
        id: "current-diagnosis",
        patientId: "p1",
        visitId: "v1",
        kind: "diagnosis",
        status: "saved",
        createdAt: "2026-10-17T09:00:00Z",
        body: { description: "Current diagnosis only" },
      },
      {
        id: "old-revision",
        patientId: "p1",
        visitId: "complete-old-4",
        kind: "diagnosis",
        status: "superseded",
        createdAt: "2026-10-17T10:00:00Z",
        body: { description: "Replaced diagnosis" },
      },
      {
        id: "old-correction",
        patientId: "p1",
        visitId: "complete-old-4",
        kind: "diagnosis",
        status: "saved",
        sourceId: "old-revision",
        createdAt: "2026-10-18T10:00:00Z",
        body: { description: "Complete saved diagnosis" },
      },
    ];
    const historicalOrders = [
      {
        id: "current-order",
        patientId: "p1",
        visitId: "v1",
        name: "Current test only",
        category: "laboratory",
        status: "ordered",
        createdAt: "2026-10-17T08:00:00Z",
        version: 1,
      },
      {
        id: "old-order-first",
        patientId: "p1",
        visitId: "complete-old-4",
        name: "First historical test",
        category: "laboratory",
        status: "ordered",
        createdAt: "2026-09-10T09:00:00Z",
        version: 1,
      },
      {
        id: "old-order-last",
        patientId: "p1",
        visitId: "complete-old-4",
        name: "Last historical test",
        category: "laboratory",
        status: "ordered",
        createdAt: "2026-09-10T09:01:00Z",
        version: 1,
      },
    ];
    await page.route("**/api/v1/staff/test-orders?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("patientId") !== "p1") return route.fallback();
      const orders = historicalOrders.filter(
        (order) =>
          !query.has("visitId") || order.visitId === query.get("visitId"),
      );
      const offset = Number(query.get("offset") || 0);
      requests.push(`orders:${query.get("visitId") || "all"}:${offset}`);
      return route.fulfill({
        headers: {
          "X-Has-More": String(offset + 1 < orders.length),
          "X-Page-Limit": "1",
        },
        json: { data: orders.slice(offset, offset + 1) },
      });
    });
    await page.route("**/api/v1/staff/visits?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("patientId") !== "p1" || query.has("id"))
        return route.fallback();
      const visits = [f.visits[0], ...f.visits.slice(3)];
      const offset = Number(query.get("offset") || 0);
      requests.push(`visits:${offset}`);
      return route.fulfill({
        headers: {
          "X-Has-More": String(offset + 2 < visits.length),
          "X-Page-Limit": "2",
        },
        json: { data: visits.slice(offset, offset + 2) },
      });
    });
    await page.route("**/api/v1/staff/records?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("patientId") !== "p1" || query.get("kind") !== "diagnosis")
        return route.fallback();
      const records = historicalRecords.filter(
        (record) =>
          !query.has("visitId") || record.visitId === query.get("visitId"),
      );
      const offset = Number(query.get("offset") || 0);
      requests.push(`records:${query.get("visitId") || "all"}:${offset}`);
      return route.fulfill({
        headers: {
          "X-Has-More": String(offset + 1 < records.length),
          "X-Page-Limit": "1",
        },
        json: { data: records.slice(offset, offset + 1) },
      });
    });
    // Finish bootstrap reads before reload; WebKit reports aborted fetches as page errors.
    await page.waitForLoadState("networkidle");
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const history = page.getByRole("region", {
      name: ar ? "بيانات الزيارات السابقة" : "Data from Previous Visits",
      exact: true,
    });
    const navigation = page.getByRole("navigation", {
      name: ar ? "أقسام رعاية المريض" : "Patient Care Sections",
    });
    const tabs = ar
      ? [
          "القياسات والعلامات الحيوية",
          "التاريخ المرضى",
          "الفحص الطبى",
          "التشخيص",
          "خطة العلاج",
          "الفحوصات",
          "الروشتة",
          "متابعة",
        ]
      : [
          "Measurements and Vital Signs",
          "Medical History",
          "Medical Examination",
          "Diagnosis",
          "Treatment Plan",
          "Tests",
          "Prescription",
          "Follow-Up",
        ];
    for (const name of tabs) {
      const tabButton = navigation.getByRole("button", { name, exact: true });
      await tabButton.click();
      await expect(tabButton).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
        "aria-busy",
        "false",
      );
      await expect(history.locator(".clinical-history-strip")).toHaveCount(4);
      await expect
        .poll(() =>
          history
            .locator(".clinical-history-strip")
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getAttribute("data-visit-id")),
            ),
        )
        .toEqual([
          "complete-old-1",
          "complete-old-2",
          "complete-old-3",
          "complete-old-4",
        ]);
    }
    expect(requests).toContain("visits:4");
    expect(requests).toContain("records:all:2");
    expect(requests).toContain("orders:all:2");
    await navigation
      .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
      .click();
    const orderReadsBeforeDetails = requests.length;
    await history.locator('[data-visit-id="complete-old-4"] button').click();
    await expect(page.getByRole("dialog")).toContainText(
      "First historical test",
    );
    await expect(page.getByRole("dialog")).toContainText(
      "Last historical test",
    );
    await expect(page.getByRole("dialog")).not.toContainText(
      "Current test only",
    );
    // Capture-visit results can belong to orders requested in another visit.
    expect(requests.slice(orderReadsBeforeDetails)).toContain("orders:all:2");
    await page.keyboard.press("Escape");
    await navigation
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await history.locator('[data-visit-id="complete-old-4"] button').click();
    let dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Complete saved diagnosis");
    await expect(dialog).not.toContainText("Replaced diagnosis");
    await expect(dialog).not.toContainText("Current diagnosis only");
    expect(requests).toContain("records:complete-old-4:1");
    await page.keyboard.press("Escape");
    await history.locator('[data-visit-id="complete-old-1"] button').click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Saved complaint 1");
    await expect(dialog).toContainText(
      ar
        ? "لا توجد بيانات مسجلة في هذا القسم لهذه الزيارة."
        : "No data is recorded in this section for this visit.",
    );
    await expect(dialog.locator("form, input, textarea, select")).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    await navigation
      .getByRole("button", { name: tabs[0], exact: true })
      .click();
    await history.locator('[data-visit-id="complete-old-1"] button').click();
    await expect(page.getByRole("dialog")).toContainText(
      ar
        ? "لا توجد بيانات مسجلة في هذا القسم لهذه الزيارة."
        : "No data is recorded in this section for this visit.",
    );
    await page.keyboard.press("Escape");
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(
      page.locator('.clinical-room-list [data-visit-id="v2"]'),
    ).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
    await expect(page.locator("#clinical-tab-panel")).toHaveAttribute(
      "aria-busy",
      "false",
      { timeout: 15000 },
    );
    await expect(history.locator(".clinical-history-strip")).toHaveCount(0);
    expect(f.writes).toEqual([]);
    expect(f.runtimeErrors).toEqual([]);
  });

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    combinedWorkspace?: boolean;
    permissions?: string[];
    conflict?: boolean;
    empty?: boolean;
    historyError?: boolean;
    longContent?: boolean;
    attachmentOnly?: boolean;
    failLatestDetail?: boolean;
    noSavedProfile?: boolean;
    savedAssessment?: "recorded" | "none";
    visitHistoryError?: boolean;
    fullIntake?: boolean;
    roomDetails?: boolean;
    initialRoom?: boolean;
    roomSessions?: { enteredAt: string; exitedAt: string | null }[][];
    typedIntake?: boolean;
    changedIntakeTypes?: boolean;
    opaqueIntake?: boolean;
    defaultHeightPosture?: string;
    intakeConflict?: boolean;
    savedConditions?: boolean;
    savedConditionAssessment?: "recorded" | "none";
    designPreview?: boolean;
    savedEncounters?: boolean;
    summaryRecords?: any[];
    previousVisits?: any[];
    encounterConflict?: boolean;
    examinationFields?: any[];
    medicalHistoryFields?: any[];
    doctorNotes?: string[];
    chiefComplaint?: string;
    summaryProfile?: any;
    visitTypes?: any[];
    investigations?: any[];
    investigationCategories?: string[];
    diagnosisCatalog?: any[];
    vaccinationSchedule?: any[];
    beforeOpen?: () => Promise<void>;
  } = {},
) {
  const lang = options.lang || "ar";
  const permissions = options.permissions || [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "clinical.create",
    "clinical.delete",
    "visits.finish",
  ];
  const examinationFields = options.examinationFields || [
    {
      id: "examination",
      nameAr: "نتيجة الفحص",
      nameEn: "Examination Finding",
      type: "textarea",
      required: true,
      enabled: true,
    },
  ];
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  await serveRegistrationBuild(page);
  // Only dates need fixing here. Keep native timers across reloads so WebKit
  // does not run mocked polling timers while the prior document is unloading.
  await page.clock.setFixedTime(new Date("2026-10-17T07:30:00Z"));
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  const patients = ["آدم أحمد", "ليلى عمر", "سليم يوسف"].map((name, i) => ({
    id: `p${i + 1}`,
    name,
    patientNumber: String(2046 + i),
    dob: "2021-05-17",
    gender: "male",
    version: 1,
  }));
  const visits = patients.map((p, i) => ({
    id: `v${i + 1}`,
    doctorNote: options.doctorNotes?.[i] || "",
    patientId: p.id,
    patientName: p.name,
    patientNumber: p.patientNumber,
    patientDob: p.dob,
    status: "in_room",
    priority: i === 0 ? "urgent" : "normal",
    arrivedAt: `2026-10-17T07:${15 + i * 5}:00Z`,
    chiefComplaint:
      i === 0
        ? options.chiefComplaint || "سعال وحرارة منذ يومين"
        : "Synthetic second complaint",
    observations: {
      weight: { value: 18, unit: "kg" },
      temperature: { value: 38.2, unit: "°C" },
      height: { value: 108, unit: "cm" },
    },
    version: 1,
  }));
  visits.push(...(options.previousVisits || []));
  if (options.roomSessions)
    visits.forEach((visit, index) =>
      Object.assign(visit, {
        roomSessions: options.roomSessions![index] || [],
      }),
    );
  if (options.roomDetails)
    visits.forEach((visit, index) =>
      Object.assign(visit, {
        visitType: index ? "review" : "consultation",
        patientGender: index ? "male" : "female",
        patientAddress:
          lang === "ar"
            ? "عنوان اختبار طويل لتوضيح التفاف البيانات داخل بطاقة المريض دون تمرير أفقي أو قص الحروف"
            : "Long synthetic patient address to verify that badges wrap within the room card without horizontal scrolling or clipped text",
        patientDobEstimated: index === 2,
        patientNationalId: "12345678901234",
        registrationOrigin:
          index === 0 ? "direct" : index === 1 ? "booking" : undefined,
        slotAt: "2026-10-17T06:00:00Z",
      }),
    );
  if (options.longContent) {
    patients[0].name = visits[0].patientName =
      "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار";
    Object.assign(visits[0].observations, {
      pulse: { value: 90, unit: "bpm" },
      oxygen: { value: 98, unit: "%" },
    });
  }
  const intakeFields = [
    {
      key: "chiefComplaint",
      nameAr: "الشكوى الرئيسية",
      nameEn: "Chief Complaint",
    },
    { key: "weight", nameAr: "الوزن", nameEn: "Weight", unit: "kg" },
    {
      key: "temperature",
      nameAr: "درجة الحرارة",
      nameEn: "Temperature",
      unit: "°C",
    },
    {
      key: "height",
      nameAr: "الطول",
      nameEn: "Height",
      unit: "cm",
      ...(options.defaultHeightPosture
        ? { defaultPosture: options.defaultHeightPosture }
        : {}),
    },
    ...(options.fullIntake
      ? [
          { key: "pulse", nameAr: "النبض", nameEn: "Pulse", unit: "bpm" },
          {
            key: "oxygenSaturation",
            nameAr: "تشبع الأكسجين",
            nameEn: "Oxygen Saturation",
            unit: "%",
          },
          {
            key: "customScore",
            nameAr: "درجة مخصصة",
            nameEn: "Custom score",
            unit: "points",
          },
        ]
      : []),
  ];
  if (options.fullIntake) {
    Object.assign(visits[0].observations, {
      pulse: { value: 90, unit: "bpm" },
      oxygenSaturation: { value: 98, unit: "%" },
      customScore: { value: 0, unit: "points" },
      retiredMetric: { value: 7, unit: "mm" },
    });
    for (const observation of Object.values(visits[0].observations))
      Object.assign(observation, { measuredAt: "2026-10-17T07:15:00Z" });
    Object.assign(visits[0].observations.height, { posture: "standing" });
  }
  if (options.typedIntake) {
    Object.assign(
      intakeFields.find((field) => field.key === "weight")!,
      {
        linkedFields: [
          {
            key: "method",
            type: "select",
            nameAr: "طريقة الوزن",
            nameEn: "Weighing method",
            required: true,
            options: [
              {
                value: "digital",
                nameAr: "ميزان رقمي",
                nameEn: "Digital scale",
              },
            ],
          },
          {
            key: "checked",
            type: "boolean",
            nameAr: "تم التحقق",
            nameEn: "Verified",
            defaultValue: false,
          },
          {
            key: "offset",
            type: "number",
            nameAr: "التصحيح",
            nameEn: "Offset",
          },
          {
            key: "fresh",
            type: "text",
            nameAr: "تفصيل جديد",
            nameEn: "New detail",
          },
        ],
      },
    );
    (intakeFields as any[]).push(
      {
        key: "notes",
        type: "textarea",
        nameAr: "ملاحظات القياس",
        nameEn: "Measurement notes",
        linkedFields: [
          {
            key: "date",
            type: "date",
            nameAr: "التاريخ",
            nameEn: "Reading date",
          },
        ],
      },
      { key: "fasting", type: "boolean", nameAr: "صائم", nameEn: "Fasting" },
      {
        key: "blank",
        type: "text",
        nameAr: "قياس جديد",
        nameEn: "New Measurement",
      },
    );
    Object.assign(visits[0].observations.weight, {
      linkedValues: {
        method: "digital",
        checked: false,
        offset: 0,
        historical: "Retained detail",
      },
    });
    Object.assign(visits[0].observations, {
      notes: {
        value: "Saved text",
        unit: "",
        measuredAt: "2026-10-17T07:15:00Z",
        linkedValues: { date: "2026-10-16" },
      },
      fasting: { value: false, unit: "", measuredAt: "2026-10-17T07:15:00Z" },
    });
  }
  if (options.changedIntakeTypes) {
    Object.assign(
      intakeFields.find((field) => field.key === "notes")!,
      { type: "date" },
    );
    const weight = intakeFields.find((field) => field.key === "weight")! as any;
    Object.assign(
      weight.linkedFields.find((linked: any) => linked.key === "checked"),
      { type: "number" },
    );
    Object.assign(
      weight.linkedFields.find((linked: any) => linked.key === "method"),
      {
        options: [
          { value: "new", nameAr: "طريقة جديدة", nameEn: "New method" },
        ],
      },
    );
  }
  if (options.opaqueIntake) {
    (intakeFields as any[]).push({
      key: "measurement_opaque_1",
      nameAr: "حالة الطفل",
      nameEn: "Child state",
      type: "select",
      options: [{ value: "rest", nameAr: "مستريح", nameEn: "Rested" }],
      linkedFields: [
        {
          key: "linked_opaque_1",
          nameAr: "طريقة التقييم",
          nameEn: "Assessment method",
          type: "select",
          options: [
            {
              value: "obs",
              nameAr: "ملاحظة مباشرة",
              nameEn: "Direct observation",
            },
          ],
        },
      ],
    });
    (visits[0] as any).observations = {
      measurement_opaque_1: {
        value: "rest",
        unit: "",
        measuredAt: "2026-10-17T07:15:00Z",
        linkedValues: {
          linked_opaque_1: "obs",
          retired_link: "Retained historical value",
        },
      },
      ...visits[0].observations,
    };
  }
  const intakeHistory: Record<string, any[]> = {};
  let liveRoom: any = options.initialRoom
    ? {
        patientId: "p2",
        patientName: patients[1].name,
        visitId: "v2",
        enteredAt: visits[1].arrivedAt,
      }
    : null;
  const orders = [
    {
      id: "order-result",
      patientId: "p1",
      visitId: "old-visit",
      name: "CBC",
      status: "resulted",
      result: JSON.stringify({
        text: "Synthetic secretary-entered CBC result",
      }),
      version: 2,
      createdAt: "2026-10-10T08:00:00Z",
    },
    {
      id: "order-missing",
      patientId: "p1",
      visitId: "old-visit",
      name: "CRP",
      status: "ordered",
      result: null,
      version: 4,
      createdAt: "2026-10-10T08:00:00Z",
    },
  ];
  if (options.attachmentOnly) orders[0].result = null;
  const attachments: any[] = options.attachmentOnly
    ? [
        {
          id: "document",
          patientId: "p1",
          testOrderId: "order-result",
          name: "CBC-report.pdf",
        },
      ]
    : [];
  const records = [
    {
      id: "dose",
      patientId: "p1",
      kind: "vaccination_history",
      status: "saved",
      body: JSON.stringify({
        vaccineName: "MMR",
        administeredDate: "2026-08-12",
        source: "document",
      }),
      createdAt: "2026-08-12T09:00:00Z",
    },
  ];
  const writes: { path: string; body: any }[] = [],
    reads: string[] = [];
  if (options.savedEncounters)
    for (const kind of ["medical_examination", "diagnosis"])
      records.unshift({
        id: "seed-" + kind,
        patientId: "p1",
        visitId: "v1",
        kind,
        status: "saved",
        version: 2,
        createdAt: "2026-10-17T07:31:00Z",
        body: JSON.stringify(
          kind === "diagnosis"
            ? {
                diagnosisType: "provisional",
                diagnosisId: "d1",
                diagnosisNameAr: "تشخيص اختبار",
                diagnosisNameEn: "Test diagnosis",
                description: "Saved diagnosis details",
              }
            : {
                findings: [
                  { item: "Chest", finding: "Saved examination finding" },
                ],
              },
        ),
      } as any);
  records.unshift(...(options.summaryRecords || []));
  if (options.savedAssessment || options.savedConditionAssessment) {
    records.unshift({
      id: "saved-allergy-draft",
      visitId: "v1",
      patientId: "p1",
      kind: "longitudinal_history",
      status: "saved",
      body: JSON.stringify({
        profile: {
          allergyAssessment: options.savedAssessment || "unknown",
          allergies:
            options.savedAssessment === "recorded"
              ? [{ name: "Latex", reaction: "Itching", severity: "moderate" }]
              : [],
          conditionAssessment: options.savedConditionAssessment || "unknown",
          chronicConditions:
            options.savedConditionAssessment === "recorded"
              ? [
                  {
                    name: "Diabetes",
                    status: "suspected",
                    sinceDate: "2021-03-04",
                    notes: "Draft condition notes",
                  },
                ]
              : [],
        },
      }),
      createdAt: "2026-10-17T07:25:00Z",
    });
  }
  let socket: any;
  let savedProfile: any = options.summaryProfile
    ? {
        id: "profile",
        patientId: "p1",
        status: "saved",
        body: { profile: options.summaryProfile },
      }
    : null;
  const defaultProfile = {
    ...{
      id: "profile",
      status: "saved",
      body: JSON.stringify({
        profile: {
          allergyAssessment: "recorded",
          allergies: [
            {
              name: "Penicillin",
              reaction: "Rash",
              severity: "unknown",
            },
          ],
          ...(options.savedConditions
            ? {
                conditionAssessment: "recorded",
                chronicConditions: [
                  {
                    name: "Asthma",
                    status: "active",
                    sinceDate: "2020-01-02",
                    notes: "Regular follow-up",
                  },
                  {
                    name: "Eczema",
                    status: "active",
                    sinceDate: "2020-02-03",
                    notes: "Skin care",
                  },
                  {
                    name: "Third condition",
                    status: "suspected",
                    notes: "Full history remains accessible",
                  },
                ],
              }
            : {}),
          ...(options.designPreview
            ? {
                allergyAssessment: "recorded",
                allergies: [
                  {
                    name: "بنسلين",
                    reaction: "طفح جلدي",
                    severity: "متوسطة",
                  },
                ],
                conditionAssessment: "recorded",
                chronicConditions: [
                  {
                    name: "ربو",
                    status: "active",
                    sinceDate: "2024-03-12",
                    notes: "متابعة دورية",
                  },
                ],
                birthHistory: "ولادة طبيعية دون مضاعفات",
                medicalHistory: "التهابات تنفسية متكررة",
                surgicalHistory: "لا توجد عمليات سابقة",
                familyHistory: "تاريخ عائلي للحساسية",
              }
            : {}),
        },
      }),
    },
    patientId: "p1",
    visitId: "v1",
    kind: "longitudinal_history",
    version: 1,
    createdAt: "2026-10-17T07:25:00Z",
  };
  // Saved-current-history scenarios need a record owned by this visit.
  if (
    options.savedConditions &&
    !options.noSavedProfile &&
    !records.some(
      (record) =>
        record.patientId === "p1" &&
        record.visitId === "v1" &&
        record.kind === "longitudinal_history" &&
        record.status === "saved",
    )
  )
    records.push(defaultProfile);
  let diagnosisCatalog = options.diagnosisCatalog || [
    {
      id: "d1",
      nameAr: "تشخيص اختبار",
      nameEn: "Test diagnosis",
      code: "TEST",
      enabled: true,
    },
  ];
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (request.method() !== "GET") {
      if (path === "/staff/attachments") {
        const order = orders.find((o) => o.id === "order-missing")!;
        order.status = "resulted";
        order.version += 1;
        const document = {
          id: "uploaded",
          patientId: "p1",
          testOrderId: order.id,
          name: "CRP-report.txt",
        };
        attachments.push(document);
        await route.fulfill({ json: { data: document } });
        return;
      }
      expect(path).not.toMatch(
        /\/(?:sign|review|amend|revise-draft|finalize)(?:\/|$)/,
      );
      const body = request.postDataJSON();
      writes.push({ path, body });
      if (path === "/staff/clinical-master-data/diagnoses") {
        const diagnosis = {
          id: `added-${diagnosisCatalog.length + 1}`,
          nameAr: body.nameAr || body.nameEn,
          nameEn: body.nameEn || body.nameAr,
          ...(body.parentId ? { parentId: body.parentId } : {}),
          enabled: true,
        };
        diagnosisCatalog = [...diagnosisCatalog, diagnosis];
        await route.fulfill({
          json: { data: { diagnosis, created: true, version: 2 } },
        });
        return;
      }
      const intakeVisit = visits.find(
        (visit) => path === `/staff/visits/${visit.id}/observations`,
      );
      if (intakeVisit) {
        if (options.intakeConflict)
          return route.fulfill({
            status: 409,
            json: {
              error: { code: "conflict", message: "Synthetic visit changed" },
            },
          });
        (intakeHistory[intakeVisit.id] ||= []).push({
          chiefComplaint: intakeVisit.chiefComplaint,
          observations: intakeVisit.observations,
          reason: body.reason,
          actorId: "doctor",
          createdAt: "2026-10-17T07:30:00Z",
        });
        Object.assign(intakeVisit, {
          chiefComplaint: body.chiefComplaint,
          observations: body.observations,
          version: intakeVisit.version + 1,
        });
        return route.fulfill({ json: { data: intakeVisit } });
      }
      if (options.conflict && path.endsWith("/result"))
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "conflict", message: "Synthetic order changed" },
          },
        });
      const order = orders.find(
        (o) => path === `/staff/test-orders/${o.id}/result`,
      );
      const finishing = visits.find(
        (v) => path === `/staff/visits/${v.id}/finish`,
      );
      if (finishing) {
        Object.assign(finishing, {
          status: "post_consultation",
          version: finishing.version + 1,
        });
        data = finishing;
      } else if (path === "/staff/clinical-profiles") {
        data = {
          id:
            "saved-allergy-draft" +
            (body.visitId && body.visitId !== "v1" ? "-" + body.visitId : "") +
            (body.sourceId && body.section
              ? "-revision-" + records.length
              : ""),
          patientId: body.patientId,
          visitId: body.visitId,
          kind: "longitudinal_history",
          status: "saved",
          body: JSON.stringify({
            profile: {
              ...body.profile,
              ...(body.section
                ? {
                    historySections: {
                      ...(body.profile.historySections || {
                        allergies: !!body.sourceId,
                        chronic_conditions: !!body.sourceId,
                        history: !!body.sourceId,
                      }),
                      [body.section]: true,
                    },
                  }
                : {}),
            },
          }),
          sourceId: body.sourceId,
          version: 1,
          createdAt: "2026-10-17T07:30:00Z",
        };
        records.unshift(data);
      } else if (
        path === "/staff/records" &&
        [
          "medical_examination",
          "diagnosis",
          "treatment_plan",
          "followup",
        ].includes(body.kind)
      ) {
        data = {
          ...body,
          id: "encounter-" + records.length,
          status: "saved",
          version: 1,
          createdAt: "2026-10-17T07:31:00Z",
          body: JSON.stringify({
            ...body.body,
            ...(body.kind === "medical_examination"
              ? { fields: examinationFields.filter((x) => x.enabled) }
              : {}),
            ...(body.kind === "diagnosis"
              ? {
                  diagnosisNameAr: "تشخيص اختبار",
                  diagnosisNameEn: "Test diagnosis",
                  diagnosisCode: "TEST",
                }
              : {}),
          }),
        };
        records.unshift(data);
      } else if (
        records.some((r) => path === "/staff/records/" + r.id) &&
        request.method() === "PUT"
      ) {
        if (options.encounterConflict)
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "Synthetic encounter changed",
              },
            },
          });
        const prior = records.find((r) => path === "/staff/records/" + r.id)!;
        prior.status = "superseded";
        data = {
          ...prior,
          id: prior.id + "-revision",
          sourceId: prior.id,
          status: "saved",
          version: 1,
          body: JSON.stringify({
            ...body.body,
            ...(prior.kind === "longitudinal_history" &&
            body.body.historySection
              ? {
                  profile: {
                    ...body.body.profile,
                    historySections: {
                      ...(body.body.profile.historySections || {
                        allergies: true,
                        chronic_conditions: true,
                        history: true,
                      }),
                      [body.body.historySection]: true,
                    },
                  },
                }
              : {}),
            ...(prior.kind === "medical_examination" &&
            JSON.parse(prior.body).fields
              ? { fields: JSON.parse(prior.body).fields }
              : {}),
          }),
        };
        records.unshift(data);
      } else if (order) {
        Object.assign(order, {
          result: JSON.stringify(body.result),
          status: "resulted",
          version: order.version + 1,
        });
        data = order;
      } else data = { ...body, id: "saved", version: 1 };
    } else {
      reads.push(path + url.search);
      const patientId = url.searchParams.get("patientId");
      if (path.endsWith("/data-access"))
        data = { closed: false, version: 0, canClose: false, canOpen: false };
      else if (path === "/staff/application-access")
        data = openApplicationStates(permissions);
      else if (path === "/setup") data = { required: false };
      else if (path === "/public/clinic")
        data = {
          clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
          policies: [],
          visitTypes: options.visitTypes || [],
        };
      else if (path === "/staff/auth/me")
        data = {
          actor: {
            id: "doctor",
            name: "Synthetic doctor",
            portal: "staff",
            workspaceRole: "doctor",
            workflowMode: options.combinedWorkspace ? "combined" : "separate",
            permissions,
            mustChangePassword: false,
          },
          csrf: "fixture",
        };
      else if (path === "/staff/clinical-master-data")
        data = {
          today: "2026-10-17",
          value: {
            ...(options.vaccinationSchedule
              ? {
                  vaccinationSchedule: { rows: options.vaccinationSchedule },
                }
              : {}),
            diagnoses: diagnosisCatalog.filter(
              (x) =>
                x.enabled ||
                url.searchParams.get("includeInactiveDiagnoses") === "true",
            ),
            examinationFields: examinationFields.filter((x) => x.enabled),
            medicalHistoryFields: options.medicalHistoryFields,
            investigations: options.investigations,
            investigationCategories: options.investigationCategories,
          },
        };
      else if (path === "/staff/clinic-settings")
        data = { schedule: { visitTypes: options.visitTypes || [] } };
      else if (path === "/staff/reception/intake-settings")
        data = { fields: intakeFields, visitTypes: [] };
      else if (path === "/staff/reception/preferences")
        data = defaultReceptionPreferences;
      else if (path === "/staff/patients") data = patients;
      else if (path.startsWith("/staff/patients/") && !path.endsWith("/growth"))
        data = patients.find((p) => path.endsWith("/" + p.id));
      else if (path === "/staff/visits")
        data = (options.empty ? [] : visits).filter(
          (v) =>
            (!patientId || v.patientId === patientId) &&
            (!url.searchParams.get("status") ||
              v.status === url.searchParams.get("status")) &&
            (!url.searchParams.get("id") ||
              v.id === url.searchParams.get("id")),
        );
      else if (/^\/staff\/reception\/visits\/[^/]+\/preparation$/.test(path)) {
        const visit = visits.find((v) => path.includes(`/visits/${v.id}/`))!;
        data = {
          visit: { ...visit, visitId: visit.id },
          intake: {
            version: visit.version,
            chiefComplaint: visit.chiefComplaint,
            observations: visit.observations,
            observationHistory: intakeHistory[visit.id] || [],
            requirements: ["chiefComplaint", "weight"],
            fields: intakeFields,
          },
        };
      } else if (path === "/staff/dashboard")
        data = {
          queue: visits,
          room: liveRoom,
          counts: { waiting: 0, appointmentsToday: 3 },
        };
      else if (path === "/staff/test-orders")
        data = orders.filter((o) => o.patientId === patientId);
      else if (path.startsWith("/staff/test-orders/")) {
        data = orders.find((o) => path.endsWith("/" + o.id));
        if (
          options.failLatestDetail &&
          data?.id === "order-missing" &&
          data.version > 4
        ) {
          await route.fulfill({
            status: 503,
            json: {
              error: {
                code: "unavailable",
                message: "Synthetic order detail unavailable",
              },
            },
          });
          return;
        }
      } else if (path === "/staff/attachments") data = attachments;
      else if (path === "/staff/clinical-profiles" && options.historyError) {
        await route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Synthetic history unavailable",
            },
          },
        });
        return;
      } else if (path === "/staff/clinical-profiles")
        data =
          records.find(
            (record) =>
              record.patientId === patientId &&
              record.kind === "longitudinal_history" &&
              record.status === "saved",
          ) ||
          (savedProfile?.patientId === patientId
            ? savedProfile
            : patientId === "p1" && !options.noSavedProfile
              ? defaultProfile
              : patientId === "p2"
                ? {
                    id: "negative",
                    status: "saved",
                    body: JSON.stringify({
                      profile: {
                        allergyAssessment: "none",
                        allergies: [],
                        conditionAssessment: "none",
                        chronicConditions: [],
                      },
                    }),
                  }
                : null);
      else if (
        path === "/staff/records" &&
        url.searchParams.get("kind") === "longitudinal_history" &&
        options.visitHistoryError
      ) {
        await route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Cannot load saved allergy drafts",
            },
          },
        });
        return;
      } else if (path === "/staff/records")
        data = records.filter(
          (r) =>
            r.patientId === patientId &&
            (!url.searchParams.get("visitId") ||
              (r as any).visitId === url.searchParams.get("visitId")) &&
            (!url.searchParams.get("kind") ||
              url.searchParams.get("kind")!.split(",").includes(r.kind)) &&
            (!url.searchParams.get("status") ||
              r.status === url.searchParams.get("status")),
        );
    }
    await route.fulfill({ json: { data } });
  });
  const initialDashboard = options.initialRoom
    ? page.waitForResponse((response) =>
        response.url().includes("/staff/dashboard"),
      )
    : null;
  await options.beforeOpen?.();
  await page.goto("/staff/clinical");
  if (initialDashboard) await (await initialDashboard).finished();
  return {
    writes,
    reads,
    patients,
    visits,
    orders,
    runtimeErrors,
    emit(action: string, resource = "patients") {
      socket.send(JSON.stringify({ action, resource }));
    },
    async updateFollowupTypes(types: any[]) {
      options.visitTypes = types;
      socket.send(
        JSON.stringify({
          action: "clinic.visit-types.changed",
          resource: "visit-types",
        }),
      );
    },
    async updateDiagnosisCatalog() {
      diagnosisCatalog = [
        { ...diagnosisCatalog[0], enabled: false },
        {
          id: "d2",
          nameAr: "تشخيص ثان",
          nameEn: "Second diagnosis",
          code: "TEST2",
          enabled: true,
        },
      ];
      socket.send(
        JSON.stringify({
          action: "setting.update",
          resource: "clinicalMasterData",
        }),
      );
    },
    async arrival() {
      liveRoom = {
        patientId: "p2",
        patientName: patients[1].name,
        visitId: "v2",
        enteredAt: visits[1].arrivedAt,
      };
      socket.send(
        JSON.stringify({ action: "visit.room_entry", resource: "v2" }),
      );
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} compact clinical overview displays actual history and captures an older order result`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1985, height: 1000 });
    const f = await fixture(page, {
      lang,
      vaccinationSchedule: nextVaccineSchedule,
    });
    const rooms = page.locator(".clinical-room-list");
    await expect(rooms.locator("button[data-visit-id]")).toHaveCount(3);
    await rooms.locator('[data-visit-id="v1"]').click();
    await expect(rooms.locator('[data-visit-id="v1"]')).toHaveAttribute(
      "data-priority",
      "urgent",
    );
    await expect
      .poll(() =>
        rooms
          .locator(".clinical-room-item")
          .first()
          .locator(".clinical-room-badges")
          .evaluate((row) => {
            return row.scrollWidth - row.clientWidth;
          }),
      )
      .toBeLessThanOrEqual(2);
    const overview = page.locator(".clinical-patient-summary");
    await expect(overview).toContainText("Penicillin");
    await overview
      .locator(".clinical-allergies")
      .getByRole("button", {
        name: lang === "ar" ? "التفاصيل" : "Details",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Rash");
    await page.keyboard.press("Escape");
    await expect(overview).toContainText("38.2");
    await expect(overview).toContainText("108");
    await expect(
      overview.locator(".clinical-overview-vaccines .clinical-summary-preview"),
    ).toHaveText(nextVaccineText(lang === "ar"));
    const box = await page.locator(".clinical-overview").boundingBox();
    expect(box?.height).toBeLessThanOrEqual(540);
    await page.locator(".clinical-overview").screenshot({
      path: test.info().outputPath(`clinical-overview-panel-${lang}.png`),
    });
    expect(
      f.reads.some(
        (path) => path.includes("/records?") && path.includes("kind="),
      ),
    ).toBe(true);
    await openSummaryOrder(
      page,
      lang === "ar" ? "عرض النتيجة CBC" : "View result CBC",
    );
    await expect(page.getByRole("dialog")).toContainText(
      "Synthetic secretary-entered CBC result",
    );
    await page.keyboard.press("Escape");
    await openSummaryOrder(
      page,
      lang === "ar" ? "إدخال النتيجة CRP" : "Enter result CRP",
    );
    await page
      .getByRole("dialog")
      .getByLabel(lang === "ar" ? "النتيجة" : "Result", {
        exact: true,
      })
      .fill("Physician-entered historical result");
    await page
      .getByRole("dialog")
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
        ?.body,
    ).toEqual({
      version: 4,
      result: { text: "Physician-entered historical result" },
    });
    expect(f.runtimeErrors).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`clinical-overview-${lang}.png`),
      fullPage: true,
    });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} doctor note follows the selected visit with a single-line read-only preview`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const note = "  ملاحظة الزيارة الأولى\n" + "LongNote".repeat(40);
    await fixture(page, {
      lang,
      doctorNotes: [note, "ملاحظة الزيارة الثانية", "   "],
      previousVisits: [
        {
          id: "v1-other",
          patientId: "p1",
          patientName: "آدم أحمد",
          patientDob: "2021-05-17",
          status: "in_room",
          priority: "normal",
          arrivedAt: "2026-10-17T07:29:00Z",
          doctorNote: "ملاحظة زيارة أخرى لنفس المريض",
          version: 1,
        },
      ],
    });
    const rooms = page.locator(".clinical-room-list");
    await rooms.locator('[data-visit-id="v1"]').click();
    const section = page.locator(".clinical-doctor-note");
    await expect(section).toContainText(
      lang === "ar" ? "ملاحظة للطبيب" : "Note to Doctor",
    );
    expect(await section.locator("p").textContent()).toBe(note);
    await expect(
      section.locator("input, textarea, [contenteditable=true]"),
    ).toHaveCount(0);
    expect(
      await section.locator("p").evaluate((node) => ({
        whiteSpace: getComputedStyle(node).whiteSpace,
        wrapped: node.scrollWidth <= node.clientWidth,
      })),
    ).toEqual({ whiteSpace: "nowrap", wrapped: false });
    await rooms.locator('[data-visit-id="v2"]').click();
    await expect(section).toContainText("ملاحظة الزيارة الثانية");
    await expect(section).not.toContainText("ملاحظة الزيارة الأولى");
    await section.screenshot({
      path: test.info().outputPath(`doctor-note-summary-${lang}.png`),
    });
    await rooms.locator('[data-visit-id="v3"]').click();
    await expect(section).toBeVisible();
    await expect(section.locator("p")).toHaveText(
      lang === "ar"
        ? "لم تُسجل ملاحظة للطبيب."
        : "No note to the doctor has been recorded.",
    );
    await expect(section).not.toContainText("ملاحظة الزيارة الثانية");
    await rooms.locator('[data-visit-id="v1"]').click();
    expect(await section.locator("p").textContent()).toBe(note);
    await rooms.locator('[data-visit-id="v1-other"]').click();
    await expect(section).toContainText("ملاحظة زيارة أخرى لنفس المريض");
    await expect(section).not.toContainText("ملاحظة الزيارة الأولى");
  });

test("patient switching retains clinical drafts and separates unknown from negative allergy history", async ({
  page,
}) => {
  await fixture(page);
  const rooms = page.locator(".clinical-room-list");
  await rooms.locator('[data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  const history = page.locator(
    '.clinical-treatment-plan [name="instructions"]',
  );
  await history.fill("First patient draft");
  await rooms.locator('[data-visit-id="v2"]').click();
  await expect(page.locator(".clinical-patient-summary")).not.toContainText(
    "Penicillin",
  );
  await expect(page.locator(".clinical-allergies")).toContainText(
    "لا توجد حساسية حسب التقييم المسجل",
  );
  await expect(history).toHaveValue("");
  await history.fill("Second patient draft");
  await rooms.locator('[data-visit-id="v3"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText(
    "لم تُسجل بيانات الحساسية.",
  );
  await rooms.locator('[data-visit-id="v1"]').click();
  await expect(history).toHaveValue("First patient draft");
});

test("historical measurement type changes retain visible stored values during another field update", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    changedIntakeTypes: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await expect(panel.locator('[name="notes"]')).toHaveValue("Saved text");
  await expect(panel.locator('[name="notes"]')).toHaveAttribute("type", "text");
  await expect(panel.locator('[name="linked:weight:checked"]')).toHaveValue(
    "false",
  );
  await expect(panel.locator('[name="linked:weight:method"]')).toHaveValue(
    "digital",
  );
  const originalNotes = structuredClone(
    (f.visits[0].observations as any).notes,
  );
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.locator('[name="height"]').fill("110");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="height"]')).toHaveValue("110");
  const saved = f.writes.find(
    (entry) => entry.path === "/staff/visits/v1/observations",
  )!;
  expect(saved.body.observations.notes).toEqual(originalNotes);
  expect(saved.body.observations.weight.linkedValues.checked).toBe(false);
  expect(saved.body.observations.weight.linkedValues.method).toBe("digital");
});

test("clinical measurement add-only grant controls each recorded field", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    permissions: ["patients.read", "clinical.read", "clinical.create"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  await expect(panel.locator('[name="linked:weight:checked"]')).toBeDisabled();
  await expect(panel.locator('[name="linked:weight:fresh"]')).toBeEnabled();
  await expect(panel.locator('[name="blank"]')).toBeEnabled();
  await panel.locator('[name="linked:weight:fresh"]').fill("Added detail");
  await panel.locator('[name="blank"]').fill("Added measurement");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="blank"]')).toBeDisabled();
  const added = f.writes.find(
    (entry) => entry.path === "/staff/visits/v1/observations",
  )!;
  expect(added.body.observations.weight.linkedValues.fresh).toBe(
    "Added detail",
  );
  expect(added.body.observations.blank.value).toBe("Added measurement");
  expect(added.body.observations.weight.value).toBe(18);
});

test("clinical edit-only cannot create a measurement or blank linked field", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    permissions: ["patients.read", "clinical.read", "clinical.write"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeEnabled();
  await expect(panel.locator('[name="linked:weight:checked"]')).toBeEnabled();
  await expect(panel.locator('[name="linked:weight:fresh"]')).toBeDisabled();
  await expect(panel.locator('[name="blank"]')).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Delete · Weight", exact: true }),
  ).toHaveCount(0);
  await panel.locator('[name="weight"]').fill("");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("permission");
});

test("clinical delete-only can clear a saved linked field without primary delete controls", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    permissions: ["patients.read", "clinical.read", "clinical.delete"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  await expect(panel.locator('[name="blank"]')).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Delete Chief Complaint", exact: true }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Delete · Weight", exact: true }),
  ).toHaveCount(0);
  await panel
    .getByRole("button", { name: "Delete · Verified", exact: true })
    .click();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toHaveValue("18");
  const removed = f.writes.find(
    (entry) => entry.path === "/staff/visits/v1/observations",
  )!;
  expect(removed.body.observations.weight.value).toBe(18);
  expect(removed.body.observations.weight.linkedValues).not.toHaveProperty(
    "checked",
  );
  expect(removed.body.observations.fasting.value).toBe(false);
  expect(removed.body.chiefComplaint).toBe("سعال وحرارة منذ يومين");
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} overview and measurement dialog localize opaque measurement keys and select codes`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      fullIntake: true,
      typedIntake: true,
      opaqueIntake: true,
      permissions: ["patients.read", "clinical.read"],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const summary = page.locator(".clinical-measurements");
    const primary = ar ? "مستريح" : "Rested";
    const linked = ar ? "ملاحظة مباشرة" : "Direct observation";
    await expect(summary).toContainText(primary);
    await expect(summary).toContainText(linked);
    await expect(summary).not.toContainText("measurement_opaque_1");
    await expect(summary).not.toContainText("linked_opaque_1");
    await summary
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(primary);
    await expect(dialog).toContainText(linked);
    await expect(dialog).toContainText("Retained historical value");
    const detail = dialog
      .locator(".clinical-measurement-detail")
      .filter({ hasText: primary });
    await expect(detail).toContainText(ar ? "حالة الطفل" : "Child state");
    await expect(detail).toContainText(
      ar
        ? "طريقة التقييم: ملاحظة مباشرة"
        : "Assessment method: Direct observation",
    );
    expect(f.reads).toContain("/staff/reception/intake-settings");
    expect(f.reads.some((path) => path === "/staff/settings")).toBe(false);
  });

  test(`${lang} read-only linked measurements show labels and typed values`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await fixture(page, {
      lang,
      fullIntake: true,
      typedIntake: true,
      permissions: ["patients.read", "clinical.read"],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const panel = page.locator(".clinical-intake-card");
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      ar ? "طريقة الوزن: ميزان رقمي" : "Weighing method: Digital scale",
    );
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      ar ? "تم التحقق: لا" : "Verified: No",
    );
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      ar ? "التصحيح: 0" : "Offset: 0",
    );
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      "historical: Retained detail",
    );
    await expect(panel.locator('[data-measurement="fasting"] dd')).toHaveText(
      ar ? "لا" : "No",
    );
    await expect(
      panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toHaveCount(0);
  });

  test(`${lang} typed measurements save linked fields and retain false, zero and historical values`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await fixture(page, {
      lang,
      fullIntake: true,
      typedIntake: true,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const panel = page.locator(".clinical-intake-card");
    await expect(panel.locator('[name="notes"]')).toHaveValue("Saved text");
    await expect(panel.locator('[name="fasting"]')).toHaveValue("false");
    await expect(panel.locator('[name="linked:weight:offset"]')).toHaveValue(
      "0",
    );
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await panel.locator('[name="notes"]').fill("Updated typed text");
    await panel.locator('[name="linked:notes:date"]').fill("2026-10-17");
    await panel.locator('[name="linked:weight:checked"]').selectOption("true");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(panel.locator('[name="notes"]')).toBeDisabled();
    const write = f.writes.find(
      (entry) => entry.path === "/staff/visits/v1/observations",
    )!;
    expect(write.body.observations.notes).toMatchObject({
      value: "Updated typed text",
      linkedValues: { date: "2026-10-17" },
    });
    expect(write.body.observations.fasting.value).toBe(false);
    expect(write.body.observations.weight.linkedValues).toEqual({
      method: "digital",
      checked: true,
      offset: 0,
      historical: "Retained detail",
    });
    expect(write.body.observations.customScore.value).toBe(0);
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(panel.locator('[name="notes"]')).toHaveValue(
      "Updated typed text",
    );
    await expect(panel.locator('[name="linked:weight:checked"]')).toHaveValue(
      "true",
    );
    await expect(panel.locator('[name="fasting"]')).toHaveValue("false");
    await panel.screenshot({
      path: test.info().outputPath(`typed-measurements-${lang}.png`),
    });
    const overflow = await panel.evaluate(
      (element) => element.scrollWidth > element.clientWidth + 1,
    );
    expect(overflow).toBe(false);
    expect(f.runtimeErrors).toEqual([]);
  });

  test(`${lang} doctor measurements and diagnosis share intake drafts without losing other vital signs`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1793 : 390, height: 1000 });
    const f = await fixture(page, {
      lang,
      fullIntake: true,
      defaultHeightPosture: "recumbent",
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs button");
    await expect(tabs.nth(0)).toHaveText(
      ar ? "القياسات والعلامات الحيوية" : "Measurements and Vital Signs",
    );
    await expect(tabs.nth(1)).toHaveText(
      ar ? "التاريخ المرضى" : "Medical History",
    );
    await tabs.nth(0).click();
    const panel = page.locator(".clinical-intake-card");
    await expect(panel.locator('[name="chiefComplaint"]')).toHaveCount(0);
    await expect(panel.locator(".measurement-clear")).toHaveCount(0);
    await expect(
      panel.locator('input[type="datetime-local"], [name="reason"]'),
    ).toHaveCount(0);
    await expect(
      panel.getByRole("heading", {
        name: ar ? "الشكوى والقياسات" : "Complaint and Measurements",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(panel.locator("details")).toHaveCount(0);
    const weight = panel.locator('[name="weight"]');
    const heightGroup = panel.getByRole("group", {
      name: ar ? "الطول ووضع القياس" : "Height and Posture",
      exact: true,
    });
    const posture = heightGroup.locator('[name="posture"]');
    await expect(heightGroup.locator('[name="height"]')).toHaveValue("108");
    await expect(posture).toHaveValue("standing");
    await expect(weight).toHaveValue("18");
    await expect(weight).toBeDisabled();
    await expect(panel.locator('[name="pulse"]')).toHaveValue("90");
    await expect(panel.locator('[name="oxygenSaturation"]')).toHaveValue("98");
    await expect(panel.locator('[name="customScore"]')).toHaveValue("0");
    await expect(panel.locator('[name="retiredMetric"]')).toHaveValue("7");
    const originalPulse = structuredClone(
      (f.visits[0].observations as any).pulse,
    );
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await weight.fill("20");
    await expect(panel.locator(".measurement-clear")).toHaveCount(0);
    await posture.selectOption("recumbent");
    await page
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await expect(panel.locator('[name="weight"]')).toHaveCount(0);
    await expect(panel.locator('[name="chiefComplaint"]')).toHaveValue(
      "سعال وحرارة منذ يومين",
    );
    await expect(page.locator("#clinical-tab-panel")).not.toContainText(
      ar
        ? "حدّد نوع التشخيص، ثم اختر التشخيص المسجل وأضف وصف الطبيب التفصيلي."
        : "Choose the diagnosis type and configured diagnosis, then document the physician’s detailed description.",
    );
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await panel.locator('[name="chiefComplaint"]').fill("Reviewed complaint");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: ar
          ? "القياسات والعلامات الحيوية"
          : "Measurements and Vital Signs",
        exact: true,
      })
      .click();
    await expect(weight).toBeDisabled();
    await expect(weight).toHaveValue("20");
    const write = f.writes.find(
      (w) => w.path === "/staff/visits/v1/observations",
    )!;
    expect(write.body).toMatchObject({
      version: 1,
      chiefComplaint: "Reviewed complaint",
      reason: ar
        ? "تحديث الشكوى والقياسات بواسطة الطبيب"
        : "Physician updated complaint and measurements",
    });
    expect(write.body.observations.weight.measuredAt).toBe(
      "2026-10-17T07:30:00.000Z",
    );
    expect(write.body.observations.pulse).toEqual(originalPulse);
    expect(write.body.observations.customScore.value).toBe(0);
    expect(write.body.observations.height).toMatchObject({
      value: 108,
      unit: "cm",
      posture: "recumbent",
    });
    expect(write.body.observations).not.toHaveProperty("posture");
    expect(write.body.observations.retiredMetric).toMatchObject({
      value: 7,
      unit: "mm",
    });
    await expect(page.locator(".clinical-complaint")).toContainText(
      "Reviewed complaint",
    );
    await expect(page.locator(".clinical-measurements")).toContainText("20");
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(weight).toHaveValue("20");
    await expect(posture).toHaveValue("recumbent");
    await panel.screenshot({
      path: test.info().outputPath(`height-posture-${lang}.png`),
    });
    await expect(panel.locator("details")).toHaveCount(0);
    await page
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical Examination",
        exact: true,
      })
      .click();
    await expect(page.locator("#clinical-tab-panel")).not.toContainText(
      ar
        ? "سجّل نتائج الكشف في بنود الفحص المحددة من إعدادات النظام."
        : "Document the findings in the examination fields configured in system settings.",
    );
    expect(f.runtimeErrors).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} doctor intake keeps retry hidden while the save is pending`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang, fullIntake: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const panel = page.locator(".clinical-intake-card");
    await panel
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await panel.locator('[name="weight"]').fill("22");
    let finish: (() => Promise<void>) | undefined;
    await page.route("**/api/v1/staff/visits/v1/observations", (route) => {
      finish = () => route.fallback();
    });
    try {
      await panel
        .getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        })
        .click();
      await expect.poll(() => !!finish).toBe(true);
      await expect(
        panel.getByRole("button", {
          name:
            lang === "ar" ? "إعادة المحاولة بنفس الطلب" : "Retry Same Request",
          exact: true,
        }),
      ).toHaveCount(0);
    } finally {
      await finish?.();
    }
    await expect
      .poll(
        () => f.writes.filter((w) => w.path.endsWith("/observations")).length,
      )
      .toBe(1);
    await expect(panel.locator('[name="weight"]')).toHaveValue("22");
    await expect(
      panel.getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      }),
    ).toBeVisible();
  });
}

test("doctor saves intake changes before consultation finish", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en", fullIntake: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.locator('[name="weight"]').fill("22");
  const finish = page.getByRole("button", {
    name: "Finish Consultation: " + f.patients[0].name,
    exact: true,
  });
  await finish.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "This visit has unsaved work. Save it before finishing the consultation.",
  );
  await expect(
    dialog.getByRole("button", { name: "Finish Consultation", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.writes.some((w) => w.path.endsWith("/finish"))).toBe(false);
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  await finish.click();
  await dialog
    .getByRole("button", { name: "Finish Consultation", exact: true })
    .click();
  await expect
    .poll(() => f.writes.filter((w) => w.path.endsWith("/finish")).length)
    .toBe(1);
  expect(f.writes.find((w) => w.path.endsWith("/finish"))?.body.version).toBe(
    2,
  );
});

test("read-only doctor sees all intake without an edit action", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    permissions: ["patients.read", "clinical.read"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await expect(panel).not.toContainText("سعال وحرارة منذ يومين");
  await expect(panel).toContainText("Pulse");
  await expect(panel).toContainText("90");
  await expect(panel).toContainText("Oxygen Saturation");
  await expect(panel).toContainText("98");
  await expect(panel).toContainText("retiredMetric");
  await expect(
    panel.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Diagnosis", exact: true }).click();
  await expect(panel).toContainText("سعال وحرارة منذ يومين");
  await expect(panel).not.toContainText("Pulse");
  await expect(panel.locator("input, textarea, button")).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("doctor intake drafts stay with their visit and conflicts preserve entered measurements", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    intakeConflict: true,
  });
  const room = page.locator(".clinical-room-list");
  await room.locator('[data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  const weight = panel.locator('[name="weight"]');
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await weight.fill("21");
  await room.locator('[data-visit-id="v2"]').click();
  await expect(weight).toHaveValue("18");
  await expect(weight).toBeDisabled();
  await room.locator('[data-visit-id="v1"]').click();
  await expect(weight).toHaveValue("21");
  await expect(weight).toBeDisabled();
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast.error")).toContainText(
    "Synthetic visit changed",
  );
  await expect(weight).toHaveValue("21");
  await expect(panel.locator('[name="reason"]')).toHaveCount(0);
  expect(f.writes.filter((w) => /\/observations$/.test(w.path))).toHaveLength(
    1,
  );
  expect(f.writes.find((w) => /\/observations$/.test(w.path))?.path).toBe(
    "/staff/visits/v1/observations",
  );
});

for (const lang of ["ar", "en"] as const) {
  for (const kind of ["allergy", "condition"] as const)
    test(`${lang} saving a current ${kind} keeps previous visit entries in the summary and details`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const allergy = kind === "allergy";
      const waitForHistory = () =>
        page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            url.pathname === "/api/v1/staff/records" &&
            url.searchParams.get("kind") === "longitudinal_history" &&
            !url.searchParams.has("visitId")
          );
        });
      await fixture(page, {
        lang,
        noSavedProfile: true,
        summaryRecords: [
          {
            id: "previous-history",
            patientId: "p1",
            visitId: "previous-visit",
            kind: "longitudinal_history",
            status: "saved",
            version: 1,
            createdAt: "2026-10-01T09:00:00Z",
            body: JSON.stringify({
              profile: {
                allergyAssessment: "recorded",
                allergies: [
                  {
                    name: "Penicillin",
                    reaction: "Previous rash",
                    severity: "mild",
                  },
                ],
                conditionAssessment: "recorded",
                chronicConditions: [
                  {
                    name: "Asthma",
                    status: "active",
                    notes: "Previous follow-up",
                  },
                ],
              },
            }),
          },
        ],
      });
      const initialHistory = waitForHistory();
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await (await initialHistory).finished();
      const summary = page.locator(
        allergy ? ".clinical-allergies" : ".clinical-chronic-conditions",
      );
      const previous = allergy ? "Penicillin" : "Asthma";
      const current = allergy ? "Latex" : "Diabetes";
      await expect(summary).toContainText(previous);
      await page
        .getByRole("button", {
          name: ar ? "التاريخ المرضى" : "Medical History",
          exact: true,
        })
        .click();
      const form = page.locator("#clinical-tab-panel").getByRole("form", {
        name: allergy
          ? ar
            ? "الحساسية"
            : "Allergies"
          : ar
            ? "الأمراض المزمنة"
            : "Chronic Conditions",
        exact: true,
      });
      await form
        .getByLabel(
          allergy ? (ar ? "المسبب" : "Allergen") : ar ? "المرض" : "Condition",
          { exact: true },
        )
        .fill(current);
      await expect(summary).not.toContainText(current);
      const savedHistory = waitForHistory();
      await form
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await (await savedHistory).finished();
      await expect(summary).toContainText(current);
      await expect(summary).toContainText(previous);
      await summary
        .getByRole("button", { name: ar ? "التفاصيل" : "Details", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(current);
      await expect(dialog).toContainText(previous);
      await expect(dialog).toContainText(
        allergy ? "Previous rash" : "Previous follow-up",
      );
      await expect(dialog.locator(".clinical-history-detail-card")).toHaveCount(
        2,
      );
      await expect(dialog.locator(".clinical-history-detail-count")).toHaveText(
        "2",
      );
      await page.keyboard.press("Escape");
      const reloadedHistory = waitForHistory();
      await page.reload();
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await (await reloadedHistory).finished();
      await expect(summary).toContainText(current);
      await expect(summary).toContainText(previous);
      await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
      await expect(summary).not.toContainText(current);
      await expect(summary).not.toContainText(previous);
    });

  test(`${lang} saved allergy record appears immediately in the patient summary without signing`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang, noSavedProfile: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    const form = page.locator("#clinical-tab-panel form").first();
    await expect(form.locator('[name="allergyAssessment"]')).toHaveCount(0);
    await expect(
      form.getByRole("button", {
        name: lang === "ar" ? "إضافة" : "Add",
        exact: true,
      }),
    ).toHaveCount(0);
    const entry = form.locator('[data-kind="allergy"]');
    await entry
      .getByLabel(lang === "ar" ? "المسبب" : "Allergen", { exact: true })
      .fill("Latex");
    await entry
      .getByLabel(lang === "ar" ? "التفاعل" : "Reaction", { exact: true })
      .fill("Itching");
    await entry
      .getByLabel(lang === "ar" ? "الشدة" : "Severity", { exact: true })
      .fill("moderate");
    const banner = page.locator(".clinical-allergies");
    await expect(banner).not.toContainText("Latex");
    await form
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect
      .poll(
        () =>
          f.writes.filter((w) => w.path === "/staff/clinical-profiles").length,
      )
      .toBe(1);
    await expect(banner).toContainText("Latex", { timeout: 7000 });
    await expect(banner).not.toContainText("Itching");
    await banner
      .getByRole("button", {
        name: lang === "ar" ? "التفاصيل" : "Details",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Itching");
    await page.keyboard.press("Escape");
    await expect(banner).not.toContainText(
      lang === "ar" ? "مسودة غير موقعة" : "Unsigned draft",
    );
    await expect(banner).toHaveAttribute("data-recorded", "true");
    expect(f.writes.some((w) => w.path.endsWith("/sign"))).toBe(false);
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(banner).toContainText("Latex");
    await expect(banner).not.toContainText(
      lang === "ar" ? "مسودة غير موقعة" : "Unsigned draft",
    );
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(banner).not.toContainText("Latex");
    await expect(banner).toContainText(
      lang === "ar" ? "لا توجد حساسية" : "No allergies",
    );
  });
}

test("history summaries include older pages and omit superseded corrections", async ({
  page,
}) => {
  await fixture(page, { lang: "en", noSavedProfile: true });
  const historyRecord = (
    id: string,
    visitId: string,
    name: string,
    extra = {},
  ) => ({
    id,
    patientId: "p1",
    visitId,
    kind: "longitudinal_history",
    status: "saved",
    createdAt: "2026-10-01T09:00:00Z",
    body: JSON.stringify({
      profile: {
        allergyAssessment: "recorded",
        allergies: [{ name, reaction: "Saved reaction" }],
        conditionAssessment: "recorded",
        chronicConditions: [{ name, status: "active" }],
      },
    }),
    ...extra,
  });
  const records = [
    historyRecord("corrected-history", "v1", "Corrected entry", {
      sourceId: "original-history",
    }),
    historyRecord("original-history", "v1", "Incorrect original"),
    historyRecord("older-history", "old-visit", "Older visit entry"),
  ];
  const offsets: number[] = [];
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("kind") !== "longitudinal_history" || query.has("visitId"))
      return route.fallback();
    const offset = Number(query.get("offset") || 0);
    offsets.push(offset);
    await route.fulfill({
      headers: {
        "X-Has-More": String(offset + 1 < records.length),
        "X-Page-Limit": "1",
      },
      json: { data: records.slice(offset, offset + 1) },
    });
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  for (const selector of [
    ".clinical-allergies",
    ".clinical-chronic-conditions",
  ]) {
    const summary = page.locator(selector);
    await expect(summary).toContainText("Corrected entry");
    await expect(summary).toContainText("Older visit entry");
    await expect(summary).not.toContainText("Incorrect original");
    await summary.getByRole("button", { name: "Details", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(".clinical-history-detail-card")).toHaveCount(
      2,
    );
    await expect(dialog).toContainText("Older visit entry");
    await expect(dialog).not.toContainText("Incorrect original");
    await page.keyboard.press("Escape");
  }
  expect(offsets).toEqual(expect.arrayContaining([0, 1, 2]));
});

test("failed history page reads never claim a negative allergy or chronic assessment", async ({
  page,
}) => {
  await fixture(page, { lang: "en", visitHistoryError: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  for (const selector of [
    ".clinical-allergies",
    ".clinical-chronic-conditions",
  ]) {
    const summary = page.locator(selector);
    await expect(summary.getByRole("alert")).toContainText(
      "Cannot load saved allergy drafts",
    );
    await expect(summary).not.toContainText("No allergies");
    await expect(summary).not.toContainText("No chronic conditions");
  }
});

for (const savedAssessment of ["recorded", "none"] as const) {
  test(`a ${savedAssessment} saved allergy assessment supplies current details without earlier records`, async ({
    page,
  }) => {
    await fixture(page, { lang: "en", savedAssessment });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const banner = page.locator(".clinical-allergies");
    await expect(banner).not.toContainText("Penicillin");
    await expect(banner).not.toContainText("Unsigned draft");
    if (savedAssessment === "recorded") {
      await expect(banner).toContainText("Latex");
      await banner
        .getByRole("button", { name: "Details", exact: true })
        .click();
      const details = page.getByRole("dialog").locator('[data-source="saved"]');
      await expect(details).toContainText("Itching");
      await expect(details).toContainText("moderate");
      await expect(page.getByRole("dialog")).not.toContainText("Penicillin");
    } else {
      await expect(banner).toContainText(
        "No allergies in the recorded assessment",
      );
      await expect(banner).toHaveAttribute("data-recorded", "false");
    }
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} saved chronic conditions appear in the upper summary and stay with their patient`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang, noSavedProfile: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical History",
        exact: true,
      })
      .click();
    const form = page.locator("#clinical-tab-panel").getByRole("form", {
      name: ar ? "الأمراض المزمنة" : "Chronic Conditions",
      exact: true,
    });
    await expect(form.locator('[name="conditionAssessment"]')).toHaveCount(0);
    const entry = form.locator('[data-kind="condition"]');
    await entry
      .getByLabel(ar ? "المرض" : "Condition", { exact: true })
      .fill("Asthma");
    await form
      .getByRole("combobox", { name: ar ? "الحالة" : "Status", exact: true })
      .selectOption("active");
    await form
      .getByLabel(ar ? "تاريخ البداية" : "Onset Date", { exact: true })
      .fill("2020-01-02");
    await form
      .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
      .fill("Regular follow-up");
    const summary = page.locator(".clinical-chronic-conditions");
    await expect(summary).not.toContainText("Asthma");
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(summary).toContainText("Asthma");
    await expect(summary).not.toContainText("Regular follow-up");
    await summary
      .getByRole("button", { name: ar ? "التفاصيل" : "Details", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText(ar ? "نشط" : "Active");
    await expect(page.getByRole("dialog")).toContainText("2020");
    await expect(page.getByRole("dialog")).toContainText("Regular follow-up");
    await page.keyboard.press("Escape");
    await expect(summary).not.toContainText(
      ar ? "مسودة غير موقعة" : "Unsigned draft",
    );
    expect(f.writes.some((w) => w.path.endsWith("/sign"))).toBe(false);
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(summary).toContainText("Asthma");
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(summary).not.toContainText("Asthma");
    await expect(summary).toContainText(
      ar ? "لا توجد أمراض مزمنة" : "No chronic conditions",
    );
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await expect(summary).toContainText(
      ar
        ? "لم تُسجل بيانات الأمراض المزمنة."
        : "Chronic condition details have not been recorded.",
    );
  });
}

for (const savedConditionAssessment of ["recorded", "none"] as const) {
  test(`a ${savedConditionAssessment} saved chronic assessment supplies current details`, async ({
    page,
  }) => {
    await fixture(page, {
      lang: "en",
      savedConditions: true,
      savedConditionAssessment,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const summary = page.locator(".clinical-chronic-conditions");
    await expect(summary).not.toContainText("Asthma");
    if (savedConditionAssessment === "recorded") {
      await expect(summary).toContainText("Diabetes");
      await summary
        .getByRole("button", { name: "Details", exact: true })
        .click();
      await expect(
        page.getByRole("dialog").locator('[data-source="saved"]'),
      ).toContainText("Draft condition notes");
      await expect(page.getByRole("dialog")).not.toContainText("Asthma");
    } else
      await expect(summary).toContainText(
        "No chronic conditions in the recorded assessment",
      );
  });
}

test("failed current chronic-condition read does not claim a negative assessment", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    savedConditions: true,
    historyError: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const summary = page.locator(".clinical-chronic-conditions");
  await expect(summary.getByRole("alert")).toBeVisible();
  await expect(summary).not.toContainText("No chronic conditions");
});

test("finishing a visit preserves saved allergy contents and makes no record changes", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    savedAssessment: "recorded",
    noSavedProfile: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const banner = page.locator(".clinical-allergies");
  await expect(banner).toContainText("Latex");
  await expect(banner).not.toContainText("Unsigned draft");
  await page
    .getByRole("button", { name: "Finish consultation: آدم أحمد", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Finish Consultation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Medical History", exact: true })
    .click();
  await expect(banner).toContainText("Latex");
  expect(f.writes).toEqual([
    { path: "/staff/visits/v1/finish", body: { version: 1 } },
  ]);
  await expect(banner).not.toContainText("Previous signed record");
  await expect(banner).not.toContainText("Unsigned draft");
});

test("failed saved allergy reads never claim a negative assessment", async ({
  page,
}) => {
  await fixture(page, { lang: "en", historyError: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const banner = page.locator(".clinical-allergies");
  await expect(banner).toContainText("Synthetic history unavailable");
  await expect(banner).not.toContainText("No allergies");
});

test("ordered test rejects whitespace without a report", async ({ page }) => {
  const f = await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "الفحوصات", exact: true }).click();
  await page
    .locator(
      '#clinical-tab-panel [data-result-visit-id="old-visit"] > article > details > summary',
    )
    .click();
  const order = page.locator(
    '#clinical-tab-panel .clinical-investigation-order[data-order-id="order-missing"]',
  );
  await order.getByLabel("النتيجة", { exact: true }).fill("  ");
  await order.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(order.getByRole("alert")).toContainText("أدخل نتيجة الفحص");
  expect(f.writes).toHaveLength(0);
});

test("historical result conflict preserves entered text and does not switch to the current visit", async ({
  page,
}) => {
  const f = await fixture(page, { conflict: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await openSummaryOrder(page, "إدخال النتيجة CRP");
  const result = page
    .getByRole("dialog")
    .getByLabel("النتيجة", { exact: true });
  await result.fill("Preserved after conflict");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "حفظ", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Synthetic order changed",
  );
  await expect(result).toHaveValue("Preserved after conflict");
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body.version).toBe(4);
});

test("read-only doctor can view results without capture or review controls", async ({
  page,
}) => {
  await fixture(page, { permissions: ["patients.read", "clinical.read"] });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(
    page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  ).toHaveCount(0);
  await openSummaryOrder(page, "عرض النتيجة CBC");
  await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
});

test("read-only doctor can open an attachment-only result", async ({
  page,
}) => {
  await fixture(page, {
    permissions: ["patients.read", "clinical.read"],
    attachmentOnly: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await openSummaryOrder(page, "عرض النتيجة CBC");
  await expect(page.getByRole("dialog")).toContainText("CBC-report.pdf");
  await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "الفحوصات", exact: true }).click();
  await page
    .locator(
      '#clinical-tab-panel [data-result-visit-id="old-visit"] > article > details > summary',
    )
    .click();
  const saved = page.locator(
    '#clinical-tab-panel .clinical-investigation-order[data-order-id="order-result"]',
  );
  await expect(saved.locator(".clinical-test-result-form")).toHaveCount(0);
  const attachments = saved.locator(".clinical-test-attachment-list");
  await expect(attachments).toContainText("CBC-report.pdf");
  await expect(attachments.locator('input[type="file"]')).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  for (const behavior of [
    "success",
    "retry",
    "committed-edit",
    "conflict",
  ] as const)
    test(`${lang} single Save saves the result and uploads multiple test attachments (${behavior})`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const failSecond = behavior === "retry" || behavior === "committed-edit";
      const committedFailure = behavior === "committed-edit";
      const f = await fixture(page, {
        lang,
        permissions: [
          "patients.read",
          "clinical.read",
          "clinical.create",
          "clinical.write",
          "attachments.upload",
        ],
      });
      const uploads: { name: string; key: string }[] = [];
      const uploaded: Record<string, string>[] = [];
      let failOrderRefresh = false;
      let orderReads = 0;
      let conflictSent = false;
      await page.route(
        "**/api/v1/staff/test-orders/order-missing/result",
        (route) => {
          const record = f.orders.find(
            (value) => value.id === "order-missing",
          )!;
          const values = route.request().postDataJSON();
          if (behavior === "conflict" && !conflictSent) {
            conflictSent = true;
            record.version += 1;
            return route.fulfill({
              status: 409,
              json: { error: { code: "conflict", message: "Order changed" } },
            });
          }
          if (values.version !== record.version)
            return route.fulfill({
              status: 409,
              json: { error: { code: "conflict", message: "Order changed" } },
            });
          return route.fallback();
        },
      );
      await page.route("**/api/v1/staff/test-orders?**", (route) => {
        if (!new URL(route.request().url()).searchParams.has("visitId"))
          orderReads += 1;
        return failOrderRefresh
          ? route.fulfill({
              status: 503,
              json: {
                error: {
                  code: "temporary_failure",
                  message: "Order refresh failed",
                },
              },
            })
          : route.fallback();
      });
      await page.route("**/api/v1/staff/attachments?**", (route) =>
        route.fulfill({ json: { data: uploaded } }),
      );
      await page.route("**/api/v1/staff/attachments", async (route) => {
        const request = route.request();
        const body = request.postDataBuffer()!.toString("utf8");
        const name = /filename="([^"]+)"/.exec(body)![1];
        expect(body).toContain('name="patientId"\r\n\r\np1');
        expect(body).toContain('name="testOrderId"\r\n\r\norder-missing');
        uploads.push({ name, key: request.headers()["idempotency-key"] });
        const existing = uploaded.find((file) => file.name === name);
        if (existing) return route.fulfill({ json: { data: existing } });
        if (
          failSecond &&
          !committedFailure &&
          name === "second-report.png" &&
          uploads.length === 2
        ) {
          failOrderRefresh = true;
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "temporary_failure",
                message: "Second upload failed",
              },
            },
          });
        }
        const record = f.orders.find((value) => value.id === "order-missing")!;
        record.version += 1;
        record.status = "resulted";
        const document = {
          id: name,
          name,
          patientId: "p1",
          testOrderId: record.id,
        };
        uploaded.push(document);
        if (
          committedFailure &&
          name === "second-report.png" &&
          uploads.length === 2
        ) {
          failOrderRefresh = true;
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "temporary_failure",
                message: "Second upload failed",
              },
            },
          });
        }
        await route.fulfill({ json: { data: document } });
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await page
        .getByRole("button", { name: ar ? "الفحوصات" : "Tests", exact: true })
        .click();
      const order = page.locator(
        '#clinical-tab-panel .clinical-investigation-order[data-order-id="order-missing"]',
      );
      await page
        .locator(
          '#clinical-tab-panel [data-result-visit-id="old-visit"] > article > details > summary',
        )
        .click();
      await expect(
        order.locator(".clinical-ordered-test-meta"),
      ).not.toContainText(ar ? "تاريخ الزيارة:" : "Visit Date:");
      const received = order.getByLabel(ar ? "النتيجة" : "Result", {
        exact: true,
      });
      await received.fill("Result entered in the tests tab");
      const panel = order.locator(".clinical-test-attachments");
      const input = panel.locator('input[type="file"]');
      await expect(input).toBeVisible();
      await expect(input).toHaveAttribute("multiple", "");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        order.getByRole("button", {
          name: ar ? "مرفقات" : "Attachments",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        order.getByRole("button", {
          name: ar ? "رفع المرفقات" : "Upload attachments",
          exact: true,
        }),
      ).toHaveCount(0);
      const save = order.getByRole("button", {
        name: ar ? "حفظ" : "Save",
        exact: true,
      });
      await input.setInputFiles([
        {
          name: "first-report.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4 synthetic report"),
        },
        {
          name: "empty-report.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.alloc(0),
        },
      ]);
      await expect(panel.getByRole("alert")).toBeVisible();
      await save.click();
      expect(uploads).toHaveLength(0);
      expect(f.writes).toHaveLength(0);
      await input.setInputFiles([
        {
          name: "first-report.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4 synthetic report"),
        },
        {
          name: "second-report.png",
          mimeType: "image/png",
          buffer: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
            "base64",
          ),
        },
      ]);
      expect(
        await input.evaluate((node: HTMLInputElement) => node.files?.length),
      ).toBe(2);
      const readsBeforeSave = orderReads;
      await save.click();
      if (failSecond) {
        const refreshError = page
          .locator("#clinical-tab-panel")
          .getByRole("region", {
            name: ar ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results",
            exact: true,
          })
          .getByRole("alert")
          .filter({ hasText: "Order refresh failed" });
        await expect(refreshError).toBeVisible();
        await expect(received).toHaveValue("Result entered in the tests tab");
        await expect(
          order.getByRole("button", { name: ar ? "حفظ" : "Save", exact: true }),
        ).toBeDisabled();
        failOrderRefresh = false;
        await refreshError
          .getByRole("button", {
            name: ar ? "إعادة المحاولة" : "Retry",
            exact: true,
          })
          .click();
        await expect(refreshError).toHaveCount(0);
        await expect(page.locator(".toast")).toContainText(
          "Second upload failed",
        );
        await expect(order).toContainText("first-report.pdf");
        if (committedFailure)
          await received.fill("Edited result after uncertain upload");
        await save.click();
      }
      if (behavior === "conflict") {
        await expect.poll(() => orderReads).toBeGreaterThan(readsBeforeSave);
        await expect(received).toHaveValue("Result entered in the tests tab");
        await expect(save).toBeEnabled();
        await save.click();
      }
      await expect.poll(() => uploaded.length).toBe(2);
      await expect.poll(() => f.writes.length).toBe(committedFailure ? 2 : 1);
      await expect(
        order.locator(".clinical-test-attachment-list"),
      ).toContainText("second-report.png");
      expect(
        uploads.filter((value) => value.name === "first-report.pdf"),
      ).toHaveLength(1);
      const secondAttempts = uploads.filter(
        (value) => value.name === "second-report.png",
      );
      expect(secondAttempts).toHaveLength(failSecond ? 2 : 1);
      if (failSecond) expect(secondAttempts[0].key).toBe(secondAttempts[1].key);
      if (!failSecond)
        await order.screenshot({
          path: test.info().outputPath(`inline-test-attachments-${lang}.png`),
        });
      expect(f.writes[0]).toMatchObject({
        path: "/staff/test-orders/order-missing/result",
        body: {
          version: behavior === "conflict" ? 5 : 4,
          result: { text: "Result entered in the tests tab" },
        },
      });
      if (committedFailure)
        expect(f.writes[1]).toMatchObject({
          path: "/staff/test-orders/order-missing/result",
          body: {
            version: 7,
            result: { text: "Edited result after uncertain upload" },
          },
        });
      await expect(
        order.locator(".clinical-ordered-test-preview"),
      ).toContainText(
        committedFailure
          ? "Edited result after uncertain upload"
          : "Result entered in the tests tab",
      );
      expect(
        f.orders.find((value) => value.id === "order-missing")!.version,
      ).toBe(committedFailure || behavior === "conflict" ? 8 : 7);
      expect(f.runtimeErrors).toEqual([]);
    });

for (const failLatestDetail of [false, true])
  test(`document upload reconciles the original order without losing entered result text${failLatestDetail ? " when detail refresh fails" : ""}`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      failLatestDetail,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "clinical.create",
        "attachments.upload",
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await openSummaryOrder(page, "إدخال النتيجة CRP");
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("النتيجة", { exact: true })
      .fill("Typed before uploading report");
    await dialog.locator("summary").click();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "CRP-report.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic CRP report"),
    });
    await dialog.locator("details form button[type=submit]").click();
    await expect(
      dialog.getByRole("button", { name: "حفظ", exact: true }),
    ).toBeDisabled();
    if (failLatestDetail)
      await expect(
        dialog.getByRole("button", {
          name: "إعادة تحميل بيانات الفحص",
          exact: true,
        }),
      ).toBeVisible();
    await dialog
      .getByRole("button", { name: "تحميل أحدث بيانات الفحص", exact: true })
      .click();
    await expect(dialog.getByLabel("النتيجة", { exact: true })).toHaveValue(
      "Typed before uploading report",
    );
    await expect(dialog.locator('[name="reason"]')).toHaveCount(0);
    await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
        ?.body,
    ).toEqual({
      version: 5,
      result: { text: "Typed before uploading report" },
    });
  });

for (const width of [390, 768, 1440])
  test(`clinical overview keeps long content inside ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page, { longContent: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    if (width < 850) {
      expect(
        await page
          .locator(".clinical-room-item")
          .first()
          .evaluate((el) => el.getBoundingClientRect().width),
      ).toBeGreaterThanOrEqual(225);
      expect(
        await page
          .locator(".clinical-room-name > strong")
          .first()
          .evaluate((el) => el.getBoundingClientRect().width),
      ).toBeGreaterThanOrEqual(80);
    }
    const summary = page.locator(".clinical-patient-summary");
    await expect(summary).toContainText("MMR");
    const summaryLayout = await summary.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const content = element.querySelector(".clinical-overview-history-grid")!;
      element.scrollTop = 100;
      return {
        scrollHeight: element.scrollHeight,
        height: element.clientHeight,
        scrollTop: element.scrollTop,
        bottom: bounds.bottom,
        contentBottom: content.getBoundingClientRect().bottom,
      };
    });
    expect(summaryLayout.scrollHeight).toBeLessThanOrEqual(
      summaryLayout.height + 1,
    );
    expect(summaryLayout.scrollTop).toBe(0);
    expect(summaryLayout.contentBottom).toBeLessThanOrEqual(
      summaryLayout.bottom,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: test.info().outputPath(`clinical-overview-${width}.png`),
      fullPage: true,
    });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} room panel fits a single patient card and expands for multiple patients`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const f = await fixture(page, { lang, roomDetails: true });
    const room = page.locator(".clinical-room-list");
    const cards = room.locator(".clinical-room-item");
    const summary = page.locator(".clinical-patient-summary");
    await expect(cards).toHaveCount(3);
    await room.locator('[data-visit-id="v1"]').click();
    await expect(summary).toContainText("سعال وحرارة منذ يومين");

    const checkSharedHeight = () =>
      expect
        .poll(async () =>
          Math.abs(
            (await room.boundingBox())!.height -
              (await summary.boundingBox())!.height,
          ),
        )
        .toBeLessThanOrEqual(1);
    await checkSharedHeight();

    f.visits[1].status = "completed";
    f.visits[2].status = "completed";
    await f.arrival();
    await expect(cards).toHaveCount(1);
    const checkCardHeight = () =>
      expect
        .poll(() =>
          room.evaluate((panel) => {
            const card = panel.querySelector(".clinical-room-item")!;
            const style = getComputedStyle(panel);
            return (
              panel.getBoundingClientRect().bottom -
              card.getBoundingClientRect().bottom -
              parseFloat(style.paddingBottom) -
              parseFloat(style.borderBottomWidth)
            );
          }),
        )
        .toBeCloseTo(0, 0);
    await checkCardHeight();
    await page.setViewportSize({ width: 390, height: 1000 });
    await checkCardHeight();
    await page.setViewportSize({ width: 1440, height: 1000 });

    f.visits[1].status = "in_room";
    await f.arrival();
    await expect(cards).toHaveCount(2);
    await checkSharedHeight();
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 768, 1440])
    test(`${lang} vertical room list matches patient summary height and preserves the home room order at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const extraVisits = Array.from({ length: 5 }, (_, index) => ({
        id: `room-extra-${index}`,
        patientId: `room-patient-${index}`,
        patientName: `Synthetic room patient ${index}`,
        patientNumber: `${3000 + index}`,
        patientDob: "2021-05-17",
        status: "in_room",
        lifecycle: "open",
        version: 1,
        arrivedAt: "2026-10-17T06:00:00Z",
        roomSessions: [
          { enteredAt: `2026-10-17T07:${26 + index}:00Z`, exitedAt: null },
        ],
      }));
      const f = await fixture(page, {
        lang,
        roomDetails: true,
        previousVisits: extraVisits,
      });
      const room = page.locator(".clinical-room-list");
      const viewport = room.locator(".clinical-room-scroll");
      const summary = page.locator(".clinical-patient-summary");
      await expect(room.locator(".clinical-room-option")).toHaveCount(8);
      await expect
        .poll(() =>
          room
            .locator(".clinical-room-option")
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getAttribute("data-visit-id")),
            ),
        )
        .toEqual(f.visits.map((visit) => visit.id));
      const checkHeight = async () => {
        await expect
          .poll(async () =>
            Math.abs(
              (await room.boundingBox())!.height -
                (await summary.boundingBox())!.height,
            ),
          )
          .toBeLessThanOrEqual(1);
      };
      await checkHeight();
      await room.locator('[data-visit-id="v1"]').click();
      await expect(room.locator('[data-visit-id="v1"]')).toHaveAttribute(
        "aria-pressed",
        "true",
        { timeout: 15000 },
      );
      await expect(page.locator(".clinical-complaint")).toContainText(
        "سعال وحرارة منذ يومين",
      );
      await checkHeight();
      const layout = await viewport.evaluate((node) => {
        const cards = Array.from(
          node.querySelectorAll(".clinical-room-item"),
          (card) => card.getBoundingClientRect(),
        );
        return {
          vertical: cards.every(
            (card, index) => !index || card.top >= cards[index - 1].bottom,
          ),
          overflow: node.scrollHeight > node.clientHeight,
          horizontalOverflow: node.scrollWidth - node.clientWidth,
          overflowY: getComputedStyle(node).overflowY,
          scrollbar: getComputedStyle(node).scrollbarWidth,
        };
      });
      expect(layout).toEqual({
        vertical: true,
        overflow: true,
        horizontalOverflow: 0,
        overflowY: "auto",
        scrollbar: "none",
      });
      await page.locator(".clinical-patient-panels").screenshot({
        path: test
          .info()
          .outputPath(`vertical-room-panels-${lang}-${width}.png`),
      });
      await expect(
        room.locator(".clinical-room-patients > button"),
      ).toHaveCount(0);
      await viewport.hover();
      const pagePosition = await page.evaluate(() => window.scrollY);
      await page.mouse.wheel(0, 800);
      await expect
        .poll(() => viewport.evaluate((node) => node.scrollTop))
        .toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(pagePosition);
      await viewport.evaluate((node) => (node.scrollTop = node.scrollHeight));
      expect(await viewport.evaluate((node) => node.scrollTop)).toBeGreaterThan(
        0,
      );
      await expect(room.locator('[data-visit-id="v1"]')).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      const before = await room
        .locator(".clinical-room-option")
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-visit-id")),
        );
      f.visits.unshift({
        ...extraVisits[0],
        id: "room-latest",
        patientId: "room-latest-patient",
        patientName: "Newest room patient",
        arrivedAt: "2026-10-17T05:00:00Z",
        roomSessions: [{ enteredAt: "2026-10-17T07:31:00Z", exitedAt: null }],
      } as any);
      await f.arrival();
      await expect(room.locator(".clinical-room-option")).toHaveCount(9);
      await expect
        .poll(() =>
          room
            .locator(".clinical-room-option")
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getAttribute("data-visit-id")),
            ),
        )
        .toEqual(["room-latest", ...before]);
      await expect(room.locator('[data-visit-id="v1"]')).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await checkHeight();
      Object.assign(
        f.visits.find((visit) => visit.id === "v2")!,
        {
          roomSessions: [
            {
              enteredAt: "2026-10-17T06:00:00Z",
              exitedAt: "2026-10-17T06:30:00Z",
            },
            { enteredAt: "2026-10-17T07:32:00Z", exitedAt: null },
          ],
        },
      );
      await f.arrival();
      await expect
        .poll(() =>
          room
            .locator(".clinical-room-option")
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getAttribute("data-visit-id")),
            ),
        )
        .toEqual(["room-latest", ...before]);
      await page.setViewportSize({
        width: width === 1440 ? 390 : 1440,
        height: 1000,
      });
      await checkHeight();
      await room.screenshot({
        path: test.info().outputPath(`vertical-room-${lang}-${width}.png`),
      });
      expect(f.writes).toEqual([]);
      expect(f.runtimeErrors).toEqual([]);
    });

test("new room arrival does not steal the selected patient or clinical draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  const history = page.locator(
    '.clinical-treatment-plan [name="instructions"]',
  );
  await history.fill("Preserve selected patient during live updates");
  f.visits.unshift(f.visits.pop()!);
  const dashboard = page.waitForResponse((r) =>
    r.url().includes("/staff/dashboard"),
  );
  await f.arrival();
  await dashboard;
  await expect(
    page.locator('.clinical-room-list [data-visit-id="v1"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator(
      '.clinical-room-list [data-visit-id="v1"] .clinical-room-name > strong',
    ),
  ).toHaveText("آدم أحمد");
  await expect(history).toHaveValue(
    "Preserve selected patient during live updates",
  );
});

test("empty room and history errors remain explicit and usable", async ({
  page,
}) => {
  await fixture(page, { empty: true });
  await expect(
    page.locator('.clinical-patient-summary[data-empty="true"]'),
  ).toBeVisible();
  await expect(page.locator(".clinical-workflow-tabs")).toBeVisible();
  await expect(page.locator(".clinical-room-option")).toHaveCount(0);
  await expect(
    page.locator(".clinical-room-list > header").getByRole("timer"),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("failed allergy history never becomes a negative assessment", async ({
  page,
}) => {
  await fixture(page, { historyError: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText(
    "Synthetic history unavailable",
  );
  await expect(page.locator(".clinical-allergies")).not.toContainText(
    "لا توجد حساسية",
  );
});

test("write-only doctor does not request protected longitudinal history", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "clinical.write"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText("غير متاح");
  await expect(page.locator(".clinical-diagnosis-summary")).toContainText(
    "غير متاحة",
  );
  await expect(page.locator(".clinical-plan-summary")).toContainText(
    "غير متاحة",
  );
  expect(
    f.reads.filter((path) =>
      /clinical-profiles|\/records\?|\/growth/.test(path),
    ),
  ).toEqual([]);
  await page
    .locator(".clinical-overview-tests")
    .getByRole("button", { name: "الكل", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "عرض النتيجة CBC", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  ).toHaveCount(0);
});

for (const width of [390, 1985])
  test(`dark overview retains native theme and exposes all recorded measurements at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.addInitScript(() =>
      localStorage.setItem("praxisrx-theme", "dark"),
    );
    await fixture(page, { longContent: width === 390 });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    if (width === 390) {
      await page
        .locator(".clinical-measurements")
        .getByRole("button", { name: "عرض", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toContainText("98 بالمائة");
      await page.keyboard.press("Escape");
    } else {
      const measurements = page.locator(".clinical-measurements");
      for (const value of ["18", "38.2", "108"]) {
        await expect(measurements).toContainText(value);
      }
    }
    await page.screenshot({
      path: test.info().outputPath("clinical-overview-dark.png"),
      fullPage: true,
    });
  });

async function openSummaryOrder(page: Page, name: string) {
  await page
    .locator(".clinical-overview-tests")
    .getByRole("button", { name: /^(الكل|All)$/, exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name, exact: true })
    .click();
}
