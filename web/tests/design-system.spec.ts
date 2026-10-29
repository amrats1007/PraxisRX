import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { administrationApplications } from "../src/administration-model";
import { openApplicationStates } from "./helpers/application-access-fixture";
import {
  registrationDesignFixture,
  serveRegistrationBuild,
} from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
const captureRoot = "../.local/design-audit-20261018/verified";
const captureDirectory = () => `${captureRoot}/${test.info().project.name}`;
const clinic = {
  nameAr: "عيادة مراجعة التصميم",
  nameEn: "Design review clinic",
  physicianNameAr: "طبيب الاختبار",
  physicianNameEn: "Synthetic physician",
  specialtyAr: "طب الأطفال",
  specialtyEn: "Pediatrics",
  address: "عنوان تجريبي",
  addressEn: "Synthetic address",
  phones: [{ number: "+201000000001", kind: "mobile" }],
  emails: [{ address: "clinic@example.test" }],
  services: [
    { nameAr: "متابعة الطفل", nameEn: "Child follow-up", enabled: true },
  ],
};
const patient = {
  id: "p1",
  patientNumber: "2046",
  name: "طفل مراجعة التصميم",
  dob: "2022-05-17",
  gender: "male",
  phone: "+201000000001",
  version: 1,
};
const fields = [
  {
    key: "chiefComplaint",
    nameAr: "الشكوى الرئيسية",
    nameEn: "Chief complaint",
    required: true,
  },
  {
    key: "weight",
    nameAr: "الوزن",
    nameEn: "Weight",
    unit: "kg",
    required: true,
  },
  {
    key: "height",
    nameAr: "الطول",
    nameEn: "Height",
    unit: "cm",
    required: true,
    defaultPosture: "standing",
  },
];
const masters = {
  diagnoses: [
    {
      id: "d1",
      nameAr: "تشخيص تجريبي",
      nameEn: "Synthetic diagnosis",
      code: "TEST",
      enabled: true,
    },
  ],
  medications: [],
  allergens: [],
  investigations: [],
  examinationFields: [
    {
      id: "exam",
      nameAr: "نتيجة الفحص",
      nameEn: "Examination finding",
      type: "textarea",
      enabled: true,
    },
  ],
  medicalHistoryFields: [
    {
      id: "allergyHistory",
      nameAr: "الحساسية",
      nameEn: "Allergies",
      type: "allergies",
      enabled: true,
    },
    {
      id: "chronicConditionHistory",
      nameAr: "الأمراض المزمنة",
      nameEn: "Chronic conditions",
      type: "chronic_conditions",
      enabled: true,
    },
    {
      id: "birthHistory",
      nameAr: "تاريخ الولادة",
      nameEn: "Birth history",
      type: "textarea",
      enabled: true,
    },
    {
      id: "medicalHistory",
      nameAr: "التاريخ المرضي",
      nameEn: "Medical history",
      type: "textarea",
      enabled: true,
    },
  ],
};
const schedule = {
  days: [0, 2],
  opens: "09:00",
  closes: "15:00",
  weeklyHours: [
    { day: 0, opens: "09:00", closes: "15:00" },
    { day: 2, opens: "09:00", closes: "15:00" },
  ],
  visitTypes: [
    {
      id: "exam",
      nameAr: "كشف",
      nameEn: "Examination",
      enabled: true,
      durationMinutes: 20,
      urgentDurationMinutes: 20,
      priceMinor: 25000,
      urgentPriceMinor: 30000,
      requiredFields: [],
    },
  ],
  dailyLimits: [{ day: 0, normal: 10, urgent: 2, visitTypes: [] }],
  portalLimits: { daily: 5, total: 12, visitTypes: [] },
};
const observations = {
  weight: { value: 18, unit: "kg", measuredAt: "2026-10-18T08:00:00Z" },
  height: {
    value: 108,
    unit: "cm",
    posture: "standing",
    measuredAt: "2026-10-18T08:00:00Z",
  },
};
const visit = {
  id: "v1",
  patientId: patient.id,
  patientName: patient.name,
  patientNumber: patient.patientNumber,
  patientDob: patient.dob,
  status: "in_room",
  priority: "normal",
  arrivedAt: "2026-10-18T08:00:00Z",
  chiefComplaint: "متابعة دورية للطفل",
  observations,
  requirements: ["chiefComplaint", "weight", "height"],
  version: 1,
};

