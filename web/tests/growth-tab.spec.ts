import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { cloneGrowthReference } from "../src/growth/growth-standards-model";

test.use({ serviceWorkers: "block" });

test("entering 33 for an unrecorded BMI persists its recovery draft without an error", async ({
  page,
}) => {
  const f = await growthFixture(page, "ar", undefined, undefined, undefined, {
    dobEstimated: true,
  });
  const { bmi: _bmi, ...observations } = f.current().observations;
  f.update({ observations });
  await page.route("**/api/v1/staff/drafts/key", (route) =>
    route.fulfill({
      json: {
        data: {
          version: 1,
          userId: "reception-1",
          keyId: "abcdefghijklmnop",
          key: Buffer.alloc(32, 7).toString("base64url"),
        },
      },
    }),
  );
  await page.reload();
  await page
    .locator('.clinical-room-list [data-visit-id="growth-now"]')
    .click();
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "النمو", exact: true })
    .click();
  await page.locator('[name="growthMetric"]').selectOption("bmi");
  await expect(page.locator('[name="growthValue"]')).toHaveValue("");
  await page.locator('[name="growthValue"]').fill("33");
  await expect
    .poll(() =>
      page.evaluate(async (rawKey) => {
        const rows: any[] = await new Promise((resolve, reject) => {
          const request = indexedDB.open("praxisrx-protected-drafts-v1", 1);
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result,
              tx = db.transaction("snapshots", "readonly"),
              read = tx.objectStore("snapshots").getAll();
            read.onsuccess = () => resolve(read.result);
            tx.oncomplete = () => db.close();
          };
        });
        const row = rows.find((row) => row.ownerId === "reception-1");
        if (!row) return "";
        const key = await crypto.subtle.importKey(
          "raw",
          Uint8Array.from(atob(rawKey), (c) => c.charCodeAt(0)),
          "AES-GCM",
          false,
          ["decrypt"],
        );
        const plaintext = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: row.iv,
            additionalData: new TextEncoder().encode(
              JSON.stringify([
                1,
                row.id,
                row.ownerId,
                row.keyId,
                row.updatedAt,
              ]),
            ),
          },
          key,
          row.ciphertext,
        );
        const snapshot = JSON.parse(new TextDecoder().decode(plaintext));
        return (
          Object.entries<any>(snapshot.clinical).find(([key]) =>
            key.endsWith("|growth|bmi"),
          )?.[1].fields.value || ""
        );
      }, Buffer.alloc(32, 7).toString("base64")),
    )
    .toBe("33");
  await expect(page.locator('.toast[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[name="growthValue"]')).toHaveValue("33");
  expect(f.saved).toHaveLength(0);
});

