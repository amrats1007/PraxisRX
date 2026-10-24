import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { writeFile } from "node:fs/promises";

let profileSession:
  | Awaited<
      ReturnType<import("@playwright/test").BrowserContext["newCDPSession"]>
    >
  | undefined;
test.afterEach(async () => {
  if (!profileSession) return;
  const { profile } = await profileSession.send("Profiler.stop");
  const profilePath = test.info().outputPath("browser-cpu-profile.json");
  await writeFile(profilePath, JSON.stringify(profile));
  await test.info().attach("browser-cpu-profile.json", {
    path: profilePath,
    contentType: "application/json",
  });
  profileSession = undefined;
});

// DOM trace snapshots materially perturb a 200-row CPU-throttled benchmark.
// Enable the optional CPU profiler for diagnosis instead of tracing every step.
test.use({ serviceWorkers: "block", trace: "off" });

// Browser rendering only: the production bundle is real; API data is synthetic
// and routed locally. Backend/network acceptance lives in TestClinicPerformance.
test("Arabic reception pages 200 patients and refreshes without growing the DOM", async ({
  page,
  browserName,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1366, height: 900 });
  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", {
      rate: Number(process.env.PRAXISRX_BROWSER_CPU_RATE || 1),
    });
    if (process.env.PRAXISRX_BROWSER_PROFILE) profileSession = cdp;
    if (profileSession) await cdp.send("Profiler.enable");
    if (profileSession) await cdp.send("Profiler.start");
  }
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveRegistrationBuild(page);
  const start = Date.now();
  const fixture = await receptionFixture(page, {
    permissions: ["*"],
    lang: "ar",
    paginateDay: true,
    prepareDay: (original) => ({
      ...original,
      rows: Array.from({ length: 200 }, (_, i) => ({
        ...original.rows[0],
        id: `visit:performance-${i}`,
        visitId: `performance-${i}`,
        appointmentId: "",
        patientId: `performance-child-${i}`,
        canonicalPatientId: `performance-child-${i}`,
        patientName: `طفل الأداء ${i + 1}`,
        queueOrder: i + 1,
      })),
      counts: { ...original.counts, waiting: 200 },
    }),
  });
  const rows = page.locator(".reception-queue-panel tbody tr");
  await expect(rows).toHaveCount(50, { timeout: 20000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let frame = 0; frame < 4; frame++)
      await new Promise(requestAnimationFrame);
  });
  const loadMs = Date.now() - start;
  await expect(page.locator(".live-indicator")).toHaveCount(1);
  console.log("Rendering loaded", {
    loadMs,
    requests: fixture.requests.length,
    connections: fixture.connectionCount(),
  });
  const refreshMs: number[] = [];
  const queue = page.locator(".reception-queue-panel");
  for (let pageNumber = 2; pageNumber <= 4; pageNumber++) {
    await queue.locator(".reception-pagination button").last().click();
    await expect(rows).toHaveCount(50);
    await expect(rows.first()).toContainText(
      `طفل الأداء ${(pageNumber - 1) * 50 + 1}`,
    );
  }
  await expect(
    queue.locator(".reception-pagination button").last(),
  ).toBeDisabled();
  for (let pageNumber = 3; pageNumber >= 1; pageNumber--) {
    await queue.locator(".reception-pagination button").first().click();
    await expect(rows.first()).toContainText(
      `طفل الأداء ${(pageNumber - 1) * 50 + 1}`,
    );
  }
  await expect(rows.first()).toContainText("طفل الأداء 1");
  // Offscreen rows install their paging controls when they become visible.
  // Establish the leak baseline after the four-page warmup, not before IO/RAF.
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let frame = 0; frame < 4; frame++)
      await new Promise(requestAnimationFrame);
  });
  const before = await page.evaluate(
    () => document.getElementsByTagName("*").length,
  );
  for (let iteration = 0; iteration < 10; iteration++) {
    const changed = fixture.day();
    changed.rows[0].patientName = `طفل التحديث ${iteration}`;
    fixture.setDay(changed);
    const refreshStart = Date.now();
    fixture.pushEvent("visit.observations");
    await expect(rows.first()).toContainText(`طفل التحديث ${iteration}`, {
      timeout: 20000,
    });
    refreshMs.push(Date.now() - refreshStart);
  }
  const after = await page.evaluate(
    () => document.getElementsByTagName("*").length,
  );
  const metricsPath = test.info().outputPath("render-performance.json");
  await writeFile(
    metricsPath,
    JSON.stringify({
      browserName,
      chromiumCpuThrottle:
        browserName === "chromium"
          ? Number(process.env.PRAXISRX_BROWSER_CPU_RATE || 1)
          : 1,
      totalPatients: 200,
      rowsPerPage: 50,
      loadMs,
      refreshMs,
      domBefore: before,
      domAfter: after,
    }),
  );
  await test.info().attach("render-performance.json", {
    path: metricsPath,
    contentType: "application/json",
  });
  expect(after).toBeLessThanOrEqual(before + 20);
  expect(errors).toEqual([]);
  expect(fixture.mutations).toHaveLength(0);
  expect(loadMs).toBeLessThan(8000);
  expect(Math.max(...refreshMs)).toBeLessThan(3000);
});