async function fixture(
  page: Page,
  options: {
    role?: string;
    portal?: string;
    lang?: string;
    authenticated?: boolean;
    setup?: boolean;
  } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveRegistrationBuild(page);
  await page.addInitScript((lang) => {
    localStorage.setItem("praxisrx-language", lang);
    localStorage.setItem("praxisrx-theme", "light");
  }, options.lang || "ar");
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.routeWebSocket("**/api/v1/guardian/events", () => {});
  const settings = {
    clinic,
    schedule,
    vitals: { fields },
    clinicalMasterData: masters,
    security: {},
    stock: { nearExpiryDays: 30 },
    paymentChannels: [],
    refundPolicy: {},
    "growth.optionalMetrics": [],
    _versions: {
      clinic: 1,
      schedule: 1,
      vitals: 1,
      clinicalMasterData: 1,
      security: 1,
      stock: 1,
      paymentChannels: 1,
      refundPolicy: 1,
      "growth.optionalMetrics": 1,
    },
  };
  const official = JSON.parse(
    await readFile("../internal/documents/growthdata/references.json", "utf8"),
  );
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    if (req.method() !== "GET")
      throw new Error("Design review must remain read-only: " + path);
    let data: any = [];
    if (path === "/setup")
      data = { required: !!options.setup, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic,
        schedule,
        visitTypes: schedule.visitTypes,
        policies: [],
      };
    else if (path.endsWith("/auth/me")) {
      if (options.authenticated === false)
        return route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized" } },
        });
      data = {
        actor: {
          id: "design-review",
          name: "مستخدم تجريبي",
          portal: options.portal || "staff",
          workspaceRole: options.role || "doctor",
          permissions: ["*"],
          mustChangePassword: false,
        },
        csrf: "synthetic",
      };
    } else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path === "/staff/settings") data = settings;
    else if (path === "/staff/clinical-master-data")
      data = { version: 1, value: masters };
    else if (path.endsWith("/clinical-profiles")) data = null;
    else if (path.endsWith("/patients/p1")) data = patient;
    else if (path.endsWith("/patients") || path.endsWith("/children"))
      data = [patient];
    else if (path.endsWith("/visits")) data = [visit];
    else if (path.endsWith("/preparation"))
      data = {
        visit,
        intake: {
          observations,
          chiefComplaint: visit.chiefComplaint,
          requirements: visit.requirements,
          fields,
          version: 1,
        },
      };
    else if (path.endsWith("/intake-settings"))
      data = { fields, visitTypes: schedule.visitTypes };
    else if (path.endsWith("/dashboard"))
      data = {
        counts: {
          appointmentsToday: 1,
          waiting: 1,
          inRoom: 1,
          completedToday: 0,
        },
        room: visit,
        queue: [visit],
      };
    else if (path.endsWith("/reception/day"))
      data = {
        day: "2026-10-18",
        serverNow: "2026-10-18T09:00:00Z",
        nextDayAt: "2026-10-18T21:00:00Z",
        rows: [
          {
            ...visit,
            kind: "visit",
            visitId: "v1",
            canonicalPatientId: "p1",
            status: "waiting",
            slotAt: visit.arrivedAt,
            visitType: "exam",
          },
        ],
        counts: {
          waiting: 1,
          expected: 0,
          inRoom: 0,
          postConsultation: 0,
          previous: 0,
        },
        room: null,
        hasMore: false,
      };
    else if (path.endsWith("/reception/preferences"))
      data = {
        version: 1,
        layout: "split",
        queueShare: 55,
        density: "comfortable",
        columns: ["name", "status", "arrival"],
        views: [],
      };
    else if (path.endsWith("/register") || path.endsWith("/profile"))
      data = null;
    else if (path.endsWith("/financial-summary")) data = {};
    else if (path.endsWith("/chat"))
      data = [{ id: "design-thread", title: "محادثة مراجعة التصميم" }];
    else if (path.endsWith("/messages"))
      data = [
        {
          id: "design-message",
          body: "رسالة تجريبية لمراجعة وضوح النص واتساق حجمه.",
          actorId: "synthetic-staff",
          createdAt: "2026-10-18T08:00:00Z",
        },
      ];
    else if (path.endsWith("/growth"))
      data = {
        enabled: true,
        sex: "male",
        currentReference: "CDC",
        references: official.packs.map((p: any) => ({
          ...p,
          packId: p.reference,
          ageMinDays: p.reference === "CDC" ? 731 : 0,
          ageMaxDaysExclusive: p.reference === "WHO" ? 731 : undefined,
          tables: p.data.tables.filter(
            (t: any) =>
              t.sex === "male" &&
              ["weight", "height", "weightForLength"].includes(t.metric),
          ),
        })),
        officialCharts: official.officialCharts.filter(
          (c: any) => c.sex === "male",
        ),
        bands: [
          { z: -2, percentile: 2.275 },
          { z: 0, percentile: 50 },
          { z: 2, percentile: 97.725 },
        ],
        points: [],
      };
    await route.fulfill({
      json: { data },
      headers: { "X-Has-More": "false", "X-Page-Limit": "200" },
    });
  });
  return { errors };
}