test("saving a first measurement keeps its score visible during refresh", async ({
  page,
}) => {
  const f = await growthFixture(page);
  f.update({ observations: {} });
  const panel = page.locator(".growth-panel");
  await expect(panel.locator('[name="growthValue"]')).toHaveValue("");
  await panel.locator('[name="growthValue"]').fill("12");
  await expect(panel.locator(".growth-score")).toBeVisible();
  await panel
    .getByRole("button", { name: "Save", exact: true })
    .scrollIntoViewIfNeeded();
  await page.route("**/api/v1/staff/visits?**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fallback();
  });
  await page.evaluate(() => {
    const w = window as any;
    w.missingScore = false;
    w.editorPositions = [];
    const sample = () => {
      w.editorPositions.push(
        document
          .querySelector(".growth-encounter-editor")!
          .getBoundingClientRect().top,
      );
      w.growthFrame = requestAnimationFrame(sample);
    };
    sample();
    w.scoreObserver = new MutationObserver(() => {
      if (!document.querySelector(".growth-score")) w.missingScore = true;
    });
    w.scoreObserver.observe(document.querySelector(".growth-panel"), {
      childList: true,
      subtree: true,
    });
  });
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.saved.length).toBe(1);
  await expect(panel.locator('[name="growthValue"]')).toHaveValue("12");
  await expect(
    panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(await page.evaluate(() => (window as any).missingScore)).toBe(false);
  const positions = await page.evaluate(() => {
    const w = window as any;
    cancelAnimationFrame(w.growthFrame);
    return w.editorPositions as number[];
  });
  expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(
    2,
  );
});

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
  theme = "light",
  patientPatch: Record<string, unknown> = {},
) {
  await serveRegistrationBuild(page);
  const fixture = await receptionFixture(page, {
    permissions,
    role: "doctor",
    path: "/staff/clinical",
    lang,
    theme,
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
    ...patientPatch,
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
    updatePrevious: (visitId: string, patch: any) => {
      const index = previous.findIndex((visit) => visit.id === visitId);
      if (index < 0) throw new Error(`Unknown synthetic visit: ${visitId}`);
      previous[index] = { ...previous[index], ...patch };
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

for (const lang of ["ar", "en"] as const) {
  test(`${lang} growth scores follow saved points, reference changes and unsaved previews`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    const f = await growthFixture(page, lang);
    const panel = page.locator(".growth-panel");
    const score = panel.locator(".growth-score");
    await expect(score).toContainText("WHO 2006");
    await expect(score.locator(".growth-score-values")).toContainText(
      lang === "ar" ? "الدرجة المعيارية" : "Z-Score",
    );
    await expect(score).toHaveAttribute(
      "aria-label",
      lang === "ar" ? "المئين والدرجة المعيارية" : "Percentile and Z-Score",
    );
    await score.locator("summary").click();
    const lms = score.locator(".growth-score-lms");
    await expect(lms).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    await expect(lms.locator("bdi")).toHaveAttribute("dir", "ltr");
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() =>
          lms.evaluate((element, ar) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const line = range.getBoundingClientRect();
            const container = element.getBoundingClientRect();
            return Math.abs(
              ar ? container.right - line.right : line.left - container.left,
            );
          }, lang === "ar"),
        )
        .toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({ width: 390, height: 1000 });
    const saved =
      (await score.locator(".growth-score-values").textContent()) || "";
    await panel.locator('[name="growthReference"]').selectOption("cdc");
    await expect(score).toContainText("CDC 2000");
    await expect(score).toContainText(lang === "ar" ? "تاريخية" : "legacy");
    await panel.locator('[name="growthReference"]').selectOption("who");
    await expect(score.locator(".growth-score-values")).toHaveText(saved);
    await panel.locator('[name="growthValue"]').fill("14");
    await expect(score).toContainText(
      lang === "ar" ? "معاينة غير محفوظة" : "Unsaved Preview",
    );
    await expect(
      panel.locator(".growth-editor-heading .growth-preview-label"),
    ).toHaveText(lang === "ar" ? "معاينة غير محفوظة" : "Unsaved Preview");
    // Visit measurement comes first, then its score: side by side on wide
    // screens, stacked on phones; the chart stays below both.
    const measureLayout = () =>
      panel.evaluate((root) => {
        const box = (selector: string) =>
          root.querySelector(selector)!.getBoundingClientRect();
        const editor = box(".growth-encounter-editor");
        const score = box(".growth-score");
        const rtl = getComputedStyle(root).direction === "rtl";
        return {
          order: [box(".growth-toolbar").top, editor.top, box(".growth-chart").top],
          sameRow: Math.abs(editor.top - score.top) < 1,
          stacked: editor.bottom <= score.top,
          editorFirst: rtl ? editor.left > score.left : editor.left < score.left,
        };
      });
    const narrow = await measureLayout();
    expect([...narrow.order].sort((a, b) => a - b)).toEqual(narrow.order);
    expect(narrow.stacked).toBe(true);
    await page.setViewportSize({ width: 1280, height: 1000 });
    await expect.poll(async () => (await measureLayout()).sameRow).toBe(true);
    const wide = await measureLayout();
    expect([...wide.order].sort((a, b) => a - b)).toEqual(wide.order);
    expect(wide.editorFirst).toBe(true);
    await page.setViewportSize({ width: 390, height: 1000 });
    await expect(score.locator(".growth-score-values")).not.toHaveText(saved);
    expect(f.saved).toHaveLength(0);
    await panel
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      })
      .click();
    await expect(score.locator(".growth-score-values")).toHaveText(saved);
    await panel.locator('[data-growth-history-visit="growth-before"]').click();
    await expect(score).toContainText("366");
    await expect(panel.locator(".growth-history thead")).toContainText(
      lang === "ar" ? "الدرجة المعيارية" : "Z-Score",
    );
    const dimensions = await panel.evaluate((e) => ({
      width: e.getBoundingClientRect().width,
      viewport: window.innerWidth,
    }));
    expect(dimensions.width).toBeLessThanOrEqual(dimensions.viewport);
    if (lang === "ar")
      await panel.screenshot({ path: "../.tmp/growth-score-ar.png" });
  });
}

test("estimated birth dates show a reason instead of scores", async ({
  page,
}) => {
  await growthFixture(page, "en", undefined, undefined, "light", {
    dobEstimated: true,
  });
  await expect(page.locator(".growth-score")).toContainText(
    "Date of birth is estimated",
  );
  await expect(page.locator(".growth-score-values")).toHaveCount(0);
});

test("a missing selected-visit measurement never borrows an earlier growth score", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await expect(panel.locator(".growth-score-values")).toBeVisible();
  f.update({ observations: {} });
  await expect(panel.locator(".growth-score")).toHaveCount(0);
  const previous = panel.locator('[data-growth-history-visit="growth-before"]');
  await expect(previous).toBeVisible();
  await previous.click();
  await expect(panel.locator(".growth-score")).toContainText("366");
});

