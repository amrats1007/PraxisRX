import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", trace: "off" });

for (const role of ["assistant", "doctor"] as const) {
  test(`${role} dashboard performance and bounded live burst`, async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1366, height: 900 });
    const cdp =
      browserName === "chromium"
        ? await page.context().newCDPSession(page)
        : null;
    await cdp?.send("Performance.enable");
    await cdp?.send("Emulation.setCPUThrottlingRate", {
      rate: Number(process.env.PRAXISRX_BROWSER_CPU_RATE || 1),
    });
    await page.addInitScript(() => {
      const supported =
        typeof PerformanceObserver !== "undefined" &&
        PerformanceObserver.supportedEntryTypes.includes("longtask");
      (window as any).__performanceLongTasks = supported ? [] : null;
      if (supported)
        new PerformanceObserver((list) => {
          (window as any).__performanceLongTasks.push(
            ...list
              .getEntries()
              .map((e) => ({ start: e.startTime, duration: e.duration })),
          );
        }).observe({ type: "longtask", buffered: true });
    });
    await serveRegistrationBuild(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const started = performance.now();
    const fixture = await receptionFixture(page, {
      permissions: ["*"],
      lang: "ar",
      role,
      path: "/staff/dashboard",
      paginateDay: true,
      prepareDay: (day) => ({
        ...day,
        rows: Array.from({ length: 200 }, (_, i) => ({
          ...day.rows[0],
          id: `visit:perf-${i}`,
          visitId: `perf-${i}`,
          patientId: `perf-child-${i}`,
          patientName: `طفل الأداء ${i + 1}`,
          queueOrder: i + 1,
        })),
        counts: { ...day.counts, waiting: 200 },
      }),
    });
    await expect(page.locator(".reception-home-waiting tbody tr")).toHaveCount(
      role === "doctor" ? 200 : 4,
    );
    await expect(page.locator(".live-indicator")).toHaveCount(1);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    const loadMs = performance.now() - started;
    const initialRequests = [...fixture.requests];
    const metricsBefore = await cdp?.send("Performance.getMetrics");
    const requestStart = fixture.requests.length;
    const snapshot = fixture.day();
    snapshot.rows[0].patientName = "طفل التحديث الأخير";
    fixture.setDay(snapshot);
    const refreshStarted = performance.now();
    for (let i = 0; i < 20; i++) {
      fixture.pushEvent("visit.observations");
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await expect(
      page.locator(".reception-home-waiting tbody tr").first(),
    ).toContainText("طفل التحديث الأخير");
    const refreshMs = performance.now() - refreshStarted;
    // Fixed observation window measures trailing invalidations after the burst.
    await page.waitForTimeout(250);
    const burstRequests = fixture.requests.slice(requestStart);
    const rendering = await page.evaluate(() => ({
      longTasks: (window as any).__performanceLongTasks,
      domNodes: document.getElementsByTagName("*").length,
      scripts: performance
        .getEntriesByType("resource")
        .filter((r) => /\.js(\?|$)/.test(r.name))
        .map((r) => r.name.split("/").at(-1)),
      fonts: performance
        .getEntriesByType("resource")
        .filter((r) => /\.(woff2?|ttf)(\?|$)/.test(r.name))
        .map((r) => r.name.split("/").at(-1)),
    }));
    const metricsAfter = await cdp?.send("Performance.getMetrics");
    const report = {
      role,
      browserName,
      cpuThrottle: Number(process.env.PRAXISRX_BROWSER_CPU_RATE || 1),
      loadMs,
      refreshMs,
      initialRequests,
      burstRequests,
      rendering,
      metricsBefore,
      metricsAfter,
    };
    const reportPath = test.info().outputPath("dashboard-performance.json");
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    await test.info().attach("dashboard-performance.json", {
      path: reportPath,
      contentType: "application/json",
    });
    console.log(
      JSON.stringify({
        role,
        loadMs,
        refreshMs,
        initialRequests: initialRequests.length,
        burstRequests: burstRequests.length,
        dayBurstRequests: burstRequests.filter((p) =>
          p.includes("/reception/day"),
        ).length,
        rendering,
      }),
    );
    expect(errors).toEqual([]);
    expect(fixture.mutations).toHaveLength(0);
    if (process.env.PRAXISRX_PERF_OBSERVE !== "1") {
      expect(loadMs).toBeLessThan(8000);
      expect(refreshMs).toBeLessThan(1500);
      expect(
        burstRequests.filter((p) => p.includes("/reception/day")).length,
      ).toBeLessThanOrEqual(5);
      expect(
        initialRequests
          .filter((p) => p.includes("/reception/day"))
          .every((p) =>
            p.includes(role === "doctor" ? "limit=200" : "limit=4"),
          ),
      ).toBe(true);
      expect(rendering.fonts.every((name) => name?.endsWith(".woff2"))).toBe(
        true,
      );
      expect(rendering.fonts.length).toBeLessThanOrEqual(2);
      expect(
        rendering.scripts.some((name) =>
          /^(?:growth|clinical|settings)-/.test(name || ""),
        ),
      ).toBe(false);
    }
  });
}