async function settled(page: Page) {
  await expect(page.locator("main")).toBeVisible();
  await expect(page.locator(".state .spin")).toHaveCount(0, { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
}

async function capture(page: Page, id: string) {
  await settled(page);
  await mkdir(captureDirectory(), { recursive: true });
  await page.screenshot({
    path: `${captureDirectory()}/${id}.png`,
    fullPage: true,
    animations: "disabled",
  });
  const metrics = await page.evaluate(() => ({
    width: innerWidth,
    overflow: document.documentElement.scrollWidth - innerWidth,
    items: Array.from(
      document.querySelectorAll(
        "main h1,main h2,main h3,main .field > span,main input,main select,main textarea,main th,main td",
      ),
    )
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 3 && r.height > 3;
      })
      .map((el) => {
        const s = getComputedStyle(el);
        return {
          tag: el.tagName,
          text: (el.textContent || el.getAttribute("name") || "")
            .trim()
            .slice(0, 60),
          font: s.fontSize,
          line: s.lineHeight,
          height: Math.round(el.getBoundingClientRect().height),
        };
      }),
  }));
  await writeFile(
    `${captureDirectory()}/${id}.json`,
    JSON.stringify(metrics, null, 2),
  );
  return metrics;
}

test("typography stays consistent between history and diagnosis", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/staff/clinical");
  await settled(page);
  await page
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  const history = page.locator(".medical-history-narrative .field > span");
  await expect(history.first()).toBeVisible();
  const historySize = await history
    .first()
    .evaluate((el) => getComputedStyle(el).fontSize);
  await capture(page, "clinical-history");
  await page.getByRole("button", { name: "التشخيص", exact: true }).click();
  const label = page.locator(".encounter-form .field > span").first();
  await expect(label).toBeVisible();
  await capture(page, "clinical-diagnosis");
  expect(historySize).toBe("14px");
  await expect(label).toHaveCSS("font-size", historySize);
  await expect(page.locator(".encounter-form select").first()).toHaveCSS(
    "font-size",
    "16px",
  );
  const heights = await page
    .locator(".encounter-form select")
    .evaluateAll((nodes) =>
      nodes.map((el) => Math.round(el.getBoundingClientRect().height)),
    );
  expect(new Set(heights)).toEqual(new Set([48]));
});