test("custom references and older WHO observations never fabricate scores; CDC high BMI stays bounded", async ({
  page,
}) => {
  const custom = cloneGrowthReference("who");
  const f = await growthFixture(page, "en", undefined, {
    defaultReference: custom.id,
    defaultMetric: "weight",
    references: [custom],
  });
  const panel = page.locator(".growth-panel");
  const score = panel.locator(".growth-score");
  await expect(score).toContainText("LMS coefficients");
  await expect(score.locator(".growth-score-values")).toHaveCount(0);
  await panel.locator('[name="growthReference"]').selectOption("who");
  f.update({
    observations: {
      weight: { value: 14, unit: "kg", measuredAt: "2027-01-01T09:00:00Z" },
      bmi: { value: 40, unit: "kg/m²", measuredAt: "2027-01-01T09:00:00Z" },
    },
  });
  await expect(score).toContainText("before age two");
  await panel.locator('[name="growthReference"]').selectOption("cdc");
  await expect(score).toContainText("CDC 2000");
  await panel.locator('[name="growthMetric"]').selectOption("bmi");
  await expect(score).toContainText("Above the 95th percentile");
  await expect(score.locator(".growth-score-values")).toContainText(">95");
  expect(f.saved).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const) {
  for (const width of [390, 1440])
    test(`${lang} ${width}px growth overview compares saved measurements while keeping draft previews separate`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await growthFixture(page, lang);
      const panel = page.locator(".growth-panel");
      const overview = panel.locator(".growth-overview");
      const weight = panel.locator('[data-growth-metric="weight"]');
      await expect(weight.locator(".growth-saved-value")).toHaveText("12");
      await expect(weight.locator(".growth-overview-unit")).toHaveText(
        lang === "ar" ? "كيلوجرام" : "kg",
      );
      await expect(overview.locator(".growth-overview-source")).toHaveCount(0);
      await expect(weight.locator(".growth-overview-metadata")).toHaveText(
        /^(العمر|Age): /,
      );
      await expect(
        weight.locator(".growth-overview-metadata > span"),
      ).toHaveCount(1);
      await expect(weight.locator(".growth-overview-comparison")).toContainText(
        lang === "ar"
          ? "التغير عن القياس السابق +2 كيلوجرام"
          : "Change Since Previous +2 kg",
      );
      await expect(
        overview.locator('[data-growth-metric="height"] .growth-overview-unit'),
      ).toHaveText(lang === "ar" ? "سنتيمتر" : "cm");
      await expect(
        overview.locator('[data-growth-metric="bmi"] .growth-overview-unit'),
      ).toHaveText(lang === "ar" ? "كيلوجرام/متر مربع" : "kg/m²");
      await expect(weight).toContainText("181");
      const valueLines = await overview
        .locator(".growth-saved-value")
        .evaluateAll((nodes) =>
          nodes.map((node) => ({
            height: node.getBoundingClientRect().height,
            lineHeight: parseFloat(getComputedStyle(node).lineHeight),
          })),
        );
      for (const value of valueLines)
        expect(value.height).toBeLessThanOrEqual(value.lineHeight + 1);
      await overview.screenshot({
        path: test.info().outputPath(`growth-overview-${lang}-${width}.png`),
      });
      await expect(panel.locator(".growth-editor-heading")).not.toContainText(
        lang === "ar" ? "المحفوظ" : "Saved",
      );
      await expect(
        panel.locator('[data-growth-metric="weight"] .growth-saved-value'),
      ).toHaveText("12");
      await expect(
        panel.locator(".growth-editor .field > span").first(),
      ).toHaveText(lang === "ar" ? "الوزن · كيلوجرام" : "Weight · kg");

      await panel.locator('input[name="growthValue"]').fill("12.5");
      await expect(weight.locator(".growth-saved-value")).toHaveText("12");
      await expect(
        panel.locator('[data-growth-point="growth-now"]'),
      ).toHaveAttribute("data-value", "12.5");
      await panel.locator('select[name="growthMetric"]').selectOption("bmi");
      await expect(
        panel.locator('[data-growth-metric="bmi"] .growth-saved-value'),
      ).toHaveText("17.4");
      await expect(
        panel.locator(".growth-editor .field > span").first(),
      ).toHaveText(
        lang === "ar" ? "مؤشر كتلة الجسم · كيلوجرام/متر مربع" : "BMI · kg/m²",
      );
      await panel.locator(".growth-encounter-editor").screenshot({
        path: test
          .info()
          .outputPath(`growth-editor-units-${lang}-${width}.png`),
      });
      expect(f.saved).toHaveLength(0);
    });

  test(`${lang} growth overview does not borrow an older value when the current visit has no measurement`, async ({
    page,
  }) => {
    const f = await growthFixture(page, lang);
    const { weight: _weight, ...observations } = f.current().observations;
    f.update({ version: 5, observations });
    const panel = page.locator(".growth-panel");
    const weight = panel.locator('[data-growth-metric="weight"]');
    await expect(weight).toContainText(
      /Not Recorded|No measurement|غير مسجل|لم يُسجل/,
    );
    await expect(weight).not.toContainText(/10\s*kg/);
    await expect(panel.locator('input[name="growthValue"]')).toHaveValue("");
    await expect(
      panel.locator('[data-growth-point="growth-before"]'),
    ).toHaveAttribute("data-value", "10");
    expect(f.saved).toHaveLength(0);
  });

  test(`${lang} chart inspection is read-only until chart editing is explicitly enabled`, async ({
    page,
  }) => {
    const f = await growthFixture(page, lang);
    const panel = page.locator(".growth-panel");
    const mode = panel.getByRole("button", {
      name: lang === "ar" ? "تعديل على المنحنى" : "Edit on Chart",
      exact: true,
    });
    const svg = panel.locator(".growth-chart svg");
    await expect(mode).toHaveAttribute("aria-pressed", "false");
    await svg.scrollIntoViewIfNeeded();
    let box = (await svg.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12");
    expect(f.saved).toHaveLength(0);

    await mode.click();
    await expect(mode).toHaveAttribute("aria-pressed", "true");
    await svg.scrollIntoViewIfNeeded();
    box = (await svg.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await expect(panel.locator('input[name="growthValue"]')).not.toHaveValue(
      "12",
    );
    await expect(
      panel.locator('[data-growth-metric="weight"] .growth-saved-value'),
    ).toHaveText("12");
    expect(f.saved).toHaveLength(0);
    await panel
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      })
      .click();
    await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12");
    await expect(mode).toHaveAttribute("aria-pressed", "false");
    expect(f.saved).toHaveLength(0);
  });

  test(`${lang} growth overview chart and history remain usable on wide and narrow screens`, async ({
    page,
  }) => {
    const f = await growthFixture(
      page,
      lang,
      undefined,
      undefined,
      lang === "en" ? "dark" : "light",
    );
    const panel = page.locator(".growth-panel");
    await expect(panel.locator(".growth-overview")).toBeVisible();
    await expect(panel.locator(".growth-history table")).toBeVisible();
    for (const viewport of [
      { width: 1440, height: 1000, name: "wide" },
      { width: 390, height: 844, name: "narrow" },
    ]) {
      await page.setViewportSize(viewport);
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      await panel
        .locator('button[data-growth-history-visit="growth-before"]')
        .click();
      await expect(
        panel.locator('[data-growth-point="growth-before"]'),
      ).toHaveAttribute("aria-pressed", "true");
      await page.screenshot({
        path: test
          .info()
          .outputPath(`growth-workspace-${lang}-${viewport.name}.png`),
        fullPage: true,
      });
    }
    expect(f.saved).toHaveLength(0);
  });
}

test("growth history selection synchronizes chart points and reveals measurements outside the recent range", async ({
  page,
}) => {
  const f = await growthFixture(page);
  f.update({
    version: 5,
    arrivedAt: "2026-07-01T09:00:00Z",
    observations: {
      ...f.current().observations,
      weight: { value: 12, unit: "kg", measuredAt: "2026-07-01T08:55:00Z" },
    },
  });
  const panel = page.locator(".growth-panel");
  const range = panel.locator('select[name="growthRange"]');
  const older = panel.locator(
    'button[data-growth-history-visit="growth-before"]',
  );
  const current = panel.locator(
    'button[data-growth-history-visit="growth-now"]',
  );
  await expect(range).toHaveValue("age");
  await expect(panel.locator("[data-growth-point]")).toHaveCount(2);
  await range.selectOption("recent");
  await expect(panel.locator('[data-growth-point="growth-now"]')).toBeVisible();
  await expect(
    panel.locator('[data-growth-point="growth-before"]'),
  ).toHaveCount(0);

  await older.click();
  await expect(older).toHaveAttribute("aria-pressed", "true");
  await expect(
    panel.locator('[data-growth-point="growth-before"]'),
  ).toBeVisible();
  await expect(
    panel.locator('[data-growth-point="growth-before"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    panel.locator('[data-growth-point="growth-before"]'),
  ).toHaveAttribute("data-selected", "true");
  await expect(current).toHaveAttribute("aria-pressed", "false");

  await range.selectOption("all");
  await expect(panel.locator("[data-growth-point]")).toHaveCount(2);
  await panel.locator('[data-growth-point="growth-now"]').click();
  await expect(current).toHaveAttribute("aria-pressed", "true");
  await expect(older).toHaveAttribute("aria-pressed", "false");
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12");
  expect(f.saved).toHaveLength(0);
});

test("selecting visible history measurements preserves the chosen chart range", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  const range = panel.locator('select[name="growthRange"]');
  const previous = panel.locator(
    'button[data-growth-history-visit="growth-before"]',
  );
  await previous.click();
  await expect(range).toHaveValue("age");
  await range.selectOption("recent");
  await previous.click();
  await expect(range).toHaveValue("recent");
  await expect(
    panel.locator('[data-growth-point="growth-before"]'),
  ).toHaveAttribute("aria-pressed", "true");
  expect(f.saved).toHaveLength(0);
});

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
          ? /لا يتوفر منحنى CDC لمؤشر كتلة الجسم لهذا العمر/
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
    const history = panel.locator(".growth-history");
    const currentRow = history.locator("tbody tr").filter({
      has: page.locator('[data-growth-history-visit="growth-now"]'),
    });
    const headers =
      lang === "ar"
        ? [
            "تاريخ القياس",
            "العمر وقت القياس",
            "القيمة",
            "المئين",
            "الدرجة المعيارية",
          ]
        : [
            "Measured at",
            "Age at Measurement",
            "Value",
            "Percentile",
            "Z-Score",
          ];
    await expect(currentRow.locator("td").nth(2)).toHaveText(
      lang === "ar" ? "12 كيلوجرام" : "12 kg",
    );
    await expect(history.getByRole("columnheader")).toHaveText(headers);
    await expect(currentRow.getByRole("cell")).toHaveCount(5);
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
    await expect(currentRow.locator("td").nth(2)).toHaveText(
      lang === "ar" ? "83 سنتيمتر" : "83 cm",
    );
    await expect(history.getByRole("columnheader")).toHaveText([
      ...headers,
      lang === "ar" ? "الوضعية" : "Posture",
    ]);
    await expect(currentRow.getByRole("cell")).toHaveCount(6);
    await panel.locator('select[name="growthMetric"]').selectOption("bmi");
    await expect(currentRow.locator("td").nth(2)).toHaveText(
      lang === "ar" ? "17.4 كيلوجرام/متر مربع" : "17.4 kg/m²",
    );
    await expect(history.getByRole("columnheader")).toHaveText(headers);
    expect(f.saved).toEqual([]);
  });