test("administration applications and every section share readable forms", async ({
  page,
}) => {
  test.setTimeout(300000);
  const f = await fixture(page);
  const widths: { id: string; overflow: number }[] = [];
  for (const app of administrationApplications) {
    for (const section of [undefined, ...app.sections.map((s) => s.id)]) {
      await page.goto(
        `/staff/admin/${app.id}${section ? "?section=" + section : ""}`,
      );
      await settled(page);
      const id = `admin-${app.id}${section ? "-" + section : ""}`;
      const metrics = await capture(page, id);
      widths.push({ id, overflow: metrics.overflow });
      await expect(page.locator(".administration-app-title h1")).toHaveCSS(
        "font-size",
        "24px",
      );
      for (const heading of await page.locator("main h2").all())
        await expect(heading).toHaveCSS("font-size", "18px");
      const labels = await page
        .locator("main .field > span")
        .evaluateAll((nodes) =>
          nodes
            .filter((el) => el.getBoundingClientRect().width > 3)
            .map((el) => getComputedStyle(el).fontSize),
        );
      expect(
        labels.filter((size) => size !== "14px"),
        id + " labels",
      ).toEqual([]);
      const controls = await page
        .locator(
          'main .field > input:not([type="checkbox"]):not([type="radio"]),main .field > select,main .field > textarea',
        )
        .evaluateAll((nodes) =>
          nodes
            .filter((el) => el.getBoundingClientRect().width > 3)
            .map((el) => getComputedStyle(el).fontSize),
        );
      expect(
        controls.filter((size) => size !== "16px"),
        id + " controls",
      ).toEqual([]);
    }
  }
  expect(widths.filter((x) => x.overflow > 1)).toEqual([]);
  expect(f.errors).toEqual([]);
});

for (const width of [1440, 768, 390]) {
  test(`workspace reflow at ${width}px`, async ({ page }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width, height: 960 });
    const f = await fixture(page);
    for (const location of [
      "/staff/dashboard",
      "/staff/patient-file",
      "/staff/clinical",
    ]) {
      await page.goto(location);
      const metrics = await capture(
        page,
        `${width}-${location.split("/").pop()}`,
      );
      expect(metrics.overflow, location).toBeLessThanOrEqual(1);
    }
    for (const name of [
      "التاريخ المرضى",
      "الفحص الطبى",
      "التشخيص",
      "خطة العلاج",
      "النمو",
      "الروشتة",
      "الفحوصات المطلوبة",
      "التطعيم",
      "متابعة",
    ]) {
      await page.getByRole("button", { name, exact: true }).click();
      const metrics = await capture(page, `${width}-clinical-${name}`);
      expect(metrics.overflow, name).toBeLessThanOrEqual(1);
    }
    expect(f.errors).toEqual([]);
  });
}

test("reception uses the shared type scale", async ({ page }) => {
  const f = await fixture(page, { role: "assistant" });
  await page.goto("/staff/reception");
  await capture(page, "reception");
  await expect(page.locator("html")).toHaveCSS("font-size", "16px");
  expect(f.errors).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`clinic setup and its contact rows reflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    const f = await fixture(page, { setup: true, authenticated: false });
    await page.goto("/");
    await expect(page.locator(".setup-page")).toBeVisible();
    await page.getByRole("button", { name: "إضافة وسيلة إتصال" }).click();
    await page.getByRole("button", { name: "إضافة بريد إلكتروني" }).click();
    await page.getByRole("button", { name: "إضافة خدمة" }).click();
    await page
      .locator(".clinic-hours-row")
      .first()
      .getByRole("checkbox")
      .check();
    const metrics = await capture(page, `${width}-clinic-setup`);
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    for (const heading of await page.locator(".setup-section h2").all())
      await expect(heading).toHaveCSS("font-size", "18px");
    expect(f.errors).toEqual([]);
  });
}

test("all administration applications fit a phone", async ({ page }) => {
  test.setTimeout(300000);
  await page.setViewportSize({ width: 390, height: 960 });
  const f = await fixture(page);
  for (const app of administrationApplications) {
    for (const section of [undefined, ...app.sections.map((s) => s.id)]) {
      await page.goto(
        `/staff/admin/${app.id}${section ? "?section=" + section : ""}`,
      );
      const metrics = await capture(
        page,
        `390-admin-${app.id}${section ? "-" + section : ""}`,
      );
      expect(metrics.overflow, app.id).toBeLessThanOrEqual(1);
    }
  }
  expect(f.errors).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`new clinical definition editors reflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    const f = await fixture(page);
    await page.goto("/staff/admin/vitals");
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", { name: "القياسات والعلامات الحيوية", exact: true })
      .click();
    await page.getByRole("button", { name: "إضافة قياس", exact: true }).click();
    await page
      .getByRole("button", { name: "إضافة حقل مرتبط", exact: true })
      .click();
    await page
      .getByRole("button", { name: "إضافة حقل مرتبط", exact: true })
      .click();
    const related = page.getByRole("region", {
      name: "الحقول المرتبطة",
      exact: true,
    });
    await related.locator("select").first().selectOption("select");
    await related
      .getByRole("button", { name: "إضافة خيار", exact: true })
      .click();
    expect(
      (await capture(page, `${width}-new-measurement-linked-fields`)).overflow,
    ).toBeLessThanOrEqual(1);
    for (const app of ["examination", "medical-history"]) {
      await page.goto(`/staff/admin/${app}`);
      await page
        .getByRole("button", { name: "إضافة بند", exact: true })
        .click();
      expect(
        (await capture(page, `${width}-new-${app}-field`)).overflow,
      ).toBeLessThanOrEqual(1);
    }
    expect(f.errors).toEqual([]);
  });
}