for (const lang of ["ar", "en"])
  test(`${lang} growth measurement dates show the day without a clock time`, async ({
    page,
  }) => {
    await growthFixture(page, lang);
    const panel = page.locator(".growth-panel");
    const day = lang === "ar" ? "2025/07/01" : "01/07/2025";
    await expect(
      panel.locator('button[data-growth-history-visit="growth-now"]'),
    ).toHaveText(day);
    await expect(
      panel.locator('[data-growth-point="growth-now"]'),
    ).toHaveAttribute(
      "data-tooltip",
      `${day} · 12 ${lang === "ar" ? "كيلوجرام" : "kg"}`,
    );
    await panel
      .locator('button[data-growth-history-visit="growth-now"]')
      .click();
    await expect(panel.locator(".growth-point-details")).toContainText(day);
    await expect(panel.locator(".growth-score-heading")).toContainText(day);
  });

test("growth saves only the chosen measurement and retains measurement time and the complaint", async ({
  page,
}) => {
  const f = await growthFixture(page);
  const panel = page.locator(".growth-panel");
  await panel.getByLabel("Weight · kg", { exact: true }).fill("12.25");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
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
  await panel.getByRole("button", { name: "Save", exact: true }).click();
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
    panel.getByRole("button", { name: "Save", exact: true }),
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
    panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(f.saved).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} height history details identify missing posture without changing the measurement`, async ({
    page,
  }) => {
    const f = await growthFixture(page, lang);
    f.updatePrevious("growth-before", {
      observations: {
        weight: { value: 10, unit: "kg", measuredAt: "2025-01-01T09:00:00Z" },
        height: { value: 75, unit: "cm", measuredAt: "2025-01-01T09:00:00Z" },
      },
    });
    f.update({
      version: 5,
      observations: {
        ...f.current().observations,
        height: { value: 83, unit: "cm", measuredAt: "2025-07-01T08:55:00Z" },
      },
    });
    const panel = page.locator(".growth-panel");
    await panel.locator('select[name="growthMetric"]').selectOption("height");
    for (const visitId of ["growth-before", "growth-now"]) {
      const historyButton = panel.locator(
        `button[data-growth-history-visit="${visitId}"]`,
      );
      const row = panel.locator(".growth-history tbody tr").filter({
        has: page.locator(`button[data-growth-history-visit="${visitId}"]`),
      });
      await expect(row).toContainText(
        lang === "ar" ? "غير مسجلة" : "Not Recorded",
      );
      await historyButton.click();
      await expect(panel.locator(".growth-point-details")).toContainText(
        lang === "ar" ? "الوضعية غير مسجلة" : "Posture Not Recorded",
      );
    }
    await expect(panel.locator('input[name="growthValue"]')).toHaveValue("83");
    await expect(panel.locator(".growth-editor select")).toHaveValue("");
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
    panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.saved.length).toBe(1);
  expect(f.saved[0].observations.height).toMatchObject({
    value: 83.5,
    posture: "standing",
  });
});

for (const lang of ["ar", "en"])
  test(`${lang} growth chart warns in a chart note when a height posture does not fit the reference`, async ({
    page,
  }) => {
    const f = await growthFixture(page, lang);
    f.update({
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
    const note = panel.locator(".growth-posture-note");
    await expect(note).toHaveText(
      lang === "ar"
        ? "بعض قياسات الطول لا تطابق وضعية القياس المطلوبة للمنحنى؛ راجع الاستلقاء أو الوقوف في القياس المسجل."
        : "Some length/height measurements do not match the chart posture; review the recorded lying or standing measurement.",
    );
    await expect(note).toBeVisible();
    // The warning shares the chart note bar rather than plain muted text.
    await expect(
      panel.locator(".growth-chart .growth-posture-note"),
    ).toHaveCount(1);
    await expect(panel.locator(".growth-posture-note")).toHaveCSS(
      "border-left-color",
      /rgba?\(|#|rgb/,
    );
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
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByText(/Saving could not be confirmed/)).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Save", exact: true }),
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
  const svg = panel.locator(".growth-chart svg");
  await panel
    .getByRole("button", { name: "تعديل على المنحنى", exact: true })
    .click();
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
    panel.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Edit on Chart", exact: true }),
  ).toBeDisabled();
  await panel.locator('select[name="growthRange"]').selectOption("all");
  await panel
    .locator('button[data-growth-history-visit="growth-before"]')
    .click();
  await expect(
    panel.locator('[data-growth-point="growth-before"]'),
  ).toHaveAttribute("aria-pressed", "true");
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
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Visit changed on another screen" }),
  ).toContainText("Visit changed on another screen");
  await expect(panel.locator('input[name="growthValue"]')).toHaveValue("12.5");
  expect(f.current().observations.weight.value).toBe(12);
  await panel.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    panel.locator('[data-growth-point="growth-now"]'),
  ).toHaveAttribute("data-value", "12");
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} growth charts explain the WHO transition at 24 months without changing measurements`, async ({
    page,
  }) => {
    const f = await growthFixture(
      page,
      lang,
      undefined,
      undefined,
      lang === "en" ? "dark" : "light",
    );
    const panel = page.locator(".growth-panel");
    const marker = panel.locator('line[data-growth-transition="24"]');
    const note = panel.locator(".growth-transition-note");
    for (const metric of ["height", "bmi"] as const) {
      await panel.locator('[name="growthMetric"]').selectOption(metric);
      await panel.locator('[name="growthRange"]').selectOption("all");
      await expect(marker).toHaveCount(1);
      await expect(panel.locator(".growth-reference-transition")).toBeVisible();
      await expect(note).toContainText(
        lang === "ar" ? "24 شهرًا" : /24 months/i,
      );
      await expect(note).toContainText(
        lang === "ar" ? "مستلقيًا" : "recumbent",
      );
      await expect(note).toContainText(lang === "ar" ? "واقفًا" : "standing");
      if (metric === "height") await expect(note).toContainText("0.7");
      else await expect(note).toContainText("BMI");
      const badge = panel.locator(".growth-transition-label");
      await badge.hover();
      const hint = page.getByRole("tooltip");
      await expect(hint).toBeVisible();
      const badgeBox = (await badge.boundingBox())!;
      const hintBox = (await hint.boundingBox())!;
      expect(
        Math.min(
          Math.abs(hintBox.y - badgeBox.y - badgeBox.height),
          Math.abs(badgeBox.y - hintBox.y - hintBox.height),
        ),
      ).toBeLessThanOrEqual(10);
      await page.mouse.move(0, 0);
      const position = await marker.evaluate((line) => {
        const svg = (line as SVGLineElement).ownerSVGElement!;
        return (
          (Number(line.getAttribute("x1")) - 54) /
          (svg.viewBox.baseVal.width - 38 - 54)
        );
      });
      expect(position).toBeCloseTo(24 / 228, 6);
      await expect(panel.locator('input[name="growthValue"]')).toHaveValue(
        metric === "height" ? "83" : "17.4",
      );
      const edit = panel.getByRole("button", {
        name: lang === "ar" ? "تعديل على المنحنى" : "Edit on Chart",
        exact: true,
      });
      await edit.click();
      await panel.locator(".growth-transition-label").click();
      await expect(panel.locator('input[name="growthValue"]')).toHaveValue(
        metric === "height" ? "83" : "17.4",
      );
      const intersection = await panel
        .locator('path[data-percentile="50"]')
        .first()
        .evaluate((path) => {
          const curve = path as SVGPathElement;
          const point = curve.getPointAtLength(curve.getTotalLength());
          const transformed = point.matrixTransform(curve.getScreenCTM()!);
          return { x: transformed.x, y: transformed.y };
        });
      await page.mouse.click(intersection.x, intersection.y);
      await expect(panel.locator('input[name="growthValue"]')).toHaveValue(
        metric === "height" ? "83" : "17.4",
      );
      await edit.click();
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true);
        await panel.locator(".growth-chart").screenshot({
          path: test
            .info()
            .outputPath(`growth-transition-${metric}-${lang}-${width}.png`),
        });
      }
      const plot = panel.locator(".growth-chart svg");
      await expect(plot).toHaveAttribute(
        "aria-describedby",
        (await note.getAttribute("id")) as string,
      );
    }
    expect(f.saved).toHaveLength(0);
  });
}

test("growth transition explanations require the official table pair and both sides in view", async ({
  page,
}) => {
  const copy = cloneGrowthReference("who");
  const f = await growthFixture(page, "en", undefined, {
    defaultReference: "who",
    defaultMetric: "weight",
    references: [copy],
  });
  const panel = page.locator(".growth-panel");
  const marker = panel.locator('[data-growth-transition="24"]');
  await panel.locator('[name="growthMetric"]').selectOption("height");
  await expect(marker).toHaveCount(0); // Infant viewport ends at the transition.
  await panel.locator('[name="growthRange"]').selectOption("all");
  await expect(marker).toHaveCount(1);
  await panel.locator('[name="growthReference"]').selectOption(copy.id);
  await expect(marker).toHaveCount(0);
  await expect(panel.locator(".growth-transition-note")).toHaveCount(0);
  await panel.locator('[name="growthReference"]').selectOption("cdc");
  await panel.locator('[name="growthMetric"]').selectOption("bmi");
  await expect(marker).toHaveCount(0);
  await panel.locator('[name="growthReference"]').selectOption("who");
  await panel.locator('[name="growthRange"]').selectOption("all");
  await expect(marker).toHaveCount(1);
  f.update({
    version: 5,
    observations: {
      ...f.current().observations,
      bmi: { value: 17.4, unit: "kg/m²", measuredAt: "2028-01-01T08:55:00Z" },
    },
  });
  await panel.locator('[name="growthRange"]').selectOption("recent");
  await expect(marker).toHaveCount(0);
  await expect(panel.locator(".growth-transition-note")).toHaveCount(0);
  await panel.locator('[name="growthRange"]').selectOption("all");
  await panel.locator('[name="growthMetric"]').selectOption("weight");
  await expect(marker).toHaveCount(0);
  await panel
    .locator('[name="growthMetric"]')
    .selectOption("headCircumference");
  await expect(marker).toHaveCount(0);
  expect(f.saved).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} CDC charts distinguish the height transition from the BMI reference start`, async ({
    page,
  }) => {
    const f = await growthFixture(
      page,
      lang,
      undefined,
      undefined,
      lang === "en" ? "dark" : "light",
    );
    const measuredAt = "2027-04-01T08:55:00Z";
    f.update({
      version: 5,
      observations: {
        ...f.current().observations,
        height: { value: 98, unit: "cm", posture: "standing", measuredAt },
        bmi: { value: 17.4, unit: "kg/m²", measuredAt },
      },
    });
    const panel = page.locator(".growth-panel");
    const marker = panel.locator('line[data-growth-transition="24"]');
    const note = panel.locator(".growth-transition-note");
    await panel.locator('[name="growthReference"]').selectOption("cdc");
    for (const metric of ["height", "bmi"] as const) {
      await panel.locator('[name="growthMetric"]').selectOption(metric);
      await panel.locator('[name="growthRange"]').selectOption("all");
      await expect(panel.locator('input[name="growthValue"]')).toHaveValue(
        metric === "height" ? "98" : "17.4",
      );
      await expect(marker).toHaveCount(1);
      await expect(note).toContainText("CDC");
      await expect(note).toContainText(
        lang === "ar" ? "24 شهرًا" : /24 months/i,
      );
      await expect(note).not.toContainText("WHO");
      if (metric === "height") {
        await expect(note).toContainText("0.8");
        await expect(note).toContainText(
          lang === "ar" ? "مستلقيًا" : "recumbent",
        );
        await expect(note).not.toContainText("0.7");
      } else {
        await expect(note).toContainText(lang === "ar" ? "بداية" : "starts");
        await expect(note).toContainText("BMI");
        await expect(note).not.toContainText(
          /recumbent|standing|step|مستلقيًا|واقفًا|قفزة/,
        );
      }
      const position = await marker.evaluate((line) => {
        const svg = (line as SVGLineElement).ownerSVGElement!;
        return (
          (Number(line.getAttribute("x1")) - 54) /
          (svg.viewBox.baseVal.width - 38 - 54)
        );
      });
      expect(position).toBeCloseTo(metric === "height" ? 24 / 240 : 0, 6);
      const edit = panel.getByRole("button", {
        name: lang === "ar" ? "تعديل على المنحنى" : "Edit on Chart",
        exact: true,
      });
      await edit.click();
      await panel.locator(".growth-transition-label").click();
      await expect(panel.locator('input[name="growthValue"]')).toHaveValue(
        metric === "height" ? "98" : "17.4",
      );
      await edit.click();
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true);
        await panel.locator(".growth-chart").screenshot({
          path: test.info().outputPath(`cdc-${metric}-${lang}-${width}.png`),
        });
      }
    }
    expect(f.saved).toHaveLength(0);
  });
}

test("CDC annotations respect custom references, infant BMI limits and recent viewports", async ({
  page,
}) => {
  const copy = cloneGrowthReference("cdc");
  const f = await growthFixture(page, "en", undefined, {
    defaultReference: "cdc",
    defaultMetric: "height",
    references: [copy],
  });
  const panel = page.locator(".growth-panel");
  const marker = panel.locator('[data-growth-transition="24"]');
  const note = panel.locator(".growth-transition-note");
  await expect(panel.locator('[name="growthMetric"]')).toHaveValue("height");
  await expect(marker).toHaveCount(0);
  await panel.locator('[name="growthRange"]').selectOption("all");
  await expect(marker).toHaveCount(1);
  await panel.locator('[name="growthReference"]').selectOption(copy.id);
  await expect(marker).toHaveCount(0);
  await expect(note).toHaveCount(0);
  await panel.locator('[name="growthMetric"]').selectOption("bmi");
  await expect(note).toHaveCount(0);
  await panel.locator('[name="growthReference"]').selectOption("cdc");
  await expect(panel.getByText(/CDC.*24 months/)).toBeVisible();
  await expect(panel.locator(".growth-chart svg")).toHaveCount(0);
  await expect(panel.locator('input[name="growthValue"]')).toHaveCount(0);
  await panel.locator('[name="growthRange"]').selectOption("all");
  await expect(marker).toHaveCount(1);
  await expect(note).toContainText("starts");
  f.update({
    version: 5,
    observations: {
      ...f.current().observations,
      bmi: { value: 17.4, unit: "kg/m²", measuredAt: "2028-01-01T08:55:00Z" },
    },
  });
  await panel.locator('[name="growthRange"]').selectOption("recent");
  await expect(
    panel.locator(".growth-chart svg").getByText("48", { exact: true }),
  ).toBeVisible();
  await expect(marker).toHaveCount(0);
  await expect(note).toHaveCount(0);
  expect(f.saved).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} BMI review prompt and ages follow recorded measurements without saving`, async ({
    page,
  }) => {
    const f = await growthFixture(page, lang);
    const panel = page.locator(".growth-panel");
    const warning = panel.locator(".growth-bmi-warning");
    const heading = panel.locator(".growth-score-heading");
    // 12 kg and 83 cm give 17.42 kg/m², matching the recorded 17.4.
    await panel.locator('[name="growthMetric"]').selectOption("bmi");
    await expect(panel.locator('[name="growthValue"]')).toHaveValue("17.4");
    await expect(warning).toHaveCount(0);
    await expect(heading).toContainText(lang === "ar" ? "18 شهر" : "18 months");
    await panel.locator('[name="growthValue"]').fill("19.6");
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(
      lang === "ar" ? "17.4 كيلوجرام/متر مربع" : "17.4 kg/m²",
    );
    await panel
      .getByRole("button", { name: lang === "ar" ? "إلغاء" : "Cancel" })
      .click();
    await expect(warning).toHaveCount(0);
    // From age two, ages read as completed years and months.
    const measuredAt = "2027-04-01T08:55:00Z";
    f.update({
      version: 5,
      observations: {
        weight: { value: 15, unit: "kg", measuredAt },
        height: { value: 98, unit: "cm", posture: "standing", measuredAt },
        bmi: { value: 17.4, unit: "kg/m²", measuredAt },
      },
    });
    await panel.locator('[name="growthReference"]').selectOption("cdc");
    await expect(heading).toContainText(
      lang === "ar" ? "3 سنوات و3 أشهر" : "3 years 3 months",
    );
    // 15 kg and 98 cm give 15.6 kg/m², so the recorded 17.4 is flagged.
    await expect(warning).toContainText(
      lang === "ar" ? "15.6 كيلوجرام/متر مربع" : "15.6 kg/m²",
    );
    expect(f.saved).toHaveLength(0);
  });
}