for (const width of [1440, 390]) {
  test(`guardian pages reflow at ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 960 });
    const f = await fixture(page, { portal: "guardian" });
    for (const location of [
      "home",
      "children",
      "appointments",
      "records",
      "finance",
      "chat",
      "profile",
    ]) {
      await page.goto("/guardian/" + location);
      if (location === "chat") {
        await page
          .locator(".thread")
          .filter({ hasText: "محادثة مراجعة التصميم" })
          .click();
        await expect(page.locator(".message p")).toHaveCSS("font-size", "16px");
        await expect(page.locator(".message small")).toHaveCSS(
          "font-size",
          "13px",
        );
      }
      const metrics = await capture(page, `${width}-guardian-${location}`);
      expect(metrics.overflow, location).toBeLessThanOrEqual(1);
      await expect(page.locator("html")).toHaveCSS("font-size", "16px");
    }
    expect(f.errors).toEqual([]);
  });
}

test("public pages, Arabic and English, and dark forms stay readable", async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await fixture(page, { authenticated: false });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    for (const location of ["/", "/staff/login", "/guardian/login"]) {
      await page.goto(location);
      const metrics = await capture(
        page,
        `${width}-public-${location.replaceAll("/", "-") || "home"}`,
      );
      expect(metrics.overflow, location).toBeLessThanOrEqual(1);
    }
    await page
      .getByRole("button", { name: "إنشاء حساب ولي أمر", exact: true })
      .click();
    await expect(page.locator(".register-page")).toBeVisible();
    for (const [name, value] of Object.entries({
      name: "ولي أمر تجريبي",
      phone: "01012345678",
      identity: "12345678901234",
      address: "عنوان تجريبي",
    }))
      await page.locator(`[name="${name}"]`).fill(value);
    expect(
      (await capture(page, `${width}-guardian-register-identity`)).overflow,
    ).toBeLessThanOrEqual(1);
    await page.locator('.register-page button[type="submit"]').click();
    await page.locator('[name="username"]').fill("syntheticguardian");
    await page.locator('[name="password"]').fill("SyntheticPassword123!");
    await page.locator('[name="confirm"]').fill("SyntheticPassword123!");
    expect(
      (await capture(page, `${width}-guardian-register-account`)).overflow,
    ).toBeLessThanOrEqual(1);
    await page.locator('.register-page button[type="submit"]').click();
    expect(
      (await capture(page, `${width}-guardian-register-policies`)).overflow,
    ).toBeLessThanOrEqual(1);
  }
  await page.goto("/staff/login");
  await page.getByRole("button", { name: "اللغة", exact: true }).click();
  await capture(page, "390-login-english");
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await capture(page, "390-login-english-dark");
  expect(f.errors).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`patient registration dialogs fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await registrationDesignFixture(page);
    await mkdir(captureDirectory(), { recursive: true });
    const actions = page.locator(".reception-heading-actions button");
    const count = await actions.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await actions.nth(i).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await dialog.screenshot({
        path: `${captureDirectory()}/${width}-registration-dialog-${i}.png`,
        animations: "disabled",
      });
      const overflow = await dialog.evaluate(
        (el) => el.scrollWidth - el.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
      await expect(dialog.locator("input").first()).toHaveCSS(
        "font-size",
        "16px",
      );
      await dialog.locator(".modal-close").click();
      await expect(dialog).toHaveCount(0);
    }
  });
}
